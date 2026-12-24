// Persist provenance beside the fields that were actually replaced. Do not infer
// SEC/FMP from shared financial statement values returned by older importers.
export function commercialSignals(snapshot,errors,fmp,massive) {
  function signal(source, hasData, failures) {
    const code = failures.find(e => Number.isInteger(e.status))?.status;
    const state = hasData ? failures.length ? 'partial':'ok' : failures.length ? 'error':'partial';
    return {source, state, origin:'upstream', code};
  }
  const signals = [];
  if (fmp) signals.push(signal('fmp',Boolean(snapshot.quarter?.length && snapshot.annual?.length),
    errors.filter(e=>e.dataset?.startsWith('/stable/'))));
  if (massive) signals.push(signal('short',Boolean(snapshot.shortInterest?.length),
    errors.filter(e=>e.dataset==='/stocks/v1/short-interest')));
  return signals;
}

export function provenance(previous, fields, secFields, at) {
  const values = {...previous};
  for (const field of fields) {
    // Merged profiles carry mixed provenance and are deliberately excluded.
    if (!['quarter','annual','earnings','dividends','estimates','shortInterest'].includes(field)) continue;
    values[field] = {source: field === 'shortInterest' ? 'short' : secFields.has(field) ? 'sec' : 'fmp', at};
  }
  return values;
}

export function sourceHeader(data) {
  const values = new Map();
  for (const field of ['quarter','annual','earnings','dividends','estimates','shortInterest']) {
    const tag = data.monitorFields?.[field];
    if (!tag || !['fmp','sec','short'].includes(tag.source) || !Number.isSafeInteger(tag.at) ||
      !Array.isArray(data[field]) || !data[field].length) continue;
    values.set(tag.source, Math.min(values.get(tag.source) ?? Infinity,tag.at));
  }
  return [...values].map(([key,time]) => key + ':' + time).join(',');
}

export function parseProviders(header) {
  if (!header || header.length>512) return [];
  try {
    const list = JSON.parse(header);
    if (!Array.isArray(list)) return [];
    return list.slice(0,3).filter(s=>s && ['sec','short','fmp'].includes(s.source)
      && ['ok','error','partial'].includes(s.state)).map(({source,state,code})=>({source,state,code,origin:'upstream'}));
  } catch { return []; }
}
