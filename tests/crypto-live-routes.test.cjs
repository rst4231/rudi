const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
test('retired crypto routes share a 410 handler, without a dedicated function or cron',async()=>{
 const v=JSON.parse(fs.readFileSync('vercel.json','utf8'));
 for(const path of ['crypto-live-cron','crypto-live-runner','crypto-signals-cron','crypto-algorithms-cron','crypto-monitor-cron']){
  assert.equal(v.rewrites.find(row=>row.source==='/api/'+path)?.destination,'/api/index?route=retired-crypto');
 }
 assert.ok(!v.functions['api/crypto-live-runner.js']);
 assert.ok(!v.crons.some(row=>/crypto-(live|signals|algorithms|monitor)/.test(row.path)));
 assert.ok(!fs.existsSync('api/crypto-live-runner.js'));
 assert.ok(!fs.existsSync('.github/workflows/crypto-signals.yml'));
 assert.match(fs.readFileSync('api/index.js','utf8'),/retired-crypto/);
 const worker=fs.readFileSync('cloudflare/rudi-crypto-market-worker.mjs','utf8');
 assert.ok(!worker.includes('/api/crypto-live-runner'));
 const handler=require('../api/crypto-live-cron.cjs');
 const response={setHeader(){},status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
 await handler({},response);
 assert.equal(response.code,410);assert.equal(response.body.error,'feature-retired');
});
