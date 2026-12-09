'use strict';
const fs=require('node:fs');
const vm=require('node:vm');
const test=require('node:test');
const assert=require('node:assert/strict');

function statusHarness(){
 const source=fs.readFileSync('public/personal-center.js','utf8');
 const start=source.indexOf('async function checkStatus(');
 const end=source.indexOf('function cacheKey()',start);
 const ms=source.match(/const HALO_CHECK_INTERVAL_MS=.*?;/)?.[0];
 const code=ms+'\n'+source.slice(start,end);
 let now=100000;
 const requests=[], halo=[];
 const context={open:false,who:'',lastStatus:0,statusFlight:null,lastStatusActor:'',
  HALO_CHECK_MIN_GAP_MS:5000,Date:{now:()=>now},document:{hidden:false,body:{dataset:{rudiActor:'Рустам'},classList:{contains:()=>false}}},
  navigator:{onLine:true},data:null,report:null,cycleInfo:null,overviewAt:0,markHalo:v=>halo.push(v),
  call:()=>new Promise((resolve,reject)=>requests.push({resolve,reject}))};
 vm.createContext(context);
 vm.runInContext(code,context);
 return {context,requests,halo,advance:n=>{now+=n}};
}

test('automatic events and a timer share one pending status read and avoid a fresh duplicate',async()=>{
 const h=statusHarness();
 const checks=[h.context.checkStatus(),h.context.checkStatus(true),h.context.checkStatus(true)];
 assert.equal(h.requests.length,1);
 h.requests[0].resolve({actor:'Рустам',unread:true});await Promise.all(checks);
 await h.context.checkStatus(true);
 assert.equal(h.requests.length,1);
 h.advance(5001);
 const resumed=h.context.checkStatus(true);
 assert.equal(h.requests.length,2);
 h.requests[1].resolve({actor:'Рустам',unread:false});await resumed;
 assert.deepEqual(h.halo,[true,false]);
});

test('hidden/offline pages do not poll; an actor switch cannot apply an old status',async()=>{
 const h=statusHarness();
 h.context.document.hidden=true;const hidden=h.context.checkStatus(true);
 assert.equal(h.requests.length,0);await hidden;
 h.context.document.hidden=false;h.context.navigator.onLine=false;const offline=h.context.checkStatus(true);
 assert.equal(h.requests.length,0);await offline;
 h.context.navigator.onLine=true;
 const previous=h.context.checkStatus();
 h.context.document.body.dataset.rudiActor='Диана';
 const next=h.context.checkStatus(true);
 assert.equal(h.requests.length,2);
 h.requests[1].resolve({actor:'Диана',unread:false});await next;
 h.requests[0].resolve({actor:'Рустам',unread:true});await previous;
 assert.deepEqual(h.halo,[false]);
});

test('returning to foreground skips a just-refreshed settings read but updates normally later',()=>{
 const source=fs.readFileSync('public/app.js','utf8');
 const start=source.indexOf('let lastForegroundUiSyncAt=');
 const end=source.indexOf('let hiddenAt=',start);
 let now=100000;
 const requests=[];
 const context={appAccessReady:true,currentActor:'Рустам',appVisibleForRefresh:()=>true,uiPreferencesLastSyncAt:now-10000,uiPreferencesLastSyncActor:'Рустам',Date:{now:()=>now},syncUiPreferencesFromServer:x=>requests.push(x)};
 vm.createContext(context);vm.runInContext(source.slice(start,end),context);
 context.syncUiPreferencesAfterForeground();
 assert.equal(requests.length,0);
 now+=51000;
 context.syncUiPreferencesAfterForeground();context.syncUiPreferencesAfterForeground();
 assert.equal(requests.length,1);assert.equal(requests[0].force,true);
});
