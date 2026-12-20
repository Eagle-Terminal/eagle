import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HISTORY_SEARCH } from '../chart/historyUniverse.ts';
import { emptyLink } from './connection.ts';
import { quoteBudget, type QuoteData } from './quoteSpec.ts';
import { createSDKBridge, type SDKData } from './sdk.ts';

function session(quotes?:QuoteData, base:Partial<SDKData>={}) {
  const history:string[]=[], notices:string[]=[];
  const budget=quoteBudget();
  const sdk=createSDKBridge({symbol:'',period:'D',bars:[],source:'local',...base},undefined,
    d=>history.push(d.symbol),{data:quotes,request:budget.add,notice:reason=>notices.push(reason)});
  const reset=()=>{ budget.clear(); history.length=0; sdk.reset(); };
  reset();
  function call(method:string,...args:unknown[]) {
    const {result,error}=JSON.parse(sdk.request(JSON.stringify([method,...args])));
    if (error) throw Error(error);
    return result;
  }
  return {call,history,notices,demand:budget.current,reset,update:sdk.update};
}

const asOf='2026-12-04';
const data:QuoteData={
  directory:{AAPL:{sp500:1,sector:'Technology'},MSFT:{sp500:1,sector:'Technology'},SPY:{sp500:0}},
  rows:[
    {symbol:'MSFT',asOf,values:{price:50,changePct:1,volume:22,sma200:null}},
    {symbol:'AAPL',asOf,values:{price:80,changePct:-1,volume:11,sma200:70}},
  ],
};

test('a named index first resolves membership, then loads ranked fields without an ETF or a chart request',()=>{
  const query={universe:'SP500',fields:['symbol','MA200'],sort:'price',order:'desc',filters:{volume:{gte:10}},limit:1};
  const empty=session({rows:[],directory:{}});
  assert.equal(empty.call('scan',query).coverage.status,'unavailable');
  assert.match(empty.notices[0],/classification/);
  assert.deepEqual(empty.demand(),{symbols:[],fields:[],directory:true});
  const sdk=session(data);
  const a=sdk.call('scan',query);
  assert.equal(a.total,2);
  assert.deepEqual(a.rows,[{symbol:'AAPL',MA200:70}]);
  assert.deepEqual(a.coverage.sessions,[asOf]);
  assert.equal(a.coverage.status,'partial');
  assert.deepEqual(sdk.call('query',{...query,offset:1}),[{symbol:'MSFT',MA200:null}]);
  assert.deepEqual(sdk.demand(),{symbols:['AAPL','MSFT'],fields:['price','sma200','volume'],directory:true});
  assert.deepEqual(sdk.history,[]);
  sdk.reset();
  assert.equal(sdk.call('scan',query).total,2);
  assert.equal(sdk.demand()?.symbols.length,2);
});

test('quotes and daily get coalesce tickers and canonical columns, with no silent 300-bar fallback',()=>{
  const sdk=session(data,{symbol:'AAPL'});
  assert.equal(sdk.call('get','aapl','CLOSE'),80);
  assert.deepEqual(sdk.call('get','msft',['price','PCT_D']),{price:50,PCT_D:1});
  const page=sdk.call('quotes',['AAPL','MSFT','NVDA','AAPL']);
  assert.deepEqual(page.rows.map((r:{symbol:string})=>r.symbol),['AAPL','MSFT']);
  assert.equal(page.coverage.missing,1);
  assert.equal(page.coverage.status,'partial');
  assert.equal(page.total,2);
  assert.deepEqual(sdk.demand(),{symbols:['AAPL','MSFT','NVDA'],fields:['changePct','price','volume'],directory:false});
  assert.deepEqual(sdk.history,[]);
  sdk.call('history','MSFT',{limit:30});
  assert.deepEqual(sdk.history,['MSFT']);
  const intraday=session(data,{period:'15'});
  assert.equal(intraday.call('get','MSFT','price'),null);
  assert.deepEqual(intraday.history,['MSFT']);
  assert.equal(intraday.demand(),undefined);
});

test('watchlist edits, sector filters and Screener queries stay local to the panel',()=>{
  const link={...emptyLink(),watchlists:[{name:'Desk',symbols:['MSFT','AAPL']}]};
  const sdk=session(data,{link});
  const query={universe:'watchlist:Desk',fields:['symbol','sector','price'],sort:'price'};
  assert.deepEqual(sdk.call('universe','sector:Technology').sort(),['AAPL','MSFT']);
  assert.deepEqual(sdk.call('watchlists.get','Desk'),['MSFT','AAPL']);
  assert.equal(sdk.call('screener.run','Alta','Desk')[0].symbol,'MSFT');
  assert.equal(sdk.call('scan',query).total,2);
  sdk.update({...link,watchlists:[{name:'Desk',symbols:['AAPL']}]});
  sdk.reset();
  assert.deepEqual(sdk.call('scan',query).rows,[{symbol:'AAPL',price:80,sector:'Technology'}]);
  assert.deepEqual(sdk.demand(),{symbols:['AAPL'],fields:['price'],directory:true});
  assert.equal(session(data).call('universeInfo','watchlist:Desk').status,'unavailable');
});

test('rejects invalid batches before I/O, honors the as-of cutoff, and keeps CSV offline',()=>{
  const sdk=session(data,{liveThrough:Date.parse(asOf+'T18:00Z')});
  assert.throws(()=>sdk.call('quotes','all',{fields:['unknown']}),/Campo desconhecido/);
  assert.throws(()=>sdk.call('quotes','all',{fields:['beta']}),/indisponível/);
  assert.throws(()=>sdk.call('scan',{fields:['price'],universe:'all',limit:501}),/500/);
  assert.throws(()=>sdk.call('universe',Array(5001).fill('AAPL')),/5.000/);
  assert.equal(sdk.demand(),undefined);
  assert.equal(sdk.call('quotes',['MSFT']).total,0);
  assert.equal(sdk.call('get','MSFT','price'),null);
  const csv=session(data,{source:'csv',symbol:'AAPL'});
  assert.deepEqual(csv.call('universe','all'),['AAPL']);
  assert.equal(csv.call('get','MSFT','price'),null);
  assert.equal(csv.call('quotes',['MSFT']).total,0);
  assert.equal(csv.demand(),undefined);
  assert.deepEqual(csv.history,[]);
});

test('large explicit queries fit the bridge and reserve only the union of columns and symbols',()=>{
  const sdk=session();
  const tickers=Array.from({length:5000},(_,i)=>HISTORY_SEARCH[i%HISTORY_SEARCH.length].ticker);
  sdk.call('quotes',tickers,{fields:['price']});
  assert.equal(sdk.demand()?.symbols.length,HISTORY_SEARCH.length);
  const budget=quoteBudget();
  const symbols=Array.from({length:5000},(_,i)=>String(i));
  const fields=Array.from({length:24},(_,i)=>'f'+i);
  budget.add({symbols,fields,directory:false});
  assert.equal(budget.add({symbols,fields,directory:false}),false);
  assert.throws(()=>budget.add({symbols:['0'],fields:['oneMore'],directory:true}),/120.000/);
  assert.throws(()=>budget.add({symbols:['extra'],fields,directory:false}),/5.000/);
  assert.equal(budget.current()?.fields.length,24);
  assert.equal(budget.current()?.directory,false);
});
