import type { Context, Inputs, Register } from './extension.ts';

// Uma lista por data e por sessão do painel. Não compartilhe o resultado entre snapshots.
type Scores = Map<string,number>;
const scores = new WeakMap<readonly string[], Map<string,Scores>>();
function cached(c:Context,key:string,calculate:()=>Scores) {
  let session=scores.get(c.symbols);
  if (!session) scores.set(c.symbols,session=new Map());
  let map=session.get(key);
  if (!map) session.set(key,map=calculate());
  return map;
}

function percentile(c:Context,key:string,score:(row:Context)=>number|null) {
  return cached(c,key,()=>{
    const rows:[string,number][]=[];
    for (const symbol of c.symbols) {
      const row=c.peer?.(symbol);
      if (!row) continue;
      const n=score(row);
      if (n!==null && Number.isFinite(n)) rows.push([symbol,n]);
    }
    rows.sort((a,b)=>a[1]-b[1]);
    const result:Scores=new Map();
    for (let i=0;i<rows.length;) {
      let j=i+1;
      while (j<rows.length && rows[j][1]===rows[i][1]) j++;
      const pct=rows.length===1 ? 99 : Math.round(1+49*(i+j-1)/(rows.length-1));
      for (;i<j;i++) result.set(rows[i][0],pct);
    }
    return result;
  });
}
function strength(c:Context,days:number,weighted:boolean) {
  return percentile(c,(weighted?'RS':'AS')+days,row=>{
    const bars=row.metrics.daily;
    if (bars.length<=days) return null;
    const blocks=weighted && days>=21 ? days/21 : 1;
    let sum=0;
    for (let i=0;i<blocks;i++) {
      const last=bars.at(-1-i*21)!.close, first=bars.at(-1-i*21-days/blocks)!.close;
      if (!(first>0 && last>0)) return null;
      sum+=(last/first-1)*(blocks-i);
    }
    return sum/(blocks*(blocks+1)/2);
  });
}
function earningsScore(c:Context) {
  function block(ids:number[]) {
    let sum=0;
    for (const id of ids) {
      const n=c.get('LAB-'+id);
      if (typeof n!=='number') return null;
      sum+=Math.max(-300,Math.min(300,n));
    }
    return sum/ids.length;
  }
  const quarters=block([10700,10701]),years=block([10702,10703,10704]);
  return quarters===null ? years : years===null ? quarters : 0.6*quarters+0.4*years;
}
function groupRank(c:Context,by:string,days:number) {
  const name=c.get(by);
  if (typeof name!=='string') return null;
  const ranks=cached(c,by+days,()=>{
    const groups=new Map<string,{sum:number;n:number}>();
    for (const [symbol,score] of strength(c,days,false)) {
      const category=c.get(by,symbol);
      if (typeof category!=='string' || Number(c.get('price',symbol))<=5 ||
        Number(c.get('avgDollarVolume20d',symbol))<=1e7) continue;
      const group=groups.get(category) ?? {sum:0,n:0};
      group.sum+=score;
      group.n++;
      groups.set(category,group);
    }
    const sorted=Array.from(groups,([id,g])=>({id,value:g.sum/g.n})).sort((a,b)=>b.value-a.value);
    const result:Scores=new Map();
    let rank=0;
    sorted.forEach(({id,value},i)=>{
      if (!i || sorted[i-1].value!==value) rank=i+1;
      result.set(id,rank);
    });
    return result;
  });
  return ranks.get(name) ?? null;
}

type Coverage = {total:number; count:number};
type Industry = {members:string[]; low?:Coverage; high?:Coverage; cap?:number|null};
const industries=new WeakMap<readonly string[],Map<string,Industry>>();
function industryFor(c:Context) {
  const industry=c.get('industry');
  if (typeof industry!=='string') return;
  // Uma passagem por data de corte. Não percorra todo o universo para cada membro.
  let groups=industries.get(c.symbols);
  if (!groups) {
    groups=new Map();
    for (const symbol of c.symbols) {
      const name=c.get('industry',symbol);
      if (typeof name!=='string') continue;
      let group=groups.get(name);
      if (!group) groups.set(name,group={members:[]});
      group.members.push(symbol);
    }
    industries.set(c.symbols,groups);
  }
  return groups.get(industry);
}
function extremes(c:Context,key:'low'|'high',pct:boolean) {
  const group=industryFor(c);
  if (!group) return null;
  if (!group[key]) {
    let total=0,count=0;
    for (const symbol of group.members) {
      const touched=c.peer?.(symbol)?.metrics.extreme(key,'today');
      if (touched===0 || touched===1) { total++; count+=touched; }
    }
    group[key]={total,count};
  }
  const {total,count}=group[key];
  return !total ? null : pct ? count*100/total : count;
}

