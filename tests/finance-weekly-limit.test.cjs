const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {saveFinancePlan,readFinanceState,viewState,resetMutationQueueForTests}=require('../api/finance-store.cjs');
const app=fs.readFileSync('public/app.js','utf8');
const source=app.slice(app.indexOf('      function financeWeeklyTotals('),app.indexOf('      function renderFinanceWeeklyLimit('));
const totals=new Function(source+';return financeWeeklyTotals')();
const autoLimit=new Function(source+';return financeAutomaticWeeklyLimit')();
test('automatic limit prorates each calendar month and responds to budget changes',()=>{
 assert.equal(autoLimit('2026-11-30',month=>month==='2026-11'?30000:62000),13000);
 assert.equal(autoLimit('2026-12-07',()=>31000),7000);
 assert.equal(autoLimit('2028-02-28',month=>month==='2028-02'?29000:31000),7000);
 assert.equal(autoLimit('2026-12-07',()=>0),0);
});
test('weekly spend crosses months and resets Monday Moscow time, ignores adjustments and future',()=>{
 const rows=[
  {occurredAt:'2026-11-29T20:59:59Z',rubAmount:999},
  {occurredAt:'2026-11-29T21:00:00Z',rubAmount:100},
  {occurredAt:'2026-12-01T10:00:00Z',rubAmount:250.5},
  {occurredAt:'2026-12-01T11:00:00Z',rubAmount:50,manualAdjustment:true},
  {occurredAt:'2026-12-04T10:00:00Z',rubAmount:500},
  {rubAmount:70}
 ];
 assert.deepEqual(totals(rows,new Date('2026-12-01T12:00:00Z')),{start:'2026-11-30',end:'2026-12-06',spent:350.5});
 assert.deepEqual(totals(rows,new Date('2026-12-06T21:00:00Z')),{start:'2026-12-07',end:'2026-12-13',spent:0});
});
test('weekly limit is actor-specific, retained by ordinary plan edits and removable',async()=>{
 resetMutationQueueForTests();let value=null;
 const financeCache={async get(){return value},async set(_key,next){value=structuredClone(next);return true}};
 await saveFinancePlan('Рустам',{weeklyLimit:7000},{financeCache});
 await saveFinancePlan('Диана',{weeklyLimit:3000},{financeCache});
 await saveFinancePlan('Рустам',{goalTitle:'Цель'},{financeCache});
 let state=await readFinanceState({financeCache});
 assert.equal(viewState(state,'Рустам').plan.weeklyLimit,7000);
 assert.equal(viewState(state,'Диана').plan.weeklyLimit,3000);
 await saveFinancePlan('Рустам',{weeklyLimit:0},{financeCache});
 state=await readFinanceState({financeCache});
 assert.equal(viewState(state,'Рустам').plan.weeklyLimit,0);
 await assert.rejects(saveFinancePlan('Рустам',{weeklyLimit:-1},{financeCache}),/finance-amount-invalid/);
});
test('weekly limit is above wallets and separate from monthly budget',()=>{
 const html=fs.readFileSync('public/index.html','utf8');
 assert.ok(html.indexOf('id="financeBalanceProgressBar"')<html.indexOf('id="financeWeeklyLimit"'));
 assert.ok(html.indexOf('id="financeWeeklyLimit"')<html.indexOf('id="financeWalletList"'));
 assert.match(app,/financeRequest\('save-plan',\{weeklyLimit:value\}\)/);
});
