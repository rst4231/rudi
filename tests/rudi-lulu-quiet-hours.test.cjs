const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const app=fs.readFileSync('public/app.js','utf8');
const range=app.slice(app.indexOf('      const luluPlayfulThoughts='),app.indexOf('      function bindLuluThought('));
const create=new Function('getMoscowParts','document','window','setTimeout','clearTimeout','Event','Date',range+'\nreturn {luluThoughtsQuietHours,pickLuluPlayfulThought,luluSeenPlayfulThoughts,pickLuluWalkThought,recordLuluWalkThought,luluAvatarVideoSource,luluWellnessThoughts,luluThoughtSideLane};');
function at(time){
 let now=new Date(time); let queued=null,events=0;
 const parts=d=>Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(d).map(x=>[x.type,x.value]));
 const current=class extends Date{constructor(){super(+now);}};
 const api=create(parts,{hidden:false,addEventListener(){}},{dispatchEvent(){events++;}},(fn,delay)=>{queued={fn,delay};return 1},()=>{},class{},current);
 return {api,get delay(){return queued.delay},get events(){return events},advance(time){now=new Date(time);queued.fn();}};
}
test('thoughts go quiet at midnight; sleeping ends at 05:00 and thoughts resume at 06:00 Moscow',()=>{
 const clock=at('2026-12-11T20:59:59.600Z');
 assert.equal(clock.api.luluThoughtsQuietHours(),false);
 assert.equal(clock.api.luluAvatarVideoSource(),'/lulu-avatar-535.mp4');
 assert.equal(clock.delay,400);
 clock.advance('2026-12-11T21:00:00Z');
 assert.equal(clock.events,1);
 assert.equal(clock.api.luluThoughtsQuietHours(),true);
 assert.equal(clock.api.luluAvatarVideoSource(),'/lulu-sleep-546.mp4');
 assert.equal(clock.delay,5*3600000);
 clock.advance('2026-12-12T02:00:00Z');
 assert.equal(clock.api.luluAvatarVideoSource(),'/lulu-avatar-535.mp4');
 assert.equal(clock.api.luluThoughtsQuietHours(),true);
 assert.equal(clock.delay,3600000);
 clock.advance('2026-12-12T03:00:00Z');
 assert.equal(clock.events,3);
 assert.equal(clock.api.luluThoughtsQuietHours(),false);
 assert.equal(clock.delay,18*3600000);
 assert.match(app,/bindLuluThought\(host,profile,\(\)=>\(profile\?visible\(\):surfaceVisible\(\)\)&&!luluThoughtsQuietHours\(\)/);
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
 assert.match(app,/pickLuluWalkThought\(walk\?\.actor,last\)/);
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
test('a narrow home card has a safe lane between the name and walk button',()=>{
 const {api}=at('2026-12-11T18:00:00Z');
 const lane=api.luluThoughtSideLane({left:12,right:308},{right:70},131,265,320);
 assert.equal(lane.left,136);
 assert.equal(lane.right,260);
 assert.equal(api.luluThoughtSideLane({left:12,right:308},{right:70},229,265,320),null);
});

test('home thought mounts in Lulu’s reserved row and is visible without browser hit testing',()=>{
 const source=app.slice(app.indexOf('      function bindLuluThought('),app.indexOf('      function bindLuluAvatarVideo('));
 const element=()=>({hidden:false,classList:{add(){}},setAttribute(){},append(child){this.child=child},remove(){}});
 const tile=element();tile.prepend=tile.append;
 const document={createElement:element,querySelectorAll:()=>[]};
 const host={closest:(selector)=>selector==='#homeLuluTile'?tile:null};
 const timers=[];
 const create=new Function('document','luluThoughtsQuietHours','window','clearTimeout','homeDashboardState','todayState','dianaWorkingNow','pickLuluPlayfulThought','currentLuluWellnessThoughts','luluSeenPlayfulThoughts',source+'\nreturn bindLuluThought;');
 const bind=create(document,()=>false,{setTimeout:(fn)=>timers.push(fn)},()=>{}, {lulu:null},()=>({key:'day'}),()=>false,()=> 'Test visible thought',()=>[],new Set());
 const handle=bind(host,false,()=>true);handle.sync();timers.shift()();
 assert.equal(tile.child.className,'lulu-thought-home-slot');
 assert.equal(tile.child.child.hidden,false);
 assert.equal(tile.child.child.textContent,'Test visible thought');
 assert.ok(timers.length>0);
});
