import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { catalogRows } from '../src/metrics/catalogData.ts';
const target = new URL('../src/eagle/inventory.generated.ts', import.meta.url);
// Search aliases supplement the public portion of the canonical catalog.
const searchNames = {
  'LAB-0': ['Ticker', 'Símbolo'],
  'LAB-3': ['close', 'Último preço', 'Fechamento'],
  'LAB-17': ['Nome'],
  'LAB-20': ['Setor'],
  'LAB-21': ['Indústria'],
  'LAB-218': ['Variação % hoje'],
  'LAB-10000': ['Abertura'],
  'LAB-10001': ['Máxima'],
  'LAB-10002': ['Mínima'],
  'LAB-10003': ['Capitalização de mercado', 'Valor de mercado', 'Market Capitalization'],
  'LAB-10004': ['Ações em circulação'],
  'LAB-10005': ['Free Float'],
  'LAB-10007': ['Bolsa'],
  'LAB-10012': ['Próxima divulgação de resultados'],
  'LAB-10600': ['Stage Analysis'],
  'LAB-20250': ['Dividend Yield'],
  'LAB-20255': ['P/L', 'Preço sobre lucro'],
  'MS-001': ['Composite Rating'],
  'MS-003': ['Relative Strength', 'Relative Strength Rating', 'Força relativa'],
};

function addSearchNames(aliases, id, name) {
  for (const term of searchNames[id] ?? []) aliases.add(term);
  const volume = /^Avg Vol\. (\d+[dw])$/.exec(name);
  if (volume) aliases.add('Volume médio ' + volume[1]).add('Average Volume ' + volume[1]);
  const atr = /^ATR - (\d+d)$/.exec(name);
  if (atr) aliases.add('ATR ' + atr[1]).add('Average True Range ' + atr[1]);
  const rs = /^RS (\d+[DWM])$/.exec(name);
  if (rs) aliases.add('Força relativa ' + rs[1]).add('Relative Strength ' + rs[1]);
}

function splitValues(value) {
  return value ? value.split('|').map(item => item.trim()) : [];
}

export function buildInventory(records = catalogRows) {
  if (records.length !== 1004) throw new Error(`Esperados 1004 campos, encontrados ${records.length}.`);
  const ids = new Set();
  const sourceIds = new Set();
  const names = new Set(records.map(row => row[1]));
  return records.map((row, i) => {
    const [id, name, category, , labIds, msNames, msIds] = row;
    const labNames = id === 'LAB-10202' ? name + ' | 52 Week Low' : labIds ? name : '';
    if (!name.trim() || !category.trim() || !/^(?:LAB-(?:0|[1-9]\d*)|MS-\d{3})$/.test(id)) {
      throw new Error(`Identificação inválida no registro ${i + 2}.`);
    }
    if (ids.has(id)) throw new Error(`ID canônico repetido: ${id}.`);
    ids.add(id);

    const aliases = new Set();
    for (const [prefix, rawIds, rawNames] of [['LAB', labIds, labNames], ['MS', msIds, msNames]]) {
      const numbers = splitValues(rawIds);
      const labels = splitValues(rawNames);
      if (numbers.length !== labels.length) throw new Error(`IDs e nomes incompatíveis em ${id}.`);
      numbers.forEach((number, j) => {
        if (!/^\d+$/.test(number) || !labels[j]) throw new Error(`Referência inválida em ${id}.`);
        const key = prefix + '-' + (prefix === 'MS' ? number.padStart(3, '0') : number);
        if (sourceIds.has(key)) throw new Error(`Referência repetida: ${key}.`);
        sourceIds.add(key);
        // O SDK usa a escala do campo canônico. Short Volume também difere do saldo Short Interest.
        if (key !== id && (/\((?:1000s|mil)\)$/.test(labels[j]) || key === 'MS-150')) return;
        aliases.add(key);
        aliases.add(labels[j]);
      });
    }
    if (!aliases.delete(id)) throw new Error(`ID sem referência de origem: ${id}.`);
    addSearchNames(aliases, id, name);
    // Beta, EPS Rating e A/D Rating também existem em versões IBD distintas.
    return { id, name, category, aliases: [...aliases].filter(alias => !names.has(alias)) };
  });
}

function main() {
  const { values } = parseArgs({ options: { check: { type: 'boolean' } } });
  const fields = buildInventory();
  const output = [
    '// Gerado por scripts/generate-eagle-inventory.mjs. Edite o catálogo ou o gerador.',
    'export const inventory: readonly { id: string; name: string; category: string; aliases: readonly string[] }[] = [',
    ...fields.map(field => `  ${JSON.stringify(field)},`),
    '];',
    '',
  ].join('\n');
  if (values.check) {
    if (!existsSync(target) || readFileSync(target, 'utf8') !== output) {
      throw new Error('Inventário desatualizado. Execute node scripts/generate-eagle-inventory.mjs.');
    }
  } else {
    mkdirSync(new URL('.', target), { recursive: true });
    writeFileSync(target, output);
  }
  console.log(`Inventário Eagle ${values.check ? 'verificado' : 'gerado'} com ${fields.length} campos.`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) main();
