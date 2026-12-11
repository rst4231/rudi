const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const app=fs.readFileSync('public/app.js','utf8');
const range=app.slice(app.indexOf('      const luluPlayfulThoughts='),app.indexOf('      function bindLuluThought('));
const dateHelper=app.slice(app.indexOf('      function getMoscowParts('),app.indexOf('      function todayState('));
const create=new Function('TZ','document','window','setTimeout','clearTimeout','Event','Date',dateHelper+range+'\nreturn {luluThoughtsQuietHours,pickLuluPlayfulThought,luluSeenPlayfulThoughts,pickLuluWalkThought,recordLuluWalkThought,luluAvatarVideoSource,luluWellnessThoughts,createLuluDailyLedger,luluSharedTaskThoughts};');
function at(time){
 let now=new Date(time); let queued=null,events=0;
 const current=class extends Date{constructor(){super(+now);}};
 const api=create('Europe/Moscow',{hidden:false,addEventListener(){}},{dispatchEvent(){events++;}},(fn,delay)=>{queued={fn,delay};return 1},()=>{},class{},current);
 return {api,get delay(){return queued.delay},get events(){return events},advance(time){now=new Date(time);queued.fn();}};
}
test('Lulu uses sleep mode from 22:00 to 05:00 Moscow',()=>{
 const clock=at('2026-12-11T18:59:59.600Z');
 assert.equal(clock.api.luluThoughtsQuietHours(),false);
 assert.equal(clock.api.luluAvatarVideoSource(),'/lulu-avatar-535.mp4');
 assert.equal(clock.delay,400);
 clock.advance('2026-12-11T19:00:00Z');
 assert.equal(clock.events,1);
 assert.equal(clock.api.luluThoughtsQuietHours(),true);
 assert.equal(clock.api.luluAvatarVideoSource(),'/lulu-sleep-546.mp4');
 assert.equal(clock.delay,7*3600000);
 const atReport=at('2026-12-11T19:42:39Z');
 assert.equal(atReport.api.luluThoughtsQuietHours(),true);
 assert.equal(atReport.api.luluAvatarVideoSource(),'/lulu-sleep-546.mp4');
 assert.equal(atReport.delay,(6*3600+17*60+21)*1000);
 const overnight=at('2026-12-11T22:30:00Z');
 assert.equal(overnight.api.luluThoughtsQuietHours(),true);
 assert.equal(overnight.delay,3.5*3600000);
 clock.advance('2026-12-12T02:00:00Z');
 assert.equal(clock.events,2);
 assert.equal(clock.api.luluAvatarVideoSource(),'/lulu-avatar-535.mp4');
 assert.equal(clock.api.luluThoughtsQuietHours(),false);
 assert.equal(clock.delay,17*3600000);
 assert.match(app,/bindLuluThought\(host,profile,\(\)=>\(profile\?visible\(\):surfaceVisible\(\)\)&&!document\.body\.matches/);
});
test('all fifty-six playful lines rotate before repetition',()=>{
 const {api}=at('2026-12-11T12:00:00Z');
 let last='';
 for(let i=0;i<56;i++){
   const line=api.pickLuluPlayfulThought(last,()=>0);
   assert.ok(line);assert.ok(!api.luluSeenPlayfulThoughts.has(line));
   api.luluSeenPlayfulThoughts.add(line);last=line;
 }
 assert.equal(api.luluSeenPlayfulThoughts.size,56);
 assert.notEqual(api.pickLuluPlayfulThought(last,()=>0),last);
});

test('last-walker jokes match the recorded person and do not repeat within the rotation',()=>{
 const {api}=at('2026-12-11T12:00:00Z');
 assert.equal(api.pickLuluWalkThought(undefined,''),'');
 assert.equal(api.pickLuluWalkThought('toString',''),'');
 for(const [actor,other] of [['Рустам','Диан'],['Диана','Рустам']]){
   const seen=new Set();let last='';
   for(let i=0;i<5;i++){
     const line=api.pickLuluWalkThought(actor,last,()=>0);
     assert.match(line,new RegExp(actor.slice(0,4)));
     assert.ok(!line.includes(other)&&!seen.has(line));
     seen.add(line);api.recordLuluWalkThought(actor,line);last=line;
   }
   assert.equal(seen.size,5);
   assert.notEqual(api.pickLuluWalkThought(actor,last,()=>0),last);
 }
 assert.match(app,/pickLuluWalkThought\(walk\?\.actor,last,Math\.random,allow\)/);
});

test('only active known supplements, running fasting timers, and evening habit counts produce thoughts',()=>{
 const {api}=at('2026-12-11T18:00:00Z');
 const st={today:'2026-12-11',evening:true,supplements:{
   'Рустам':[{status:'active',name:'магний'},{status:'active',name:'Золофт'},{status:'paused',name:'Цинк'}],
   'Диана':[{status:'active',name:'Омега-3'}]},
   fasting:{'Рустам':{startedAt:'2026-12-11T17:00:00Z',endedAt:'2026-12-11T17:32:00Z'},
   'Диана':{startedAt:'2026-12-11T17:00:00Z'}},
   habits:{'Рустам':{date:'2026-12-11',done:1,total:2,name:'секретное название'},
   'Диана':{date:'2026-12-10',done:0,total:2}}};
 const result=api.luluWellnessThoughts(st,Date.parse('2026-12-11T18:00:00Z'));
 assert.equal(result.length,4);
 assert.ok(result.some(r=>r.key==='supp:Рустам:магний'));
 assert.ok(result.some(r=>r.key==='supp:Диана:омега‑3'));
 assert.ok(result.some(r=>r.key.startsWith('fast:Диана:')));
 assert.ok(result.some(r=>r.key==='habit:Рустам:2026-12-11'));
 assert.ok(!JSON.stringify(result).includes('секретное название'));
 assert.ok(!api.luluWellnessThoughts({...st,evening:false},Date.parse('2026-12-11T18:00:00Z')).some(x=>x.key.startsWith('habit:')));
});

test('daily phrase memory is shared across reopen and resets on the next Moscow date',()=>{
 const {api}=at('2026-12-11T18:00:00Z');
 const saved=new Map(),storage={getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v)};
 const first=api.createLuluDailyLedger(()=>storage).load('2026-12-11');
 assert.equal(first.has('Хочу гулять!'),false);
 first.record('Хочу гулять!');
 const second=api.createLuluDailyLedger(()=>storage).load('2026-12-11');
 assert.equal(second.has('Хочу гулять!'),true);
 assert.ok(![...saved.values()].join('').includes('гулять'));
 const nextDay=api.createLuluDailyLedger(()=>storage).load('2026-12-12');
 assert.equal(nextDay.has('Хочу гулять!'),false);
 const filtered=api.pickLuluPlayfulThought('',()=>0,line=>line==='Можно на диван?');
 assert.equal(filtered,'Можно на диван?');
 assert.equal(api.pickLuluPlayfulThought('',()=>0,()=>false),undefined);
 assert.equal(api.pickLuluWalkThought('Диана','',()=>0,()=>false),'');
});
test('home thought mounts as an overlay without a row, hit testing, or clock overlap suppression',()=>{
 const source=app.slice(app.indexOf('      function bindLuluThought('),app.indexOf('      function bindLuluAvatarVideo('));
 assert.match(source,/document\.body\)\.append\(bubble\)/);
 assert.ok(!source.includes('elementFromPoint'));
 assert.ok(!source.includes('protectedRects'));
 assert.ok(source.includes('ledger.record(phrase)'));
});

