import type { Context, Inputs, Register } from './extension.ts';

// O índice zero é o período completo mais recente já divulgado no corte.
// Preserve cada posição ausente com null para não deslocar as bases de comparação.
export const fundamentalInputs: Inputs = {
  epsQ:'series', epsY:'series', salesQ:'series', salesY:'series',
  epsCalendarY:'series', salesCalendarY:'series', epsDilutedQ:'series',
  grossProfitQ:'series', grossProfitY:'series', pretaxProfitQ:'series', pretaxProfitY:'series',
  netProfitQ:'series', netProfitY:'series', afterTaxProfitQ:'series', afterTaxProfitY:'series',
  commonNetProfitQ:'series', commonNetProfitY:'series',
  equityQ:'series', equityY:'series', assetsQ:'series', assetsY:'series',
  operatingCashFlowQ:'series', operatingCashFlowY:'series', capexQ:'series',
  sharesQ:'series', sharesY:'series', peY:'series',
  sharesOutstanding:'number', debt:'number', longTermDebt:'number', cash:'number',
  preferredStock:'number', minorityInterest:'number', currentAssets:'number',
  currentLiabilities:'number', liabilities:'number', sp500PE:'number', dividendPerShareY:'number',
  completeQ:'flag', completeY:'flag',
};

type N = number | null;
type Period = 'Q' | 'Y';
type At = (i:number) => N;
const pct = {unit:'%'};
const flag = {unit:'1/0'};
const ratio = {unit:'×'};
const money = {unit:'moeda'};
const perShare = {unit:'moeda/ação'};
const positive = (n:N) => n != null && n > 0 ? n : null;
const divide = (a:N, b:N, scale=1) => a == null || b == null || b <= 0 ? null : scale*a/b;
const difference = (a:N, b:N) => a == null || b == null ? null : a-b;
const change = (a:N, b:N) => b == null ? null : divide(difference(a,b),Math.abs(b),100);
const compare = (a:N, b:N, test:(a:number,b:number)=>boolean) =>
  a == null || b == null ? null : Number(test(a,b));
// Taxas matematicamente iguais podem divergir nos últimos bits da regressão.
const equal = (a:number,b:number) => Math.abs(a-b)<=1e-12*Math.max(1,Math.abs(a),Math.abs(b));
const greater = (a:number,b:number) => a>b && !equal(a,b);
const atLeast = (a:number,b:number) => a>b || equal(a,b);
const less = (a:number,b:number) => a<b && !equal(a,b);

function value(c:Context, key:string, symbol=c.symbol) {
  const n=c.get(key,symbol);
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
}

function windowValues(n:number, at:At) {
  const values:number[]=[];
  if (!n) return null;
  for (let i=0;i<n;i++) {
    const v=at(i);
    if (v == null) return null;
    values.push(v);
  }
  return values;
}

function sum(n:number, at:At) {
  return windowValues(n,at)?.reduce((total,v)=>total+v,0) ?? null;
}

function average(n:number, at:At) {
  return divide(sum(n,at),n);
}

function rising(n:number, at:At) {
  const values=windowValues(n+1,at);
  return values && Number(values.every((v,i)=>!i || less(v,values[i-1])));
}

function complete(c:Context, key:string, period:Period) {
  if (c.num('complete'+period)!==1) return null;
  const series=c.series(key+period);
  return windowValues(series.length,i=>series[i]);
}

function growth(c:Context, key:string, period:Period, fiscal=false):At {
  const seriesKey=period==='Y' && !fiscal && c.series(key+'CalendarY').length
    ? key+'CalendarY' : key+period;
  return i=>change(c.num(seriesKey,i),c.num(seriesKey,i+(period==='Q'?4:1)));
}

function margin(c:Context, profit:string, period:Period):At {
  return i=>divide(c.num(profit+period,i),c.num('sales'+period,i),100);
}

function onCapital(c:Context, key:'assets'|'equity', period:Period):At {
  const profit=key==='equity' && c.series('commonNetProfit'+period).length
    ? 'commonNetProfit' : 'netProfit';
  return i=>divide(c.num(profit+period,i),average(2,j=>c.num(key+period,i+j)),100);
}

