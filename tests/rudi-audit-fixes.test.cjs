const test=require('node:test');
const assert=require('node:assert/strict');
const {partnerFinanceSummary}=require('../api/partner-finances.cjs');
const {getDailyCronState}=require('../api/daily-cron-state.cjs');
const {runNativeSection}=require('../api/section-runners.cjs');
const {createBufferedCronResponse}=require('../api/daily-cron.js');
const financePath=require.resolve('../api/finance-store.cjs');
function isolatedFinance(){delete require.cache[financePath];return require(financePath);}
function memoryCache(){const rows=new Map();return {
 async get(key){return structuredClone(rows.get(key)??null);},
 async set(key,value){await new Promise(r=>setTimeout(r,5));rows.set(key,structuredClone(value));return true;},
 async setIfAbsent(key,value){if(rows.has(key))return false;rows.set(key,structuredClone(value));return true;},
 async delete(key){rows.delete(key);return true;}
};}
test('independent finance instances preserve simultaneous partner changes',async()=>{
 const a=isolatedFinance(),b=isolatedFinance(),cache=memoryCache();
 const options={financeCache:cache};
 await Promise.all([a.savePersonalIncome('Рустам','2026-12',1000,options),b.savePersonalIncome('Диана','2026-12',2000,options)]);
 const state=await a.readFinanceState(options);
 // Legacy manual income is persisted independently of wallet-derived income.
 assert.equal(state.personal['Рустам']['2026-12'].income,1000);
 assert.equal(state.personal['Диана']['2026-12'].income,2000);
 assert.equal(state.version,2);
});
test('repeated offline wallet income is credited exactly once and historical archived income remains editable',async()=>{
 const a=isolatedFinance(),b=isolatedFinance(),cache=memoryCache(),options={financeCache:cache,id:'wallet-test'};
 await a.saveWallet('Рустам',{name:'Test',balance:0},options);
 const payload={walletId:'wallet-test',amount:100,rubAmount:100,currency:'RUB',exchangeRate:1,month:'2026-12',occurredAt:'2026-12-03T00:00:00Z'};
 const replay={financeCache:cache,id:'offline-income-test'};
 await Promise.all([a.saveWalletIncome('Рустам',payload,replay),b.saveWalletIncome('Рустам',payload,replay)]);
 let state=await a.readFinanceState(options);
 assert.equal(a.viewState(state,'Рустам').wallets[0].balance,100);
 assert.equal(a.viewState(state,'Рустам').walletIncomes.length,1);
 await a.deleteWallet('Рустам','wallet-test',options);
 state=await a.saveWalletIncome('Рустам',{...payload,id:'offline-income-test',amount:150,rubAmount:150},options);
 assert.equal(a.viewState(state,'Рустам').wallets.length,0);
 assert.equal(a.viewState(state,'Рустам').walletIncomes[0].amount,150);
});
test('zero limit is not exhausted; exact and exceeded limits are exhausted',()=>{
 const state={categories:{'Диана':[{id:'x',monthlyLimit:0}]},personalExpenses:[{actor:'Диана',month:'2026-12',amount:100,rubAmount:100}]};
 const summary=()=>partnerFinanceSummary(state,'Рустам','2026-12').budget;
 assert.equal(summary().spentPercent,null);assert.equal(summary().exhausted,null);
 state.categories['Диана'][0].monthlyLimit=100;assert.equal(summary().exhausted,true);assert.equal(summary().spentPercent,100);
 state.categories['Диана'][0].monthlyLimit=200;assert.equal(summary().exhausted,false);assert.equal(summary().spentPercent,50);
});
test('stale cron state is reported as an inferred interruption without a fabricated finish time',async()=>{
 const cache={get:async()=>({status:'started',authorized:true,startedAt:'2026-12-03T00:00:00Z'})};
 const value=await getDailyCronState({cache,now:'2026-12-03T00:06:00Z'});
 assert.equal(value.status,'failed');assert.equal(value.inferred,true);assert.equal(value.finishedAt,null);
 assert.equal((await getDailyCronState({cache,now:'2026-12-03T00:02:00Z'})).status,'started');
});
test('daily response stays buffered until the caller explicitly flushes it',()=>{
 const output=[];
 const res={status(code){output.push(code);return this;},setHeader(name,value){output.push([name,value]);},json(body){output.push(body);return this;}};
 const deferred=createBufferedCronResponse(res);
 deferred.response.setHeader('X-Test','yes');deferred.response.status(200).json({ok:true});
 assert.deepEqual(output,[]);deferred.flush(null,false);
 assert.deepEqual(output,[['X-Test','yes'],200,{ok:true}]);
});
test('cinema alert failure does not hide the original source failure',async()=>{
 const original=new Error('original-source-error');
 const opts={date:'2026-12-03',getRecord:async()=>null,runner:async()=>{throw original;},markPending:async()=>{},markFailed:async()=>{},incrementMetric:async()=>{},maxAttempts:1,alert:async()=>{throw Error('Alert chat id unavailable');}};
 await assert.rejects(runNativeSection('cinema',opts),err=>err===original);
});