test('only unfinished household tasks from the shared day produce calendar jokes',()=>{
 const {api}=at('2026-12-11T18:00:00Z');
 const today='2026-12-11';
 const out=api.luluSharedTaskThoughts([
    {title:'Вынести мусор',date:today},
    {title:'Продукты: закрытый комментарий',date:today,personal:true},
    {title:'Постирать полотенца',date:today,privateLocal:true},
    {title:'Помыть машину',date:today,completed:true},
    {title:'Купить продукты',date:'2026-12-12'},
    {title:'Личное здоровье',date:today},
    {title:'Пылесос + личная заметка',date:today},
    {title:'Уборка квартиры',date:today}
 ],today);
 assert.equal(out.length,2);
 assert.ok(out.some(x=>x.key==='shared-task:trash:'+today));
 assert.ok(out.some(x=>x.key==='shared-task:tidy:'+today));
 assert.ok(!JSON.stringify(out).includes('личная заметка'));
 assert.match(app,/currentLuluSharedTaskThoughts\(today\)/);
});

function checkLuluCadence(app){
 const src=app.slice(app.indexOf("      let luluHomeThoughtCadence=")>=0?app.indexOf("      let luluHomeThoughtCadence="):app.indexOf("      function bindLuluThought("),app.indexOf("      function bindLuluAvatarVideo("));
 function harness(profile=false,random=0){
  let now=1000000,timer=null,eligible=true,index=0,bubble,avatarBottom=150,sleep=false;
  const seen=new Set(), host={closest(){return root},getBoundingClientRect(){return {width:50,height:50,left:80,top:avatarBottom-50,bottom:avatarBottom}}};
  const root={append(x){bubble=x}};
  const doc={createElement(){return {setAttribute(){},offsetWidth:30,offsetHeight:20,style:{setProperty(){}},remove(){}}},body:root,documentElement:{clientWidth:375}};
  const win={innerHeight:800,addEventListener(){},removeEventListener(){},setTimeout(fn,delay){timer={fn,delay};return 1}};
  const bind=new Function('document','window','clearTimeout','Date','Math','homeDashboardState','todayState','luluDailyLedger','currentLuluWellnessThoughts','currentLuluSharedTaskThoughts','pickLuluPlayfulThought','luluSeenPlayfulThoughts','currentActor','luluThoughtsQuietHours',src+'\nreturn bindLuluThought;')(doc,win,()=>{timer=null},{now:()=>now,parse:Date.parse},{random:()=>random,max:Math.max,min:Math.min,floor:Math.floor},{},()=>({key:'2026-12-11'}),{load:()=>({has:line=>seen.has(line),record:line=>seen.add(line)})},()=>[],()=>[],()=>'line '+(++index),seen,'Рустам',()=>sleep);
  let b=bind(host,profile,()=>eligible);b.sync();
  return {get delay(){return timer?.delay},get top(){return bubble.style.top},get variant(){return bubble.className},moveAvatar(bottom){avatarBottom=bottom;b.sync()},setSleep(value){sleep=value;b.sync()},get line(){return bubble.hidden?'':bubble.textContent},seen,advance(ms){now+=ms},tick(){const t=timer;now+=t.delay;timer=null;t.fn()},setVisible(value){eligible=value;b.sync()},remount(){b.destroy();b=bind(host,profile,()=>eligible);b.sync()}};
 }
 const assert=(actual,expected)=>{if(actual!==expected)throw new Error('wanted '+expected+', got '+actual)};
 let home=harness();home.tick();assert(home.line,'line 1');assert(home.delay,60000);
 home.advance(5000);home.setVisible(false);assert(home.line,'');home.advance(5000);home.setVisible(true);assert(home.line,'line 1');assert(home.delay,50000);assert(home.seen.size,1);
 home.remount();assert(home.line,'line 1');assert(home.delay,50000);
 home.tick();assert(home.line,'line 2');assert(home.seen.size,2);
 home.setVisible(false);home.advance(91000);home.setVisible(true);assert(home.line,'');home.tick();assert(home.line,'line 3');
 let placement=harness();placement.tick();assert(placement.top,'158px');assert(placement.variant,'lulu-thought lulu-thought--below');placement.moveAvatar(789);assert(placement.line,'');placement.moveAvatar(300);assert(placement.top,'308px');assert(placement.line,'line 1');
 for(const isProfile of [false,true]){
   const night=harness(isProfile);night.tick();assert(night.line,'line 1');
   night.setSleep(true);assert(night.line,'');assert(night.delay,1500);
   night.tick();assert(night.line,'💤');assert(night.delay,6000);assert(night.seen.size,1);
   night.tick();assert(night.line,'');assert(night.delay,90000);
   night.tick();assert(night.line,'🌙');assert(night.seen.size,1);
   night.setSleep(false);assert(night.line,'');night.tick();assert(night.line,'line 2');
 }
 let end=harness(false,1);end.tick();assert(end.delay,90000);
 let profile=harness(true);profile.tick();assert(profile.top,'72px');assert(profile.variant,'lulu-thought');assert(profile.delay,4900);profile.tick();assert(profile.line,'');assert(profile.delay,23000);
}
test('home Lulu rotates every 60–90 seconds, retains the phrase on return, leaves profile timing unchanged, and shows only occasional sleep emojis',()=>checkLuluCadence(app));

