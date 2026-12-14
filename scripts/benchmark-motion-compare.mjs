import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const incompatible = reason => ({ status: 'incompatible', reason });
const finite = n => typeof n === 'number' && Number.isFinite(n) ? n : null;
const outcome = equal => equal ? 'equal' : 'different';

function frames(text) {
  const header = key => text.match(new RegExp(`^#${key} 0: (.+)$`, 'm'))?.[1]?.trim();
  const tb = header('tb')?.match(/^(\d+)\/(\d+)$/);
  const dimensions = header('dimensions');
  if (!tb || !Number(tb[1]) || !Number(tb[2]) || !dimensions || header('media_type') !== 'video' || header('codec_id') !== 'rawvideo' || !/^#hash: MD5\s*$/m.test(text)) throw new Error('Cabeçalho framemd5 inválido');
  const rows = text.split(/\r?\n/).filter(line => line.trim() && !line.startsWith('#')).map(line => {
    const fields = line.split(',').map(x => x.trim());
    const numbers = fields.slice(0, 5).map(Number);
    if (fields.length !== 6 || fields.slice(0, 5).some(x => !/^-?\d+$/.test(x)) || !numbers.every(Number.isSafeInteger) || numbers[0] !== 0 || numbers[3] <= 0 || numbers[4] <= 0 || !/^[a-f0-9]{32}$/i.test(fields[5])) throw new Error('Linha framemd5 inválida');
    return { timing: numbers.slice(1, 4), size: numbers[4], hash: fields[5].toLowerCase() };
  });
  if (!rows.length || rows.some((r, i) => i > 0 && r.timing[1] <= rows[i-1].timing[1])) throw new Error('Frames ausentes ou PTS não crescente');
  return { timeBase: Number(tb[1])/Number(tb[2]), dimensions, sar: header('sar') ?? null, rows };
}

export function compareFrames(a, b) {
  const x = frames(a), y = frames(b);
  if (x.timeBase !== y.timeBase || x.dimensions !== y.dimensions || x.sar !== y.sar || x.rows.length !== y.rows.length || x.rows.some((r,i) => r.size !== y.rows[i].size || r.timing.some((v,j) => v !== y.rows[i].timing[j]))) return incompatible('Dimensões, quantidade, tamanho ou temporização dos frames divergentes');
  const differences = x.rows.flatMap((r,i) => r.hash === y.rows[i].hash ? [] : [{ frame: i, pts: r.timing[1], seconds: r.timing[1]*x.timeBase }]);
  return { status: outcome(!differences.length), frames: x.rows.length, differences, fifthSceneDifferences: differences.filter(d => d.seconds >= 16 && d.seconds < 20).length };
}

function pcm(buffer) {
  if (buffer.length < 12 || buffer.toString('ascii',0,4) !== 'RIFF' || buffer.toString('ascii',8,12) !== 'WAVE' || buffer.readUInt32LE(4)+8 !== buffer.length) throw new Error('WAV RIFF inválido');
  let fmt, data;
  for (let i=12; i<buffer.length;) {
    if (i+8>buffer.length) throw new Error('Chunk WAV truncado');
    const id=buffer.toString('ascii',i,i+4), size=buffer.readUInt32LE(i+4), end=i+8+size;
    if (end+(size%2)>buffer.length) throw new Error('Chunk WAV truncado');
    if (id==='fmt ') { if (fmt) throw new Error('fmt duplicado'); fmt=buffer.subarray(i+8,end); }
    if (id==='data') { if (data) throw new Error('data duplicado'); data=buffer.subarray(i+8,end); }
    i=end+(size%2);
  }
  if (!fmt || fmt.length<16 || !data || !data.length) throw new Error('PCM ausente');
  const format=fmt.readUInt16LE(0), channels=fmt.readUInt16LE(2), rate=fmt.readUInt32LE(4), align=fmt.readUInt16LE(12), bits=fmt.readUInt16LE(14);
  const extensiblePcm = format===0xfffe && fmt.length>=40 && fmt.readUInt16LE(16)>=22 && fmt.readUInt16LE(18)===16 && fmt.subarray(24,40).toString('hex')==='0100000000001000800000aa00389b71';
  if (!(format===1 || extensiblePcm) || bits!==16 || !channels || !rate || align!==channels*2 || fmt.readUInt32LE(8)!==rate*align || data.length%align) throw new Error('Formato PCM s16le incompatível');
  return { channels, rate, align, layout: extensiblePcm ? fmt.readUInt32LE(20) : null, data };
}

export function compareAudio(a,b) {
  const x=pcm(a), y=pcm(b);
  if (x.channels!==y.channels || x.rate!==y.rate || x.layout!==y.layout || x.data.length!==y.data.length) return incompatible('Formato, canais, layout ou duração PCM divergentes');
  let differentSamples=0, maxAbsoluteDelta=0, firstDifferenceSeconds=null;
  for(let i=0;i<x.data.length;i+=2) {
    const delta=Math.abs(x.data.readInt16LE(i)-y.data.readInt16LE(i));
    if(delta) { differentSamples++; maxAbsoluteDelta=Math.max(maxAbsoluteDelta,delta); if(firstDifferenceSeconds===null) firstDifferenceSeconds=Math.floor(i/x.align)/x.rate; }
  }
  return { status: outcome(!differentSamples), sampleRate:x.rate, channels:x.channels, samples:x.data.length/2, differentSamples, maxAbsoluteDelta, firstDifferenceSeconds };
}

function loudness(text) {
  const summary=text.split('Summary:').at(-1);
  if (summary===text) throw new Error('Resumo ebur128 ausente');
  const get=(regex) => { const value=summary.match(regex)?.[1]; if(value===undefined || !Number.isFinite(Number(value))) throw new Error('Métrica ebur128 ausente ou não finita'); return Number(value); };
  return { integratedLufs:get(/^\s*I:\s*(-?\d+(?:\.\d+)?)\s+LUFS/m), rangeLu:get(/^\s*LRA:\s*(-?\d+(?:\.\d+)?)\s+LU/m), truePeakDbfs:get(/^\s*Peak:\s*(-?\d+(?:\.\d+)?)\s+dBFS/m) };
}
export function compareLoudness(a,b) {
  const x=loudness(a), y=loudness(b);
  const delta=Object.fromEntries(Object.keys(x).map(key=>[key, Number((y[key]-x[key]).toFixed(6))]));
  return { status:outcome(Object.values(delta).every(v=>v===0)), candidate:x, reference:y, referenceMinusCandidate:delta };
}

async function artifact(root, candidate, reference, file, compare, encoding) {
  try {
    const [a,b]=await Promise.all([candidate,reference].map(dir=>readFile(path.join(root,dir,file),encoding)));
    return compare(a,b);
  } catch(error) { return {status:error.code==='ENOENT'?'unavailable':'error',reason:error.message}; }
}
function metrics(row,revision) {
  const d=row?.diagnostic;
  const valid=d?.status==='completed' && d.sourceRevision===revision;
  const ranges=Object.fromEntries(['planned','hits','misses','invalidMisses','unknownMisses','notStarted','undecided','inFlight'].map(k=>[k,valid?finite(d.ranges?.[k]):null]));
  const elapsedMs=finite(row?.elapsedMs), totalMs=valid?finite(d.totalMs):null;
  return {status:elapsedMs!==null && totalMs!==null && Object.values(ranges).every(v=>v!==null)?'available':'unavailable',elapsedMs,totalMs,ranges,phasesMs:valid?d.phasesMs??null:null,rangeWorkMs:valid?d.rangeWorkMs??null:null};
}

export async function compareReport(root) {
  const report=JSON.parse(await readFile(path.join(root,'report.json'),'utf8'));
  if (!Array.isArray(report.runs) || !/^[a-f0-9]{40}$/i.test(report.revision) || !Number.isInteger(report.repeats) || report.repeats<0 || report.repeats>10) throw new Error('report.json incompatível com R02');
  const refs=report.runs.filter(r=>r.rep==='reference' && r.scenario==='I-C');
  const pairs=[];
  const ready=r=>r?.status==='completed' && r.inputScenario==='C' && r.cancellation===0 && r.exitCode===0;
  for(let rep=0;rep<=report.repeats;rep++) {
    const candidates=report.runs.filter(r=>r.rep===rep && r.scenario==='C');
    if(candidates.length!==1 || refs.length!==1 || !ready(candidates[0]) || !ready(refs[0])) { pairs.push({rep,status:'unavailable',reason:'C ou I-C ausente, duplicado, incompleto ou incompatível'}); continue; }
    const c=candidates[0], ref=refs[0];
    const dir=`${rep}-C`, reference='reference-I-C';
    const [frames,audio,loudness]=await Promise.all([
      artifact(root,dir,reference,'frames.md5',(a,b)=>{ const result=compareFrames(a,b); return result.frames!==undefined && result.frames!==720 ? incompatible('R02 exige 720 frames') : result; },'utf8'),
      artifact(root,dir,reference,'decoded.wav',compareAudio),
      artifact(root,dir,reference,'loudness.txt',compareLoudness,'utf8')
    ]);
    const statuses=[frames.status,audio.status,loudness.status];
    pairs.push({rep,warmup:rep===0,status:statuses.every(s=>s==='equal')?'equal':statuses.includes('error')?'error':statuses.includes('incompatible')?'incompatible':statuses.includes('unavailable')?'unavailable':'different',frames,audio,loudness,metrics:{candidate:metrics(c,report.revision),reference:metrics(ref,report.revision)}});
  }
  return {revision:report.revision,preset:report.preset??null,smoke:report.smoke??null,pairs,summary:report.summary??null,notes:['Comparação C × I-C no mesmo relatório; I-C é uma única referência, não uma amostra estatística pareada.','Igualdade de artefatos decodificados não comprova qualidade visual nem sincronismo absoluto; loudness usa precisão textual do FFmpeg.','Nenhum ganho inferido; métricas são descritivas e aquecimento não integra a amostra medida.']};
}

if (process.argv[1] && import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    if(process.argv.length!==3) throw new Error('Uso: node scripts/benchmark-motion-compare.mjs DIRETORIO_DO_REPORT');
    const result=await compareReport(process.argv[2]);
    console.log(JSON.stringify(result,null,2));
    process.exitCode=result.pairs.every(p=>p.status==='equal' && p.metrics?.candidate.status==='available' && p.metrics?.reference.status==='available')?0:1;
  } catch(error) { console.error(error.message); process.exitCode=1; }
}