// As duas pontas precisam observar o mesmo pregão. Descarte a semana ainda
// aberta e exija semanas contíguas para não transformar lacunas em retornos.
function weeklyPairs(c:Context,weeks:number) {
  const pairs=c.metrics.relative(), bars=c.metrics.daily;
  const results:typeof pairs=[];
  if (!pairs.length) return results;
  const cutoff=Math.floor(bars.at(-1)!.openTime!/86400000);
  let friday=1+7*Math.floor((cutoff-1)/7);
  for (let i=pairs.length-1;i>=0 && results.length<=weeks;i--) {
    const date=Math.floor(bars[i+bars.length-pairs.length].openTime!/86400000);
    if (date>friday) continue;
    if (date<friday-4) return [];
    results.push(pairs[i]);
    friday-=7;
  }
  return results.length===weeks+1 ? results : [];
}
function regression(c:Context,alpha:boolean) {
  const p=weeklyPairs(c,52);
  if (!p.length) return null;
  let mx=0,my=0,variance=0,covariance=0;
  for (let i=1;i<=52;i++) {
    const x=p[i-1].benchmark/p[i].benchmark-1,y=p[i-1].close/p[i].close-1;
    const dx=x-mx;
    mx+=dx/i;
    my+=(y-my)/i;
    variance+=dx*(x-mx);
    covariance+=dx*(y-my);
  }
  if (!(variance>0)) return null;
  const beta=covariance/variance;
  return alpha ? 100*(my-beta*mx) : beta;
}

