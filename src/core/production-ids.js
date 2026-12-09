import { mkdir, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

const SCHEMA = 'contentlab-production-counter-v1';
const TITLE_NUMBER = /^\s*(?:(?:VD|SH)_)?(\d{1,4})\s*[—–-]/;

export const productionPrefix = type => (type === 'short' ? 'SH' : 'VD');
export const formatProductionId = (type, number) => `${productionPrefix(type)}_${String(number).padStart(4, '0')}`;

/** Número que o criador já digitava no começo do título ("001 — …"), ou null. */
export const titleNumber = title => { const match = TITLE_NUMBER.exec(String(title || '')); const value = match ? Number(match[1]) : 0; return value > 0 ? value : null; };

const processAlive = pid => { try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; } };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/**
 * ID de produção único entre Shorts e longos (VD_0003 / SH_0004): uma sequência só, nunca reutilizada.
 * O livro-razão `production-counter.json` fica no diretório de dados, ao lado do registro de projetos, e é a
 * autoridade: guarda o maior número já emitido e o ID de cada projeto (inclusive de projetos removidos, para o
 * número nunca voltar). Escrita atômica (temporário + rename) e exclusão mútua entre processos por arquivo de
 * trava, mais uma fila no processo, para duas criações simultâneas nunca receberem o mesmo número.
 */
export class ProductionIds {
  constructor(dataDirectory, { lockTimeoutMs = 10000, staleMs = 30000 } = {}) {
    this.dataDirectory = path.resolve(dataDirectory);
    this.file = path.join(this.dataDirectory, 'production-counter.json');
    this.lockFile = `${this.file}.lock`;
    this.lockTimeoutMs = lockTimeoutMs; this.staleMs = staleMs;
    this.queue = Promise.resolve();
  }

