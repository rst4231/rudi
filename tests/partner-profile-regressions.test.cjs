const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const root=require('node:path').resolve(__dirname,'..');
const {JSDOM}=require('jsdom');
const test=require('node:test');
const profile=fs.readFileSync(root+'/public/partner-profile.js','utf8');
const app=fs.readFileSync(root+'/public/app.js','utf8');
const server=fs.readFileSync(root+'/api/partner-task-counts.cjs','utf8');
const section=(s,a,b)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)));
test('shared tasks survive an unavailable personal calendar',async()=>{
 const task={id:'shared-1',title:'Совместное дело',date:'2026-12-03',startTime:'09:00',personal:false,projectId:'native-shared'};
 const exportsWrap={exports:{}};
 const deps={
 './work-calendar.cjs':{getWorkWeek:async()=>null},
 './shared-native-tasks.cjs':{occurrences:async()=>[task]},
 './diana-personal-tasks.cjs':{personalTasks:async()=>{throw Error('offline')}},
 './ticktick-store.cjs':{},'./calendar-workplace.cjs':{},
 './ticktick-client.cjs':{calendarDateKey:()=>task.date}
 };
 vm.runInThisContext('(function(require,module){'+server+'\n})')(n=>deps[n],exportsWrap);
 const outage=await exportsWrap.exports.partnerTaskCounts('Рустам',{now:'2026-12-03T06:00:00Z'});
 assert.equal(outage.available,false);
 assert.deepEqual((outage.sharedTasks||[]).map(row=>row.title),[task.title]);
});

function calendarFixture(){
 const d=new JSDOM('<main><section class="partner-today"></section></main>',{runScripts:'outside-only'});
 const w=d.window;
 let timer;
 w.setInterval=fn=>{timer=fn;return 1};
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
 w.eval("let active={page:document.querySelector('main')};"+section(profile,' function addTaskCounts(',' function composePage('));
 let calls=0;
 w.Date.now=()=>Date.parse('2026-12-02T20:59:00Z');
 w.addTaskCounts(w.document.querySelector('main'),'Рустам',async()=>{calls++;if(calls>1)return {ok:true,partner:'Рустам',available:true,date:'2026-12-03',total:1,counts:{morning:1,day:0,evening:0},sharedTasks:[],tomorrow:{date:'2026-12-04',available:true,total:0,counts:{morning:0,day:0,evening:0}}};return {ok:true,partner:'Рустам',available:true,date:'2026-12-02',total:3,counts:{morning:3,day:0,evening:0},sharedTasks:[],tomorrow:{date:'2026-12-03',available:true,total:1,counts:{morning:1,day:0,evening:0},sharedTasks:[{title:'Совместное дело',periods:['morning']}]}}});
 return {w,d,calls:()=>calls,tick:()=>timer()};
}
const flush=()=>new Promise(r=>setImmediate(r));

test('partner calendar popup explains why private tasks are not listed',async()=>{
 const {w,d}=calendarFixture();try{await flush();
 const today=w.document.querySelector('[data-task-day="today"] .partner-task-total');
 today.click();
 assert.equal(today.textContent,'3');
 assert.match(w.document.querySelector('dialog h3').textContent,/Совместные дела/);
 assert.match(w.document.querySelector('dialog').textContent,/личные дела/i);
 }finally{d.window.close()}
});
test('open profile reloads Today and Tomorrow after Moscow midnight',async()=>{
 const {w,d,calls,tick}=calendarFixture();try{await flush();
 const today=w.document.querySelector('[data-task-day="today"] .partner-task-total');
 assert.equal(today.textContent,'3');
 w.Date.now=()=>Date.parse('2026-12-02T21:02:00Z');tick();await flush();
 assert.equal(calls(),2);
 assert.equal(today.textContent,'1');
 }finally{d.window.close()}
});
test('partner budget never serves a stale month after a failed refresh',async()=>{
 const saved={month:'2026-11',actor:'Рустам',partner:'Диана',budget:{plannedLimit:1000,actualSpent:950}};
 const result=await vm.runInNewContext(`
 let currentActor='Рустам',homePartnerExpenseLoadedAt=Date.now()-1,HOME_PARTNER_EXPENSE_CACHE_MS=60000,homePartnerExpensePromise=null;
 const financeCurrentMonthKey=()=> '2026-12';
 let homeDashboardState={partnerFinance:saved,partnerLastExpense:null};
 const renderHomePartnerLastExpense=()=>{},financeRequest=async()=>{throw Error('offline')};
 `+section(app,app.includes('function homePartnerFinanceIsFresh(')?'      function homePartnerFinanceIsFresh(':'      async function loadHomePartnerLastExpense(','      function applyHomeBootstrap(')+`
 (typeof loadHomePartnerFinance==="function"?loadHomePartnerFinance():(async()=>{await loadHomePartnerLastExpense();return homeDashboardState.partnerFinance})())
 `,{saved,console:{warn:()=>{}}});
 assert.equal(result,null);
});

test('Stars opens History even when Rewards was last selected',async()=>{
 const d=new JSDOM('<body></body>',{runScripts:'outside-only'});
const w=d.window;w.requestAnimationFrame=()=>0;
const take=(a,b)=>app.slice(app.indexOf(a),app.indexOf(b,app.indexOf(a)));
w.eval(`let scoreReturnTab='',currentAppTab='home',scoreModalActor='',currentScoreState=null;
let closeScoreModal=()=>{},openScoreRulesDialog=()=>{},acceptScoreState=()=>{},renderScoreStickers=()=>{},renderScoreModal=()=>{};
let navigateToAppTab=(tab,opts)=>{currentAppTab=tab;if(opts.item==='shop')document.querySelector('[data-score-tab=shop]').click();};
let scoreRequest=async()=>({score:{}});`+
take('      function ensureScoreModal(){','      function ensureScoreRulesDialog(){')+
take('      async function openScoreModal(','      // The personal page always opens'));
 try{
 const modal=w.ensureScoreModal();
 modal.querySelector('[data-score-tab=shop]').click();
 await w.openScoreModal('Диана',{history:true});
 assert.equal(modal.querySelector('#scoreHistoryPanel').hidden,false);
 assert.equal(modal.querySelector('#scoreShopPanel').hidden,true);
 }finally{d.window.close()}
});
