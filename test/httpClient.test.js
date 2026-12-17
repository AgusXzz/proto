'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const config = require('../src/config');
const { fetchText, HttpError } = require('../src/httpClient');

test('treats retries as attempts after the initial request', async () => {
   const originalFetch = global.fetch;
   const originalDelay = config.retryDelayMs;
   const originalWarn = console.warn;
   let calls = 0;
   config.retryDelayMs = 0;
   console.warn = () => {};
   global.fetch = async () => {
      calls += 1;
      return calls < 3
         ? new Response('temporary failure', { status: 503 })
         : new Response('ok', { status: 200 });
   };

   try {
      assert.equal(await fetchText('https://example.test', { retries: 2 }), 'ok');
      assert.equal(calls, 3);
   } finally {
      global.fetch = originalFetch;
      config.retryDelayMs = originalDelay;
      console.warn = originalWarn;
   }
});

test('does not retry non-transient HTTP errors', async () => {
   const originalFetch = global.fetch;
   const originalWarn = console.warn;
   let calls = 0;
   console.warn = () => {};
   global.fetch = async () => {
      calls += 1;
      return new Response('not found', { status: 404 });
   };

   try {
      await assert.rejects(
         fetchText('https://example.test', { retries: 3 }),
         (error) => error instanceof HttpError && error.status === 404
      );
      assert.equal(calls, 1);
   } finally {
      global.fetch = originalFetch;
      console.warn = originalWarn;
   }
});

test('validates retry configuration', async () => {
   await assert.rejects(
      fetchText('https://example.test', { retries: -1 }),
      /retries must be a non-negative integer/
   );
});
