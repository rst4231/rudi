'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require('jsdom');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
for(const actor of ['Рустам','Диана'])test('partner calendar replaces task table and restores Home nodes: '+actor,async()=>{
 const dom=new JSDOM('<body data-app-tab="home"><section id="tile"><div class="profile-energy-strip">Энергия</div><div class="profile-person-head"><div class="identity"><span class="partner-header-avatar">Фото</span><div class="person"><span id="partnerHeaderName">Партнёр</span></div></div></div><div class="profile-person-details"><div class="profile-supplement-intakes">БАДы партнёра</div><div class="home-cycle-summary"><div class="home-cycle-insight">Цикл</div></div></div></section></body>',{url:'https://rudi.test/',runScripts:'outside-only'});
 const {window:w}=dom;w.scrollTo=()=>{};w.fetch=async()=>({ok:true,json:async()=>({ok:true})});
 w.eval(fs.readFileSync('public/partner-profile.js','utf8'));
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const nextMonth=new Date(Date.UTC(+today.slice(0,4),+today.slice(5,7),1)).toISOString().slice(0,7);
 let calls=0;
 w.RudiPartnerProfile.bind(w.document.querySelector('#tile'),actor,{balance:()=>0,loadWishes:async()=>[],loadPlans:async()=>{calls++;return {calendar:[{month:today.slice(0,7),sharedAvailable:true,privateAvailable:true,sharedTasks:[{date:today,startTime:'12:00',title:'Общее дело'}],privateTasks:[{date:today,startTime:'09:00',title:'Нельзя показывать'}]},{month:nextMonth,sharedAvailable:true,privateAvailable:true,sharedTasks:[],privateTasks:[]}]}},loadFinances:async()=>({partner:actor,budget:{plannedLimit:100,actualSpent:65}})});
 try{
  w.document.querySelector('.partner-header-avatar').click();await tick();await tick();
  const page=w.document.querySelector('.partner-profile-page'),card=page.querySelector('.partner-plans');
  assert.ok(card);assert.equal(page.querySelector('.partner-task-counts,.partner-energy-card,.partner-finances'),null);
  assert.match(card.querySelector('[data-period="morning"]').textContent,/Личное дело09:00/);
  assert.match(card.querySelector('[data-period="day"]').textContent,/Общее дело12:00/);
  assert.doesNotMatch(card.textContent,/Нельзя показывать|Ближайший выходной/);
  assert.equal(card.nextElementSibling.className,'partner-today');
  assert.equal(page.querySelector('.partner-today h2').textContent,'Здоровье');
  assert.ok(page.querySelector('.partner-today>.home-cycle-summary'));
  assert.equal(page.querySelector('.partner-finance-inline .partner-finance-percent').textContent,'65%');
  card.querySelector('.partner-calendar-next').click();assert.equal(calls,1);
  w.document.querySelector('.partner-profile-back').click();assert.equal(w.document.querySelector('.partner-profile-page'),null);
  assert.ok(w.document.querySelector('#tile .profile-energy-strip'));
  assert.ok(w.document.querySelector('#tile .profile-person-details>.home-cycle-summary>.home-cycle-insight'));
  w.document.querySelector('.partner-header-avatar').click();
  assert.match(w.document.querySelector('.partner-calendar-period[data-period="morning"]').textContent,/Личное дело09:00/);
  await tick();assert.equal(calls,1);
 }finally{w.close()}
});
test('business table palette switches with theme and retains readable text contrast',()=>{
 const dom=new JSDOM('<html data-theme="light"><head><style>'+fs.readFileSync('public/partner-profile.css','utf8')+'</style></head><body><div class="partner-profile-page"><section class="partner-task-counts"></section></div></body></html>');
 const luminance=hex=>{
  const values=hex.replace('#','').match(/../g).map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
  return values[0]*.2126+values[1]*.7152+values[2]*.0722;
 };
 const contrast=(a,b)=>{const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
 try{
  const palettes=[];
  for(const theme of ['light','dark']){
   dom.window.document.documentElement.dataset.theme=theme;
   const style=dom.window.getComputedStyle(dom.window.document.querySelector('.partner-task-counts'));
   const palette=Object.fromEntries(['ink','muted','head','total'].map(k=>[k,style.getPropertyValue('--pt-'+k).trim()]));
   assert.ok(contrast(palette.muted,palette.head)>=4.5,theme+' header contrast');
   assert.ok(contrast(palette.ink,palette.total)>=4.5,theme+' total contrast');palettes.push(palette);
  }
  assert.notDeepEqual(palettes[0],palettes[1]);
 }finally{dom.window.close()}
});

test('Diana task rows show actual work hours and day off from the shared plans payload',async()=>{
 const dom=new JSDOM('<body><main><section class="partner-today"></section></main></body>',{runScripts:'outside-only'}),w=dom.window;
 try{const source=fs.readFileSync('public/partner-profile.js','utf8');w.eval(source.slice(source.indexOf(' function addTaskCounts('),source.indexOf(' function composePage(')));
 const day=date=>({date,available:true,total:0,counts:{morning:0,day:0,evening:0}});
 w.addTaskCounts(w.document.querySelector('main'),'Диана',async()=>({ok:true,partner:'Диана',...day('2026-11-06'),tomorrow:day('2026-11-07')}),async()=>({work:{configured:true,days:[{date:'2026-11-06',working:true,events:[{startTime:'10:00',endTime:'21:00'}]},{date:'2026-11-07',working:false,events:[]}]}}));
 await tick();await tick();assert.deepEqual([...w.document.querySelectorAll('.partner-task-workplace')].map(el=>el.textContent),['10:00–21:00','Выходной']);assert.ok([...w.document.querySelectorAll('.partner-task-workplace')].every(el=>!el.hidden));
 }finally{w.close()}
});

test('open profile removes expired Apple and shift contributions without another request',async()=>{
 const dom=new JSDOM('<body><main><section class="partner-today"></section></main></body>',{runScripts:'outside-only'}),w=dom.window;let time=1000,refresh,requests=0;
 try{w.Date.now=()=>time;w.setInterval=fn=>{refresh=fn;return 1};const source=fs.readFileSync('public/partner-profile.js','utf8');w.eval("let active={page:document.querySelector('main')};"+source.slice(source.indexOf(' function addTaskCounts('),source.indexOf(' function composePage(')));
 w.addTaskCounts(w.document.querySelector('main'),'Диана',async()=>{requests++;return {ok:true,partner:'Диана',available:true,total:1,counts:{morning:0,day:1,evening:1},expirations:[{endAt:2000,total:1,counts:{morning:0,day:1,evening:1}}],tomorrow:{available:true,total:0,counts:{morning:0,day:0,evening:0}}}});
 await tick();assert.equal(w.document.querySelector('.partner-task-total').textContent,'1');time=2000;refresh();assert.equal(w.document.querySelector('.partner-task-total').textContent,'0');assert.equal(w.document.querySelector('[data-period="day"]').textContent,'0');assert.equal(w.document.querySelector('[data-period="evening"]').textContent,'0');assert.equal(requests,1);
 }finally{w.close()}
});