  async read() { return await this.#readLedger(); }

  /** ID já atribuído a um projeto (pasta), ou null. Não escreve nada. */
  async get(projectId) { return (await this.#readLedger()).assigned[projectId]?.id ?? null; }

  /** Reconciliação com a planilha: o contador sobe para pelo menos `number`. Nunca baixa nem reaproveita; devolve o maior número emitido. */
  async advanceTo(number) {
    if (!Number.isSafeInteger(number) || number < 0) throw new Error('Número de produção inválido.');
    return await this.#exclusive(async () => {
      const ledger = await this.#readLedger();
      if (number <= ledger.last) return ledger.last;
      ledger.last = number;
      await this.#write(ledger);
      return number;
    });
  }

  /** Criação nova: o próximo número depois do maior já emitido. Idempotente por projeto. */
  async assign({ projectId, type }) {
    return await this.#exclusive(async () => {
      const ledger = await this.#readLedger();
      const existing = ledger.assigned[projectId];
      if (existing) return existing.id;
      const number = ledger.last + 1;
      return await this.#commit(ledger, projectId, type, number);
    });
  }

  /**
   * Migração e adoção de projetos que ainda não têm ID, na primeira leitura. Cada candidato:
   * { projectId, type, title, createdAt, hint? }. `hint` é o ID gravado no project.json (projeto novo importado ou
   * criado por outra instalação). Regras: o número que abre o título é assumido se ainda não foi usado; os demais
   * recebem os menores números livres, em ordem de criação. Quem já tem ID nunca muda. Devolve Map projectId → ID.
   */
  async reconcile(candidates) {
    return await this.#exclusive(async () => {
      const ledger = await this.#readLedger();
      const result = new Map();
      const pending = [];
      for (const candidate of candidates) {
        const existing = ledger.assigned[candidate.projectId];
        if (existing) result.set(candidate.projectId, existing.id); else pending.push(candidate);
      }
      if (!pending.length) return result;
      const used = new Set(Object.values(ledger.assigned).map(entry => entry.number));
      const byCreation = [...pending].sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')) || a.projectId.localeCompare(b.projectId));
      const claim = (candidate, number) => { ledger.assigned[candidate.projectId] = { id: formatProductionId(candidate.type, number), number }; used.add(number); ledger.last = Math.max(ledger.last, number); result.set(candidate.projectId, ledger.assigned[candidate.projectId].id); };
      const rest = [];
      for (const candidate of byCreation) {
        const hinted = /^(?:VD|SH)_(\d{4,})$/.exec(candidate.hint || '');
        const wanted = hinted ? Number(hinted[1]) : titleNumber(candidate.title);
        if (wanted && !used.has(wanted)) claim(candidate, wanted); else rest.push(candidate);
      }
      let cursor = 1;
      for (const candidate of rest) { while (used.has(cursor)) cursor += 1; claim(candidate, cursor); }
      await this.#write(ledger);
      return result;
    });
  }

  /** A pasta (ID técnico) mudou de nome: o ID de produção acompanha o projeto, sem número novo. */
  async rekey(from, to) {
    return await this.#exclusive(async () => {
      const ledger = await this.#readLedger();
      if (!ledger.assigned[from] || ledger.assigned[to]) return false;
      ledger.assigned[to] = ledger.assigned[from]; delete ledger.assigned[from];
      await this.#write(ledger);
      return true;
    });
  }

  async #commit(ledger, projectId, type, number) {
    ledger.assigned[projectId] = { id: formatProductionId(type, number), number };
    ledger.last = number;
    await this.#write(ledger);
    return ledger.assigned[projectId].id;
  }

  async #readLedger() {
    let value;
    try { value = JSON.parse(await readFile(this.file, 'utf8')); }
    catch (error) {
      if (error.code === 'ENOENT') return { schema: SCHEMA, last: 0, assigned: {} };
      throw new Error(`Contador de IDs de produção ilegível (${this.file}): ${error.message}. Nada foi alterado; restaure o arquivo ou corrija o JSON.`);
    }
    const assigned = value?.assigned && typeof value.assigned === 'object' ? value.assigned : {};
    const numbers = Object.values(assigned).map(entry => Number(entry?.number) || 0);
    return { schema: SCHEMA, last: Math.max(Number(value?.last) || 0, ...numbers, 0), assigned };
  }

  async #write(ledger) {
    await mkdir(this.dataDirectory, { recursive: true });
    const temporary = path.join(this.dataDirectory, `.production-counter-${randomUUID()}.tmp`);
    await writeFile(temporary, `${JSON.stringify(ledger, null, 2)}\n`, { mode: 0o600 });
    const handle = await open(temporary, 'r'); await handle.sync(); await handle.close();
    await rename(temporary, this.file);
  }

  async #exclusive(task) {
    const run = this.queue.then(() => this.#withFileLock(task));
    this.queue = run.catch(() => {});
    return await run;
  }

  async #withFileLock(task) {
    await mkdir(this.dataDirectory, { recursive: true });
    const deadline = Date.now() + this.lockTimeoutMs;
    for (;;) {
      try {
        const handle = await open(this.lockFile, 'wx', 0o600);
        await handle.writeFile(JSON.stringify({ pid: process.pid, at: Date.now() })); await handle.close();
        break;
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
        if (await this.#stale()) { await rm(this.lockFile, { force: true }); continue; }
        if (Date.now() > deadline) throw new Error('Outro processo está atribuindo IDs de produção. Tente de novo em instantes.');
        await sleep(15);
      }
    }
    try { return await task(); } finally { await rm(this.lockFile, { force: true }); }
  }

  async #stale() {
    try {
      const owner = JSON.parse(await readFile(this.lockFile, 'utf8').catch(() => 'null'));
      if (owner?.pid && owner.pid !== process.pid && !processAlive(owner.pid)) return true;
      const age = Date.now() - (await stat(this.lockFile)).mtimeMs;
      return age > this.staleMs;
    } catch { return false; }
  }
}
