#!/usr/bin/env python3
"""Confere skills, agentes, links locais e tamanho do plugin. Uso: python3 scripts/validar.py"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LIMITE_SKILL = 6000
LIMITE_AGENTE = 1800
LIMITE_DESCRICAO = 260
LINK = re.compile(r"\[[^\]]*\]\(([^)\s]+)\)")
REF = re.compile(r"\$\{CLAUDE_PLUGIN_ROOT\}/([\w./-]+)")
FM = re.compile(r"\A---\n(.*?)\n---\n", re.S)
erros = []


def cabecalho(arquivo):
    texto = arquivo.read_text("utf-8")
    m = FM.match(texto)
    if not m:
        erros.append(f"{arquivo.relative_to(ROOT)}: sem cabeçalho")
        return {}, texto
    campos = dict(re.findall(r"^(\w[\w-]*):[ \t]*(.*)$", m[1], re.M))
    d = campos.get("description", "")
    if not (d.startswith('"') and d.endswith('"')):
        erros.append(f"{arquivo.relative_to(ROOT)}: descrição precisa de aspas")
    elif len(d) - 2 > LIMITE_DESCRICAO:
        erros.append(f"{arquivo.relative_to(ROOT)}: descrição com {len(d) - 2} caracteres")
    return campos, m[1]


plugin = json.loads((ROOT / ".claude-plugin/plugin.json").read_text("utf-8"))["name"]
skills = sorted(p.parent for p in (ROOT / "skills").glob("*/SKILL.md"))
nomes = {s.name for s in skills}
for s in skills:
    f = s / "SKILL.md"
    campos, _ = cabecalho(f)
    if campos.get("name") != s.name:
        erros.append(f"{s.name}: nome diferente da pasta")
    if len(f.read_text("utf-8")) > LIMITE_SKILL:
        erros.append(f"{s.name}: SKILL.md com {len(f.read_text('utf-8'))} caracteres")
    alcance, fila = set(), [f]
    while fila:
        atual = fila.pop()
        for alvo in LINK.findall(atual.read_text("utf-8")):
            p = (atual.parent / alvo.split("#")[0]).resolve()
            if p.is_file() and p not in alcance:
                alcance.add(p)
                if p.suffix == ".md" and s in p.parents:
                    fila.append(p)
    for r in s.glob("references/*.md"):
        if r.resolve() not in alcance:
            erros.append(f"{r.relative_to(ROOT)}: nenhuma ligação a partir da skill")

agentes = sorted((ROOT / "agents").glob("*.md"))
for a in agentes:
    campos, bruto = cabecalho(a)
    if campos.get("name") != a.stem:
        erros.append(f"{a.name}: nome diferente do arquivo")
    if len(a.read_text("utf-8")) > LIMITE_AGENTE:
        erros.append(f"{a.name}: agente longo demais")
    for prefixo, nome in re.findall(r"^\s+-\s+([\w-]+):([\w-]+)\s*$", bruto, re.M):
        if prefixo == plugin and nome not in nomes:
            erros.append(f"{a.name}: skill inexistente {nome}")

for f in ROOT.rglob("*.md"):
    if any(p in {"node_modules", ".git", "tests", "dist"} for p in f.relative_to(ROOT).parts):
        continue
    texto = f.read_text("utf-8")
    for alvo in LINK.findall(texto):
        if re.match(r"[a-z]+:|#", alvo):
            continue
        if not (f.parent / alvo.split("#")[0]).exists():
            erros.append(f"{f.relative_to(ROOT)}: link quebrado {alvo}")
    for alvo in REF.findall(texto):
        if not (ROOT / alvo).exists():
            erros.append(f"{f.relative_to(ROOT)}: caminho quebrado {alvo}")
for f in [*ROOT.glob("*.json"), *(ROOT / ".claude-plugin").glob("*.json"), *(ROOT / "hooks").glob("*.json")]:
    json.loads(f.read_text("utf-8"))

if erros:
    print("\n".join(erros))
    sys.exit(1)
print(f"OK: {plugin}, {len(skills)} skills, {len(agentes)} agentes")
