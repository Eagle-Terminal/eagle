// Prints the before/after table from docs/bench/{before,after}-*.json. node scripts/bench/compare.mjs
import { readdir, readFile } from 'node:fs/promises';

const dir = new URL('../../docs/bench/', import.meta.url), sides = { before: {}, after: {} };
for (const file of await readdir(dir)) {
  const [, side, group] = /^(before|after)-(.+)\.json$/.exec(file) ?? [];
  if (side) for (const [name, value] of Object.entries(JSON.parse(await readFile(new URL(file, dir), 'utf8')).results)) sides[side][group + ' / ' + name] = value;
}
const fields = { ms: ['ms'], scriptMs: ['script ms'], longMs: ['tarefas longas ms'], fps: ['fps'], droppedPct: ['quadros perdidos %'],
  mainThreadPct: ['thread principal %'], frame: ['quadro ms'], longTasks: ['tarefas longas'], select: ['selecionar ativo ms'], sort: ['ordenar ms'], search: ['buscar ms'],
  scrollFrame: ['quadro da rolagem ms'], nodes: ['elementos'], heapMB: ['heap MB'], rows: ['linhas montadas'], commits: ['commits'], renders: ['componentes'],
  persistMs: ['gravar ms'], requests: ['requisições'], kB: ['KB baixados'], apiPerRound: ['APIs por troca'], firstOpen: ['1ª abertura ms'], open: ['abrir ms'], menu: ['menu ms'], close: ['fechar ms'], callsNext8s: ['repetições em 8 s'] };
const number = value => typeof value === 'object' ? value?.median : value;
const show = value => typeof value === 'object' ? value.median + (value.p95 === undefined ? '' : ' (p95 ' + value.p95 + ')') : value;
console.log('| Cenário | Medida | Antes | Depois | Variação |\n|---|---|---:|---:|---:|');
for (const [name, before] of Object.entries(sides.before)) {
  const after = sides.after[name];
  if (!after) continue;
  if (Array.isArray(before)) { for (const i of [0, before.length - 1]) console.log(`| ${name} | troca ${before[i].round}: heap MB / nós / listeners | ${before[i].heapMB} / ${before[i].nodes} / ${before[i].listeners} | ${after[i].heapMB} / ${after[i].nodes} / ${after[i].listeners} | |`); continue; }
  for (const [key, [label]] of Object.entries(fields)) if (before[key] !== undefined && after[key] !== undefined) {
    const a = number(before[key]), b = number(after[key]);
    console.log(`| ${name} | ${label} | ${show(before[key])} | ${show(after[key])} | ${a ? (b > a ? '+' : '') + Math.round((b / a - 1) * 100) + '%' : '—'} |`);
  }
}