test('the home avatar switches at night even without an explicit home tab or with autoplay unavailable',()=>{
 const begin=app.indexOf('      function bindLuluAvatarVideo(');
 const src=app.slice(begin,app.indexOf('      function renderLuluProfile(',begin));
 function mount(reduced=false,profile=false){
   let sleep=true,plays=0,url='/lulu-avatar-hq.webp?v=4.393';
   const callbacks={};
   const photo={getAttribute(){return url},setAttribute(name,value){assert.equal(name,'src');url=value}};
   const frame={classList:{add(){},remove(){}}};
   const video={parentElement:frame,paused:true,pause(){},addEventListener(){},play(){plays++;return Promise.reject({name:'NotAllowedError'})}};
   const host={isConnected:true,querySelector(q){return q==='video'?video:photo}};
   const document={hidden:false,body:{dataset:{},classList:{contains(name){return name==='auth-ok'||(profile&&name==='lulu-profile-open')}},matches(){return false}},addEventListener(){}};
   const window={matchMedia(){return {matches:reduced}},addEventListener(name,fn){callbacks[name]=fn}};
   const bind=new Function('document','window','luluAvatarBindings','bindLuluThought','MutationObserver','IntersectionObserver','luluAvatarVideoSource',src+'\nreturn bindLuluAvatarVideo;')(document,window,new WeakMap(),()=>({sync(){}}),class{observe(){}},undefined,()=>sleep?'/lulu-sleep-546.mp4':'/lulu-avatar-535.mp4');
   bind(host,profile);
   assert.equal(url,'/lulu-sleep-poster-558.webp');
   assert.equal(plays,reduced?0:1);
   if(!reduced)assert.equal(video.src,'/lulu-sleep-546.mp4');
   sleep=false;callbacks['rudi:lulu-thought-hours']();assert.equal(url,'/lulu-avatar-hq.webp?v=4.393');
 }
 mount();mount(true);mount(true,true);
});
