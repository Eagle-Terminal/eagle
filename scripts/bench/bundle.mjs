// node scripts/bench/bundle.mjs [--modules 40]: what the browser downloads to open a dashboard, and the largest modules in it.
import { gzipSync } from 'node:zlib';
import { parseArgs } from 'node:util';
import { build } from 'vite';
import config from './vite.config.mjs';

const { values } = parseArgs({ options: { modules: { type: 'string', default: '0' } } });
const { output } = await build({ ...config, configFile: false, logLevel: 'error', build: { ...config.build, write: false } });
const files = new Map(output.map(file => [file.fileName, file]));
const chunk = name => [...files.values()].find(file => file.type === 'chunk' && file.facadeModuleId?.replaceAll('\\', '/').endsWith(name));
const kB = text => ({ kB: Math.round(text.length / 1024), gzipKB: Math.round(gzipSync(text).length / 1024) });
const initial = new Set();
const walk = file => { if (!file || initial.has(file.fileName)) return; initial.add(file.fileName); file.imports.forEach(name => walk(files.get(name))); };
walk(chunk('bench/index.html') ?? chunk('bench/entry.tsx'));
walk(chunk('src/App.tsx'));
for (const name of initial) console.log(name, kB(files.get(name).code), 'modules', Object.keys(files.get(name).modules).length);
console.log('initial JavaScript', kB([...initial].map(name => files.get(name).code).join('')));
const css = new Set([...initial].flatMap(name => [...files.get(name).viteMetadata?.importedCss ?? []]));
console.log('initial CSS', kB([...css].map(name => String(files.get(name).source)).join('')));
const modules = [...initial].flatMap(name => Object.entries(files.get(name).modules)).map(([id, item]) => [item.renderedLength, id.replaceAll('\\', '/').replace(/^.*?(src|node_modules)\//, '$1/')]);
for (const [size, id] of modules.sort((a, b) => b[0] - a[0]).slice(0, Number(values.modules))) console.log(String(size).padStart(8), id);
