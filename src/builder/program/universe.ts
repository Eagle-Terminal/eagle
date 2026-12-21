import type { Feed } from '../pineMarket.ts';
import { periodKey } from '../pineMarket.ts';
import type { WeeklyClose } from '../../stage/stage.ts';
import type { Bar } from '../series.ts';

type Week=WeeklyClose & Partial<Bar>;
export type Member = {symbol:string; sector:string|null; weeks:Week[]; incomplete?:boolean};
export const maxWeeks=260;
// O dia 1 da época Unix foi sexta-feira, 02/01/1970.
export const weekFriday=(utcDay:number)=>1+7*Math.ceil((utcDay-1)/7);
export const completeBars=(weeks:Week[]):weeks is (WeeklyClose & Bar)[] =>
  weeks.every(w=>Number.isFinite(w.open) && Number.isFinite(w.high) && Number.isFinite(w.low) && Number.isFinite(w.volume));
export const weeklyMode = (code:string) => /^\s*\/\/@universe[ \t]+weekly[ \t]*$/m.test(code);

// Comece pelo último pregão de cada semana. Formate só as datas que entram
// na resposta, sem converter todo o CSV para texto e depois de volta para UTC.
function completeWeeks(bars:Feed['bars']):Week[] {
  if (!bars.length) return [];
  const day=86400000;
  const last=Math.floor(bars.at(-1)!.openTime!/day);
  const iso=(n:number)=>new Date(n*day).toISOString().slice(0,10);
  const result:(WeeklyClose & Bar)[]=[];
  let previous=Infinity;
  for (let i=bars.length-1;i>=0;i--) {
    const date=Math.floor(bars[i].openTime!/day);
    const friday=weekFriday(date);
    if (friday>last) continue;
    const b=bars[i];
    if (friday===previous) {
      const week=result.at(-1)!;
      week.open=b.open;
      week.openTime=b.openTime;
      week.high=Math.max(week.high,b.high);
      week.low=Math.min(week.low,b.low);
      week.volume+=b.volume;
      continue;
    }
    if (result.length===maxWeeks) break;
    result.push({...b,week:iso(friday),date:iso(date)});
    previous=friday;
  }
  return result.reverse();
}

// Uma única série por ativo. Prefere candles semanais explícitos a agregar dias.
// A última semana diária só entra quando a sexta já está no arquivo.
export function weeklyUniverse(feeds:readonly Feed[],liveThrough?:number):Member[] {
  const sources=new Map<string,Feed>();
  for (const feed of feeds) {
    const key=periodKey(feed.period);
    if (key==='W' || (key==='D' && !sources.has(feed.symbol))) sources.set(feed.symbol,feed);
  }
  return [...sources.values()].map(({symbol,bars:raw,period,incomplete})=>{
    const bars=liveThrough===undefined ? raw : raw.filter(bar=>bar.closeTime!<liveThrough);
    const weeks=periodKey(period)==='D' ? completeWeeks(bars) : bars.slice(-maxWeeks).map(b=>{
      const date=new Date(b.closeTime!).toISOString().slice(0,10);
      return {...b,week:date,date};
    });
    return {symbol,sector:null,weeks,...(incomplete && {incomplete:true})};
  }).filter(member=>member.symbol && member.weeks.length);
}