const supplied = [
  [20677,'salesRating'],[20678,'fundamentalRating'],[20679,'fundamentalRank'],[20680,'adRating','string'],
  [20681,'adRank'],[20682,'timeRating'],[20683,'timeRank'],[20684,'liquidityRating20d'],[20685,'liquidityRating50d'],
  [20686,'composite1m'],[20687,'composite3m'],[20688,'composite6m'],[20689,'composite12m'],[20693,'momentumScore1d'],
  ['MS-001','ibdCompositeRating'],['MS-002','ibdEpsRating'],['MS-003','ibdRsRating'],['MS-004','ibdIndustryRs','string'],
  ['MS-005','ibdSmrRating','string'],['MS-006','ibdAdRating','string'],['MS-056','ibdGroupRank'],
  ['MS-082','ibdRsRating3m'],['MS-083','ibdRsRating6m'],['MS-146','ibdNewAmerica','flag'],['MS-147','ibd50','flag'],
  ['MS-148','ibd8585','flag'],['MS-149','ibdBigCap20','flag'],['MS-161','ibdGroupRank1wAgo'],
  ['MS-162','ibdGroupRank3mAgo'],['MS-163','ibdGroupRank6mAgo'],['MS-169','ibdAdRating1wAgo','string']
] as const;
export const ratingInputs:Inputs=Object.fromEntries(supplied.map(([_,id,type])=>[id,type ?? 'number']));
export const rankings:Register=add=>{
  for (const [canonical,id,type] of supplied) {
    add(canonical,id,'Valor externo da lista ou do rating na data de corte. Informe '+id+' no JSON. Sem a fonte, retorna null.',
      c=>type==='string' ? c.text(id) : c.num(id),
      {mode:'provider',type:type==='string'?'string':'number',unit:type==='flag'?'1/0':undefined});
  }
  add(10540,'epsRating','Percentil Eagle de crescimento do EPS. Peso de 60% para dois trimestres e 40% para três anos, limitado a ±300% por observação. Usa o bloco completo se faltar o outro.',
    c=>percentile(c,'eps',earningsScore).get(c.symbol) ?? null,{unit:'1–99'});
  const horizons=['1d','1w','1m','3m','6m','9m','12m'];
  const windows=[1,5,21,63,126,189,252];
  for (const [i,n] of windows.entries()) {
    const suffix=horizons[i];
    const bounded=' Percentil no universo da mesma data, com empates pela média. Um ativo recebe 99.';
    add([20690,20691,10500,10501,10502,20692,10503][i],'rs'+suffix,
      (n<21?'Retorno em '+n+' pregões.':'Retornos de '+n/21+' blocos de 21 pregões com pesos lineares maiores nos blocos recentes.')+bounded,
      c=>strength(c,n,true).get(c.symbol) ?? null,{unit:'1–99'});
    if (i) add([20694,1744,20695,20696,20697,20698][i-1],'as'+suffix,'Retorno simples em '+n+' pregões.'+bounded,
      c=>strength(c,n,false).get(c.symbol) ?? null,{unit:'1–99'});
    if (n!==189) for (const [start,category] of [[10520,'sector'],[20699,'industryGroup'],[10510,'industry'],[20705,'subIndustry']] as const) {
      add(start+(n===252?5:i),category+'Rank'+suffix,'Posição da média dos percentis de retorno em '+n+' pregões por '+category+'. Exige membros com preço acima de 5 e volume financeiro médio de 20 dias acima de 10 milhões. Empates dividem a posição.',
        c=>groupRank(c,category,n));
    }
  }
  for (const [i,n] of [5,10,15,20,25,30,60,90].entries()) {
    for (const pct of [false,true]) add(pct ? i===0 ? 20588 : 20589+i : 20580+i,'rsDays'+(pct?'Pct':'')+n+'d',
      (pct?'Porcentagem':'Número')+' dos últimos '+n+' pregões com retorno superior a SPY. Exige fechamentos alinhados.',c=>{
        const pairs=c.metrics.relative();
        if (pairs.length<=n) return null;
        let count=0;
        for (let j=pairs.length-n;j<pairs.length;j++) if (pairs[j].value>pairs[j-1].value) count++;
        return pct ? count*100/n : count;
      },{unit:pct?'%':'dias'});
  }
  add(20569,'vsSp50026w','Retorno da ação menos o de SPY, aproximação do S&P 500 em 26 semanas encerradas.',c=>{
    const p=weeklyPairs(c,26);
    return p.length ? 100*(p[0].close/p[26].close-p[0].benchmark/p[26].benchmark) : null;
  },{unit:'p.p.'});
  const flag={unit:'1/0'};
  add('MS-079','rsLineNearHigh','Linha ativo/SPY a até 5% da máxima de 252 pregões.',c=>c.metrics.nearRsHigh(5),flag);
  add('MS-080','rsLineNewHigh','Linha ativo/SPY acima das demais leituras da janela de 252 pregões.',c=>c.metrics.rsExtreme(252,'high'),flag);
  add('MS-081','rsLineNewLow','Linha ativo/SPY abaixo das demais leituras da janela de 252 pregões.',c=>c.metrics.rsExtreme(252,'low'),flag);
  add('MS-104','weeklyAlpha','Intercepto da regressão de 52 retornos semanais contra SPY. Aproximação Eagle.',c=>regression(c,true),{unit:'%'});
  add('MS-105','weeklyBeta','Inclinação da regressão de 52 retornos semanais contra SPY. Aproximação Eagle do beta semanal.',c=>regression(c,false));
  for (const [i,id] of ['industryHighs','industryHighsPct','industryLows','industryLowsPct'].entries()) {
    add('MS-'+(156+i),id,(i%2?'Percentual':'Quantidade')+' de membros da indústria que tocaram a '+(i<2?'máxima':'mínima')+' de 52 semanas hoje. Usa apenas membros com cobertura.',
      c=>extremes(c,i<2?'high':'low',!!(i%2)),{unit:i%2?'%':'ativos'});
  }
  add('MS-160','industryMarketCap','Soma do valor de mercado dos membros da indústria neste universo. Exige capitalização de todos os membros.',c=>{
    const group=industryFor(c);
    if (!group) return null;
    if (group.cap!==undefined) return group.cap;
    let total=0;
    for (const s of group.members) {
      const cap=c.get('LAB-10003',s);
      if (typeof cap!=='number') return group.cap=null;
      total+=cap;
    }
    return group.cap=total/1e9;
  },{unit:'bilhões'});
  add('MS-164','indexChange5d','Retorno de SPY em cinco pregões alinhados com o ativo.',c=>{
    const pairs=c.metrics.relative();
    return pairs.length>=6 ? 100*(pairs.at(-1)!.benchmark/pairs.at(-6)!.benchmark-1) : null;
  },{unit:'%'});
  add('MS-165','industrySize','Quantidade de ativos na mesma indústria do universo na data de corte.',c=>industryFor(c)?.members.length ?? null,{unit:'ativos'});
};