function price(c:Context) {
  return positive(value(c,'price'));
}

function marketCap(c:Context) {
  const p=price(c), n=positive(c.num('sharesOutstanding'));
  return p==null || n==null ? null : p*n;
}

function enterpriseValue(c:Context) {
  const cap=marketCap(c), debt=c.num('debt'), cash=c.num('cash');
  const preferred=c.num('preferredStock'), minority=c.num('minorityInterest');
  return cap==null || debt==null || cash==null || preferred==null || minority==null
    ? null : cap+debt+preferred+minority-cash;
}

function earningsMultiple(c:Context, runRate=false) {
  const key=c.series('epsDilutedQ').length?'epsDilutedQ':'epsQ';
  const eps=runRate?c.num(key,0):sum(4,i=>c.num(key,i));
  return divide(price(c),eps==null?null:eps*(runRate?4:1));
}

// Regressão log-linear sobre totais móveis positivos. O intervalo de N anos
// inclui as duas pontas e precisa de 4N+4 trimestres contíguos.
function fitTTM(c:Context, key:string, years:number) {
  const n=4*years+1, mid=(n-1)/2;
  const series=windowValues(n,i=>positive(sum(4,j=>c.num(key+'Q',i+j))));
  if (!series) return null;
  const y=series.map(Math.log);
  const mean=y.reduce((a,b)=>a+b,0)/n;
  let xx=0, xy=0;
  for (let i=0;i<n;i++) {
    const x=mid-i; // O passado está à direita da série.
    xx+=x*x;
    xy+=x*(y[i]-mean);
  }
  const slope=xy/xx;
  const mse=y.reduce((s,v,i)=>s+(v-mean-slope*(mid-i))**2,0)/n;
  return {growth:100*Math.expm1(slope*4), stability:100*Math.sqrt(mse)};
}

// O vetor de símbolos pertence a uma única sessão e data. Cada distribuição
// é ordenada uma vez, mesmo quando o screener avalia todos os papéis.
const distributions=new WeakMap<readonly string[],Map<string,Map<string,number>>>();
function peerResult(c:Context, key:string, metric:(symbol:string)=>N,
  operation:'percentile'|'rank'|'belowMedian'|'atLeastMedian', group?:string) {
  let session=distributions.get(c.symbols);
  if (!session) distributions.set(c.symbols,session=new Map());
  const cached=session.get(key);
  if (cached) return cached.get(c.symbol) ?? null;
  const rows=new Map<string, [string,number][]>();
  for (const symbol of c.symbols) {
    const category=group ? c.get(group,symbol) : 'all';
    if (typeof category!=='string' || !category) continue;
    const n=metric(symbol);
    if (n==null || !Number.isFinite(n)) continue;
    if (!rows.has(category)) rows.set(category,[]);
    rows.get(category)!.push([symbol,n]);
  }
  const scores=new Map<string,number>();
  for (const peers of rows.values()) {
    if (peers.length<2) continue;
    peers.sort((a,b)=>a[1]-b[1]);
    const mid=(peers.length-1)/2;
    const median=(peers[Math.floor(mid)][1]+peers[Math.ceil(mid)][1])/2;
    for (let i=0;i<peers.length;) {
      const current=peers[i][1];
      let end=i+1;
      while (end<peers.length && equal(peers[end][1],current)) end++;
      const score=operation==='rank' ? i+1
        : operation==='percentile' ? 50*(i+end-1)/(peers.length-1)
        : Number(operation==='belowMedian' ? less(current,median) : atLeast(current,median));
      for (;i<end;i++) scores.set(peers[i][0],score);
    }
  }
  session.set(key,scores);
  return scores.get(c.symbol) ?? null;
}

