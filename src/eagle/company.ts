import type { Inputs, Register } from './extension.ts';

export const companyInputs:Inputs = {
  companyName:'string', website:'string', ceo:'string', ceoFounder:'flag', newCeo:'flag', ceoDate:'date',
  employees:'number', country:'string', state:'string', zipCode:'string', phoneNumber:'string', ipoDate:'date',
  sharesFloat:'number', sharesOutstanding:'number', securityType:'string', exchange:'string',
  nextEarningsDate:'date', earningsTime:'string', earningsStatus:'string', lastEarningsDate:'date',
  paysDividend:'flag', dividendAmount:'number', dividendFrequency:'string', dividendPerShareY:'number', dividendsMonthly:'series',
  declarationDate:'date', exDividendDate:'date', recordDate:'date', payDate:'date', city:'string',
  incorporationDate:'date', companyDescription:'string', expectedDividend:'number',
  sector:'string', industry:'string', industryName:'string', industryGroup:'string', subIndustry:'string',
  nasdaq100:'flag', sp500:'flag', dowJones:'flag', russell2000:'flag',
};

const details:[number|string,string,string][]=[
  [17,'companyName','Nome da empresa ou do instrumento.'],[20009,'website','Site da empresa.'],
  [20010,'ceo','Nome do CEO em exercício.'],[20011,'ceoFounder','CEO fundador ou cofundador.'],
  [20012,'newCeo','Nomeação recente segundo a fonte. Para a janela de 12 meses use newCeo12m.'],
  [20013,'ceoDate','Início do mandato do CEO.'],[20014,'employees','Total de funcionários.'],
  [10011,'country','País de domicílio.'],[20015,'state','Estado ou região.'],
  [20016,'zipCode','Código postal em texto, preservando zeros à esquerda.'],[20017,'phoneNumber','Telefone da empresa.'],
  [20018,'ipoDate','Data da oferta pública inicial.'],[10005,'sharesFloat','Quantidade de ações em livre circulação, em unidades.'],
  [10004,'sharesOutstanding','Total de ações em circulação, em unidades.'],
  [10006,'securityType','Tipo do instrumento. Use ETF, ETN, CEF, ADR ou STOCK.'],[10007,'exchange','Bolsa de negociação.'],
  [10012,'nextEarningsDate','Próxima divulgação de resultados prevista na data de corte.'],
  [20022,'earningsTime','Horário previsto de divulgação, com o fuso ou sessão da fonte.'],
  [20023,'earningsStatus','Situação da próxima divulgação, por exemplo confirmada ou estimada.'],
  [20029,'lastEarningsDate','Última divulgação de resultados já publicada.'],
  [20246,'paysDividend','Política vigente de dividendos ordinários.'],[20247,'dividendAmount','Dividendo bruto por ação do evento atual.'],
  [20248,'dividendFrequency','Frequência do dividendo ordinário.'],
  [20251,'declarationDate','Data do anúncio do dividendo.'],[20252,'exDividendDate','Data ex-dividendo.'],
  [20253,'recordDate','Data de registro do dividendo.'],[20254,'payDate','Data do pagamento do dividendo.'],
  ['MS-140','city','Cidade da sede.'],['MS-143','incorporationDate','Data de constituição da empresa.'],
  ['MS-144','companyDescription','Descrição das atividades da empresa.'],['MS-170','expectedDividend','Dividendo esperado por ação no próximo evento.'],
  [10010,'nasdaq100','Componente do Nasdaq 100.'],[10009,'sp500','Componente do S&P 500.'],
  [20019,'dowJones','Componente do Dow Jones Industrial Average.'],[20020,'russell2000','Componente do Russell 2000.'],
  [29,'industryGroup','Grupo da empresa na taxonomia informada.'],[21,'industry','Indústria na taxonomia informada.'],
  [30,'subIndustry','Subindústria na taxonomia informada.'],
];

export const company:Register=add=>{
  for (const [canonical,id,label] of details) {
    const format=companyInputs[id];
    const numeric=format==='number' || format==='flag';
    const unit=format==='flag' ? '1/0' : format==='date' ? 'AAAA-MM-DD' : undefined;
    add(canonical,id,label+' Dado de cadastro em '+id+'.',ctx=>{
      if (numeric) {
        const n=ctx.num(id);
        return n!=null && n>=0 ? n : null;
      }
      const text=ctx.text(id);
      if (text && ctx.asOf && format==='date') {
        if (id==='nextEarningsDate' && text<ctx.asOf) return null;
        if (['ceoDate','ipoDate','lastEarningsDate','incorporationDate'].includes(id) && text>ctx.asOf) return null;
      }
      return text;
    },{type:numeric?'number':'string',mode:'input',unit});
  }
  add('MS-057','industryName','Nome da indústria. Usa industry quando não há uma descrição própria.',
    c=>c.text('industryName') ?? c.text('industry'),{type:'string',mode:'input'});
  for (const [code,id,types] of [[10008,'isEtfOrEtn',['ETF','ETN']],['MS-136','isEtf',['ETF']],
    ['MS-137','isEtfOrClosedEndFund',['ETF','CEF','CLOSED-END FUND']],['MS-139','isAdr',['ADR']]] as const) {
    add(code,id,'Verifica se securityType é '+types.join(' ou ')+'.',c=>{
      const type=c.text('securityType')?.toUpperCase();
      return type ? Number((types as readonly string[]).includes(type)) : null;
    },{unit:'1/0'});
  }
  add(20030,'daysSinceEarnings','Dias corridos desde a última divulgação até a data de corte em UTC.',c=>{
    const last=c.get('lastEarningsDate');
    return c.asOf && typeof last==='string' ? (Date.parse(c.asOf)-Date.parse(last))/86400000 : null;
  },{unit:'dias'});
  add('MS-145','newCeo12m','CEO empossado nos últimos 12 meses, inclusive a data de corte.',c=>{
    const since=c.get('ceoDate');
    if (!c.asOf || typeof since!=='string') return null;
    const cutoff=new Date(c.asOf);
    cutoff.setUTCFullYear(cutoff.getUTCFullYear()-1);
    return Number(Date.parse(since)>cutoff.getTime());
  },{unit:'1/0'});
  add(20249,'annualDividend','Soma dos 12 últimos meses de dividendos ordinários por ação em dividendsMonthly. Sem a série, usa o total informado em dividendPerShareY.',c=>{
    const months=c.series('dividendsMonthly');
    if (months.length) {
      if (months.length<12) return null;
      let total=0;
      for (const payment of months.slice(0,12)) {
        if (payment===null || payment<0) return null;
        total+=payment;
      }
      return total;
    }
    const v=c.num('dividendPerShareY');
    return v!=null && v>=0 ? v : null;
  },{unit:'moeda/ação'});
  add(20250,'dividendYield','Dividendo anual por ação dividido pelo último preço na mesma moeda, em porcentagem.',c=>{
    const dividend=c.get('annualDividend'),price=c.get('price');
    return typeof dividend==='number' && typeof price==='number' && price>0 ? 100*dividend/price : null;
  },{unit:'%'});
};
