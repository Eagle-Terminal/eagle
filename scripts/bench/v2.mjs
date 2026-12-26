// Sequential, restartable campaigns. Use a new folder name after changing a build.
import { existsSync, mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
const [campaign, data] = process.argv.slice(2);
if (!/^[\w-]+$/.test(campaign ?? '') || !existsSync(data)) throw Error('Provide a campaign and SQLite snapshot');
const dir = 'artifacts/' + campaign;
mkdirSync(dir, { recursive: true });
const jobs = [];
const chart = (name, only, ...args) => jobs.push([name, ['scripts/chart-bench/run.mjs', '--no-build', '--data=' + data, '--only=' + only, ...args], 160]);
const dash = (name, group, ...args) => jobs.push([name, ['--import', './test/register-tsx.mjs', 'scripts/bench/run.mjs', '--limit', '155', '--groups', group, ...args], 170]);
chart('slow','resize-heavy,resize-west,engine-wide,engine-charts16,history-deep20','--throttle=4');
chart('slowBase','resize-heavy,resize-west','--throttle=4','--ref=ff4a78b');
chart('adaptive','resize-heavy,resize-west','--throttle=4');
chart('normal','resize-east,resize-west,resize-heavy');
chart('realSoak','real-soak');
chart('edges','resize-south,resize-north,resize-corner,resize-saved,resize-touched,resize-wide,resize-draw500,resize-shared4,resize-shared4-row,resize-shared8,resize-axis');
chart('scale','resize-west,resize-east,resize-heavy,resize-shared4','--dpr=1.25');
chart('recorded','engine-real-1D,engine-real-1D-20ind,engine-real-1W,engine-real-5m,engine-real-1m,engine-real-BTC');
chart('travel','history-held,history-cold,history-5m,history-20ind,history-soak');
chart('actions','rapid,keys,timeframe,live,engine-base,engine-charts4,engine-charts8,engine-charts16');
chart('timeStress','soak,engine-draw500','--headless');
dash('check','renders','--check');
dash('watch','watch','--sizes','50,100,500,1000,2000,5000');
dash('columns','watch','--sizes','col10,col25,col50,col100');
dash('soak','soak');
dash('links','linked','--layouts','link4,mix50','--runs','2');
dash('controls','panels,failures,tabs','--runs','2');
dash('details','linked,panels','--layouts','mix50','--runs','4');
dash('previousLinks','linked','--dist','artifacts/bench-99b1a73','--layouts','mix50','--runs','1');
dash('revisit','revisit,idle','--layouts','p8,mix25,mix50','--runs','5');
dash('grid','grid,busyPan','--layouts','mix25,mix50','--runs','2');
dash('tablet','opening,grid','--layouts','p8','--runs','1','--viewport','1024x768','--network','180,12','--dpr','1.25');
dash('limited','opening','--layouts','p4','--runs','1','--cpu','4,6','--network','180,12');
dash('sizes','opening','--layouts','p1,p4,p8,p16,mix50','--runs','1','--delay','120');
const selected = jobs.filter(([key]) => process.argv.length <= 4 || process.argv.slice(4).includes(key));
if (!selected.length) throw Error('No matching campaigns');
let done = 0;
const report = msg => { const line = new Date().toISOString() + ' ' + done + '/' + selected.length + ' ' + msg;
  appendFileSync(dir+'/progress.log', line+'\n'); console.log(line); };
for (const [key, args, limit] of selected) {
  const base = dir + '/' + key;
  if (existsSync(base + '.done')) { done++; continue; }
  if (existsSync(base + '.failed')) { report('inspect previous failure: '+key); process.exitCode = 1; continue; }
  report('start ' + key);
  const child = spawn(process.execPath, [...args, '--out=' + base + '.json'], { stdio: ['ignore','pipe','pipe'] });
  const start = Date.now();
  let last = start, reason = '';
  for (const stream of [child.stdout,child.stderr]) stream.on('data', chunk => {
    last = Date.now(); appendFileSync(base+'.log', chunk);
  });
  const guard = setInterval(() => {
    if (Date.now() - start > limit*1000 || Date.now() - last > 105000) {
      reason = 'timeout or no progress'; child.kill(); clearInterval(guard);
    }
  }, 1000);
  const code = await new Promise(resolve => child.once('close', resolve));
  clearInterval(guard);
  done++;
  const failed = code !== 0 || reason;
  writeFileSync(base + (failed ? '.failed' : '.done'), reason || String(code));
  report((failed ? 'FAIL ' : 'ok ') + key + ' ' + Math.round((Date.now()-start)/1000) + 's ' + reason);
  if (failed) { process.exitCode = 1; break; }
}