export const fundamentals:Register = add => {
  add(10003,'marketCap','Último preço × ações em circulação (sharesOutstanding). Exige classes compatíveis.',marketCap,money);
  for (const [key,label,unit,q,y,qGrowth,yGrowth,mean,acc,delta,high,annual] of [
    ['eps','EPS',perShare,20031,20043,[10700,10701,20078],[10702,10703,10704,20089],20092,20100,20105,20024,20743],
    ['sales','receita',money,20140,20151,[10710,10711,20187],[10712,10713,10714,20198],20201,20209,20214,20137,20744],
  ] as const) {
    add(high,key+'HighestQ1Y','Maior valor de '+label+' nos quatro últimos trimestres completos.',
      c=>{const values=windowValues(4,i=>c.num(key+'Q',i)); return values && Math.max(...values);},unit);
    add(annual,key==='eps'?'annualEarnings':'annualSales','Último valor anual de '+label+' divulgado em '+key+'Y.',
      c=>c.num(key+'Y',0),{...unit,mode:'input'});

    for (const period of ['Q','Y'] as const) {
      const quarterly=period==='Q';
      const periodName=quarterly?'trimestre':'exercício';
      const series=key+period;
      add(high+(quarterly?1:2),key+'Highest'+period+'Ever','Maior valor de '+label+' na série '+series+' completa. Requer complete'+period+' = 1.',
        c=>{const values=complete(c,key,period); return values && Math.max(...values);},unit);
      if (key==='eps') {
        add(quarterly?20027:20028,'firstProfitable'+period,'Posição do primeiro '+periodName+' com EPS positivo na série completa. 1 = último divulgado. Exige complete'+period+' = 1.',
          c=>{
            const first=complete(c,key,period)?.findLastIndex(n=>n>0);
            return first==null || first<0 ? null : first+1;
          },{unit:'posição'});
      }
      for (let i=0;i<(quarterly?11:6);i++) {
        // A sequência anual da receita pula LAB-20154, reservado à publicação intradiária.
        const code=quarterly?q+i:y+i+(key==='sales' && i>=3?1:0);
        add(code,series+(i+1),'Valor de '+label+' do '+(i+1)+'º '+periodName+' mais recente divulgado em '+series+'.',
          c=>c.num(series,i),{...unit,mode:'input'});
      }
      const codes=quarterly?qGrowth:yGrowth;
      const basis=quarterly?series:key+'CalendarY ou '+series;
      for (let i=0;i<(quarterly?13:6);i++) {
        const code=codes[i] ?? codes[codes.length-1]+i-codes.length+1;
        add(code,key+'Growth'+period+(i+1),'Variação anual de '+label+' no '+(i+1)+'º '+periodName+' mais recente sobre a base absoluta do ano anterior. Usa '+basis+'.',
          c=>growth(c,key,period)(i),pct);
      }
      for (let n=2;n<=5;n++) {
        add(mean+(quarterly?0:4)+n-2,key+'AvgGrowth'+n+period,'Média dos '+n+' crescimentos anuais mais recentes de '+label+' em '+basis+'.',
          c=>average(n,growth(c,key,period)),pct);
      }
    }
    for (let n=1;n<=5;n++) {
      add(acc+n-1,key+'Accel'+n+'Q','1 se o crescimento anual de '+label+' aumentou em cada uma das últimas '+n+' transições trimestrais.',
        c=>rising(n,growth(c,key,'Q')),flag);
      if (n>=2) add(delta+n-2,key+'Delta'+n+'Q','Diferença em valor de '+label+' entre o último trimestre e '+n+' trimestres antes.',
        c=>difference(c.num(key+'Q',0),c.num(key+'Q',n)),unit);
    }
  }

  add(20255,'peRatio','Preço sobre a soma do EPS diluído dos quatro últimos trimestres. Sem epsDilutedQ usa epsQ. Exige lucro positivo.',
    c=>earningsMultiple(c),ratio);
  add(20256,'peRunRate','Preço sobre quatro vezes o EPS diluído do último trimestre. Sem epsDilutedQ usa epsQ. Exige lucro positivo.',
    c=>earningsMultiple(c,true),ratio);

  for (const [id,key,profit,label,acc] of [
    [20258,'grossMargin','grossProfit','bruto',20279],
    [20289,'pretaxMargin','pretaxProfit','antes de impostos',null],
    [20310,'netMargin','netProfit','líquido',20331],
    [20341,'afterTaxMargin','afterTaxProfit','após impostos (convenção Eagle)',null],
  ] as const) {
    for (const period of ['Q','Y'] as const) {
      const q=period==='Q';
      for (let i=0;i<(q?11:10);i++) {
        add(id+(q?0:11)+i,key+period+(i+1),'Lucro '+label+' sobre receita no '+(i+1)+'º '+(q?'trimestre':'exercício')+' mais recente. Usa '+profit+period+' e sales'+period+'.',
          c=>margin(c,profit,period)(i),pct);
      }
      if (acc!=null) for (let n=1;n<=5;n++) {
        add(acc+(q?0:5)+n-1,key+'Accel'+n+period,'1 se a margem de lucro '+label+' aumentou em cada uma das últimas '+n+' transições '+(q?'trimestrais.':'anuais.'),
          c=>rising(n,margin(c,profit,period)),flag);
      }
    }
  }
  for (const [id,key,base,label] of [[20362,'roe','equity','patrimônio comum'],[20383,'roa','assets','ativo total']] as const) {
    for (const period of ['Q','Y'] as const) {
      const q=period==='Q';
      for (let i=0;i<(q?11:10);i++) {
        add(id+(q?0:11)+i,key+period+(i+1),'Lucro líquido do '+(i+1)+'º '+(q?'trimestre':'exercício')+' mais recente sobre a média do '+label+' no início e fim do período. Sem anualizar.',
          c=>onCapital(c,base,period)(i),pct);
      }
    }
  }
  add(20404,'bookValuePerShare','Patrimônio comum sobre ações em circulação na data do balanço. Usa equityQ e sharesQ.',
    c=>divide(c.num('equityQ',0),c.num('sharesQ',0)),perShare);
  add(20745,'annualRoeRoa','Texto JSON com o par anual em percentual, no formato [ROE, ROA]. Exige ambos os retornos.',
    c=>{
      const roe=onCapital(c,'equity','Y')(0), roa=onCapital(c,'assets','Y')(0);
      return roe==null || roa==null ? null : JSON.stringify([roe,roa]);
    },{type:'string'});

  marketSurge(add);
};

