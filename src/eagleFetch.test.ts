import test from 'node:test';
import assert from 'node:assert/strict';
import { eagleFetch, setAccessTokenProvider } from './eagleFetch.ts';

test('API client sends the session only to local Eagle routes and fails closed on logout', async () => {
  const calls: { path: string; options?: RequestInit }[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input, options) => {
    calls.push({ path: String(input), options });
    return new Response('ok');
  };
  try {
    await eagleFetch('/api/chart-history');
    assert.equal(calls[0].options, undefined);
    setAccessTokenProvider(async () => 'current');
    for (const path of ['https://outside.invalid/api/news', '//outside.invalid', '/api/../external', '/api/other/nested', '/api/%2f']) {
      await assert.rejects(eagleFetch(path), /Invalid Eagle/);
    }
    await eagleFetch('/api/metric-inputs?universe=1', {
      headers: { Accept: 'application/json' }, credentials: 'include', mode: 'cors',
    });
    assert.equal(calls.length, 2);
    const options = calls[1].options!;
    assert.equal(options.redirect, 'error');
    assert.equal(options.mode, 'same-origin');
    assert.equal(options.credentials, 'same-origin');
    assert.equal(options.cache, 'no-store');
    assert.equal(new Headers(options.headers).get('authorization'), 'Bearer current');
    assert.equal(new Headers(options.headers).get('accept'), 'application/json');
    const pending = eagleFetch('/api/news');
    setAccessTokenProvider(null);
    await assert.rejects(pending, /session changed/);
    await assert.rejects(eagleFetch('/api/news'), /Invalid Eagle/);
    assert.equal(calls.length, 2);
  } finally {
    globalThis.fetch = original;
    setAccessTokenProvider(null);
  }
});
