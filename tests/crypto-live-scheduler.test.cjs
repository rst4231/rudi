const test=require('node:test');
const assert=require('node:assert/strict');
test('legacy minute trigger does not access D1 or call Vercel',async t=>{
 const worker=(await import('../cloudflare/rudi-crypto-market-worker.mjs')).default;
 let queries=0,calls=0;
 t.mock.method(globalThis,'fetch',async()=>{calls++;throw Error('unexpected network');});
 const env={CRON_SECRET:'test',MARKET_DB:{prepare(){queries++;throw Error('unexpected query');}}};
 await worker.scheduled({cron:'* * * * *'},env,{});
 assert.equal(queries,0);assert.equal(calls,0);
});