// Variantes com convenções explícitas do Eagle. A população é a da consulta.
const marketSurge:Register = add => {
  for (const [id,key,n] of [['MS-011','eps',3],['MS-051','sales',2],['MS-052','sales',3]] as const) {
    add(id,key+'AccelMS'+n+'Q','Eagle usa '+n+' transições trimestrais consecutivas de alta no crescimento anual de '+key+'.',
      c=>rising(n,growth(c,key,'Q')),flag);
  }
  for (const [key,mean,annual] of [['eps','MS-016','MS-022'],['sales','MS-050','MS-053']] as const) {
    add(mean,key+'AvgGrowth6Q','Média dos seis últimos crescimentos trimestrais de '+key+' sobre o mesmo trimestre do ano anterior.',
      c=>average(6,growth(c,key,'Q')),pct);
    add(annual,key+'FiscalGrowthY1','Crescimento no exercício fiscal mais recente em '+key+'Y.',
      c=>growth(c,key,'Y',true)(0),pct);
  }
  add('MS-023','epsFiscalGrowthY2','Crescimento fiscal do EPS no penúltimo exercício divulgado.',
    c=>growth(c,'eps','Y',true)(1),pct);
  for (const [id,key,n] of [
    ['MS-024','eps',1],['MS-025','eps',3],['MS-026','eps',5],
    ['MS-054','sales',3],['MS-055','sales',5],
  ] as const) {
    add(id,key+'Trend'+n+'Y','Taxa anualizada Eagle por regressão log-linear de '+(n*4+1)+' totais positivos de quatro trimestres. Requer '+(n*4+4)+' trimestres de '+key+'Q.',
      c=>fitTTM(c,key,n)?.growth ?? null,pct);
  }
  add('MS-017','epsQuarterBeatsTrend3Y','1 se o crescimento anual do EPS trimestral supera a taxa anualizada Eagle de três anos.',
    c=>compare(growth(c,'eps','Q')(0),value(c,'MS-025'),greater),flag);
  add('MS-027','epsTrend5YPercentile','Percentil da taxa anualizada Eagle de cinco anos no universo coberto. Empates recebem posição média.',
    c=>peerResult(c,'MS-027',s=>value(c,'MS-026',s),'percentile'),pct);
  add('MS-028','earningsStability','Eagle usa a raiz do erro quadrático médio da regressão log-linear do EPS móvel de cinco anos × 100. Menor indica mais estabilidade.',
    c=>fitTTM(c,'eps',5)?.stability ?? null,{unit:'pontos'});
  add('MS-035','epsFiscal6YAgo','EPS de seis exercícios antes do mais recente. Corresponde a epsY[6].',
    c=>c.num('epsY',6),{...perShare,mode:'input'});
  add('MS-036','sustainableGrowth','ROE do último exercício × fração do EPS anual retida após dividendos. Exige dividendPerShareY e EPS positivo.',
    c=>{
      const roe=onCapital(c,'equity','Y')(0), payout=divide(c.num('dividendPerShareY'),c.num('epsY',0));
      return roe==null || payout==null || payout<0 ? null : roe*(1-payout);
    },pct);
  add('MS-037','epsTTM','Soma do EPS reportado nos últimos quatro trimestres de epsQ.',
    c=>sum(4,i=>c.num('epsQ',i)),perShare);
  add('MS-038','epsTTMAbove4YAgo','1 se o EPS móvel de quatro trimestres supera epsY[4].',
    c=>compare(value(c,'MS-037'),c.num('epsY',4),greater),flag);
  add('MS-039','epsFiscalAbove4YAgo','1 se o último EPS fiscal supera epsY[4].',
    c=>compare(c.num('epsY',0),c.num('epsY',4),greater),flag);
  add('MS-040','epsTTMAtLeastFiscal','1 se o EPS móvel de quatro trimestres é maior ou igual ao último EPS fiscal.',
    c=>compare(value(c,'MS-037'),c.num('epsY',0),atLeast),flag);
  add('MS-043','epsTrend3YAtLeast5Y','1 se a taxa Eagle de três anos é maior ou igual à de cinco anos.',
    c=>compare(value(c,'MS-025'),value(c,'MS-026'),atLeast),flag);

  add('MS-060','enterpriseValueMillions','Capitalização + dívida + preferenciais + participação minoritária − caixa. Em milhões.',
    c=>divide(enterpriseValue(c),1e6),{unit:'milhões'});
  add('MS-106','roeFiscal','ROE do exercício mais recente, calculado com patrimônio médio.',
    c=>onCapital(c,'equity','Y')(0),pct);
  add('MS-107','roeAvg5Y','Média dos cinco últimos ROEs anuais completos.',
    c=>average(5,onCapital(c,'equity','Y')),pct);
  add('MS-108','pretaxMarginMS','Eagle usa a margem antes dos impostos do último trimestre divulgado.',
    c=>margin(c,'pretaxProfit','Q')(0),pct);
  add('MS-109','afterTaxMarginMS','Eagle usa a margem após impostos do último trimestre divulgado.',
    c=>margin(c,'afterTaxProfit','Q')(0),pct);
  for (let n=2;n<=6;n++) {
    add('MS-'+(108+n),'afterTaxMarginAvg'+n+'Q','Média aritmética das últimas '+n+' margens trimestrais após impostos.',
      c=>average(n,margin(c,'afterTaxProfit','Q')),pct);
  }
  add('MS-115','afterTaxMarginAccel','Eagle exige alta estrita da margem após impostos nas últimas três transições trimestrais.',
    c=>rising(3,margin(c,'afterTaxProfit','Q')),flag);
  add('MS-116','marginAtLeastIndustryMedian','1 se a margem líquida trimestral alcança a mediana dos ativos cobertos da mesma indústria.',
    c=>peerResult(c,'MS-116',s=>value(c,'LAB-20310',s),'atLeastMedian','LAB-21'),flag);
  add('MS-118','pePercentile','Percentil do P/L no universo coberto. Empates recebem posição média.',
    c=>peerResult(c,'MS-118',s=>value(c,'LAB-20255',s),'percentile'),pct);
  add('MS-119','peGroupRank','Posição entre os ativos cobertos do mesmo grupo. Menor P/L ocupa a posição 1. Empates compartilham posição.',
    c=>peerResult(c,'MS-119',s=>value(c,'LAB-20255',s),'rank','LAB-29'),{unit:'posição'});
  add('MS-120','peVsSp500Pct','P/L do ativo dividido pelo P/L comparável do índice (sp500PE), em %. Paridade = 100.',
    c=>divide(earningsMultiple(c),c.num('sp500PE'),100),pct);
  add('MS-121','peBelowAvg5Y','1 se o P/L atual é menor que a média dos últimos cinco P/L anuais positivos de peY.',
    c=>compare(earningsMultiple(c),average(5,i=>positive(c.num('peY',i))),less),flag);
  add('MS-123','peg','Eagle divide o P/L pela taxa positiva de crescimento do EPS de cinco anos em pontos percentuais.',
    c=>divide(earningsMultiple(c),value(c,'MS-026')),ratio);
  add('MS-124','dividendAdjustedPeg','P/L dividido pela soma da taxa Eagle de crescimento do EPS de cinco anos e do dividend yield em pontos percentuais.',
    c=>{
      const trend=value(c,'MS-026'), yieldPct=value(c,'LAB-20250');
      return trend==null || yieldPct==null ? null : divide(earningsMultiple(c),trend+yieldPct);
    },ratio);
  add('MS-125','priceToSales','Capitalização sobre a soma da receita dos últimos quatro trimestres.',
    c=>divide(marketCap(c),sum(4,i=>c.num('salesQ',i))),ratio);
  add('MS-126','priceToBook','Preço sobre valor contábil positivo por ação no último balanço.',
    c=>divide(price(c),value(c,'LAB-20404')),ratio);
  for (const [id,p] of [['MS-127','Q'],['MS-128','Y']] as const) {
    add(id,'cashFlowVsEps'+p,'Variação do fluxo de caixa operacional por ação sobre o EPS do mesmo '+(p==='Q'?'trimestre.':'exercício.'),
      c=>change(divide(c.num('operatingCashFlow'+p,0),c.num('shares'+p,0)),c.num('eps'+p,0)),pct);
  }
  add('MS-129','priceToCashFlow','Capitalização sobre o fluxo de caixa operacional dos últimos quatro trimestres.',
    c=>divide(marketCap(c),sum(4,i=>c.num('operatingCashFlowQ',i))),ratio);
  add('MS-130','evToFreeCashFlow','Valor da firma sobre fluxo operacional menos capex positivo, somados nos últimos quatro trimestres.',
    c=>divide(enterpriseValue(c),sum(4,i=>{
      const capex=c.num('capexQ',i);
      return capex==null || capex<0 ? null : difference(c.num('operatingCashFlowQ',i),capex);
    })),ratio);
  add('MS-131','currentRatio','Ativo circulante sobre passivo circulante.',
    c=>divide(c.num('currentAssets'),c.num('currentLiabilities')),ratio);
  add('MS-133','debtToEquityPct','Eagle usa a dívida financeira total sobre o patrimônio comum do último balanço.',
    c=>divide(c.num('debt'),c.num('equityQ',0),100),pct);
  add('MS-134','longTermDebtToWorkingCapital','Dívida de longo prazo sobre capital de giro positivo (ativo circulante menos passivo circulante).',
    c=>divide(c.num('longTermDebt'),difference(c.num('currentAssets'),c.num('currentLiabilities'))),ratio);
  add('MS-135','liabilitiesBelowIndustryMedian','1 se passivo total sobre ativo total fica abaixo da mediana da mesma indústria no universo coberto.',
    c=>peerResult(c,'MS-135',s=>divide(c.num('liabilities',undefined,s),c.num('assetsQ',0,s)),'belowMedian','LAB-21'),flag);
};
