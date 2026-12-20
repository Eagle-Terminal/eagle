import assert from 'node:assert/strict';
import { catalogRows } from '../metrics/catalogData.ts';
import { it } from 'node:test';
import { buildInventory } from '../../scripts/generate-eagle-inventory.mjs';
import { inventory } from './inventory.generated.ts';

it('mantém o inventário público sincronizado com os 1004 campos canônicos', () => {
  assert.deepEqual(inventory, buildInventory());
  assert.equal(new Set(inventory.map(field => field.id)).size, 1004);
  const keys = new Set<string>();
  for (const field of inventory) {
    assert.deepEqual(Object.keys(field), ['id', 'name', 'category', 'aliases']);
    for (const term of [field.id, field.name, ...field.aliases]) {
      const key = term.toLowerCase();
      assert.ok(!keys.has(key), 'Termo ambíguo: ' + term);
      keys.add(key);
    }
  }
});

it('preserva aliases consolidados e separa unidades e conceitos diferentes', () => {
  const aliases = (id: string) => inventory.find(field => field.id === id)!.aliases;
  assert.ok(aliases('LAB-3').includes('Current Price'));
  assert.ok(aliases('LAB-3').includes('MS-066'));
  assert.ok(aliases('LAB-10202').includes('LAB-20430'));
  assert.ok(aliases('LAB-10202').includes('52 Week Low'));
  assert.ok(aliases('MS-003').includes('Força relativa'));
  assert.ok(!aliases('LAB-6').includes('MS-091'));
  assert.ok(!aliases('MS-105').includes('Beta'));
  assert.ok(!aliases('LAB-20623').includes('Short Volume'));
  assert.ok(!inventory.some(field => field.aliases.some(term => /\((?:1000s|mil)\)/.test(term))));
});

it('rejects a partial or duplicate native catalog without exporting private fields', () => {
  assert.throws(() => buildInventory(catalogRows.slice(1)), /1004 campos/);
  assert.throws(() => buildInventory([catalogRows[1], ...catalogRows.slice(1)]), /repetido/);
  assert.deepEqual(inventory.map(({id, name, category}) => [id, name, category]), catalogRows.map(row => row.slice(0, 3)));
});
