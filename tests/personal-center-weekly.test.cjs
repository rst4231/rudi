const test=require('node:test'),assert=require('node:assert/strict');
const {weekPeriod,isSunday,weeklyFacts}=require('../api/personal-center-weekly.cjs');
const cron=require('../api/personal-center-cron-handler.cjs');
test('Sunday report covers Monday through Sunday including month boundaries',()=>{
 assert.deepEqual(weekPeriod('2026-11-01'),{cadence:'weekly',start:'2026-10-26',end:'2026-11-01'});
 assert.equal(isSunday('2026-10-25'),true);assert.equal(isSunday('2026-10-24'),false);
});
test('weekday cron and manual generation never call AI or storage',async()=>{
 for(const now of ['2026-10-24T04:00:00Z','2026-10-25T21:30:00Z']){
  let calls=0;const options={now:Date.parse(now),client:{getRecord:()=>{calls++;throw Error('unexpected read')}},generate:()=>{calls++;throw Error('unexpected AI')}};
  const scheduled=await cron.run(options);assert.equal(scheduled.skipped,'outside-weekly-window');
  const date=require('../api/personal-center-store.cjs').moscowDate(options.now);
  const manual=await cron.generateForActor('Рустам',date,{...options,manual:true});assert.equal(manual.status,'scheduled');assert.equal(calls,0);
 }
});
test('weekly facts exclude other actors and dates outside this week',()=>{
 const facts=weeklyFacts({date:'2026-10-25',actor:'Рустам',finances:{personalExpenses:[{actor:'Рустам',occurredAt:'2026-10-19',rubAmount:100},{actor:'Рустам',occurredAt:'2026-10-25',rubAmount:200},{actor:'Рустам',occurredAt:'2026-10-18',rubAmount:500},{actor:'Диана',occurredAt:'2026-10-25',rubAmount:1000}]},supplements:{items:[{name:'Магний',intakes:[{date:'2026-10-25'},{date:'2026-10-18'}]}]}});
 assert.equal(facts.expenses.rub,300);assert.equal(facts.expenses.entries,2);assert.equal(facts.supplements[0].intakes,1);
});

test('missed weekly summary is recoverable on weekdays but only for the latest Sunday',async()=>{
 const weekly=require('../api/personal-center-weekly.cjs');
 assert.equal(weekly.latestSunday('2026-12-04'),'2026-11-29');assert.equal(weekly.latestSunday('2026-12-06'),'2026-12-06');
 const now=Date.parse('2026-12-04T03:00:00Z'),rows=new Map();let calls=0;
 const c={getRecord:async(ns,k)=>rows.has(k)?{value:rows.get(k)}:null,setIfAbsent:async(ns,k,v)=>{if(rows.has(k))return false;rows.set(k,v);return true},set:async(ns,k,v)=>{rows.set(k,v);return true},remove:async(ns,k)=>rows.delete(k)};
 const state=require('../api/personal-center-store.cjs');
 await state.saveReport('Рустам','2026-11-15','weekly',{model:'test',narrative:{overview:'Старый'}},{client:c,now});
 await state.saveReport('Рустам','2026-11-29','weekly',{model:'deterministic',narrative:{overview:'Fallback'}},{client:c,now});
 const generate=async()=>{calls++;return {model:'test',narrative:{overview:'Новый'}}};
 const recovered=await cron.generateForActor('Рустам','2026-11-29',{client:c,now,generate,manual:true,recoverMissed:true});assert.equal(recovered.status,'upgraded');assert.equal((await state.latest('Рустам',{client:c})).date,'2026-11-29');
 const repeat=await cron.generateForActor('Рустам','2026-11-29',{client:c,now,generate,manual:true,recoverMissed:true});assert.equal(repeat.status,'exists');assert.equal(calls,1);
 const tooOld=await cron.generateForActor('Рустам','2026-11-22',{client:c,now,generate,manual:true,recoverMissed:true});assert.equal(tooOld.status,'scheduled');assert.equal(calls,1);
 const scheduled=await cron.run({client:c,now,generate,recoverMissed:true});assert.equal(scheduled.date,'2026-11-29');assert.equal(scheduled.ok,true);assert.equal(calls,2);
});
