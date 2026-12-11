const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const app=fs.readFileSync('public/app.js','utf8');
const range=app.slice(app.indexOf('      const luluPlayfulThoughts='),app.indexOf('      function bindLuluThought('));
const create=new Function('getMoscowParts','document','window','setTimeout','clearTimeout','Event','Date',range+'\nreturn {luluThoughtsQuietHours,pickLuluPlayfulThought,luluSeenPlayfulThoughts,pickLuluWalkThought,recordLuluWalkThought};');
function at(time){
 let now=new Date(time); let queued=null,events=0;
 const parts=d=>Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(d).map(x=>[x.type,x.value]));
 const current=class extends Date{constructor(){super(+now);}};
 const api=create(parts,{hidden:false,addEventListener(){}},{dispatchEvent(){events++;}},(fn,delay)=>{queued={fn,delay};return 1},()=>{},class{},current);
 return {api,get delay(){return queued.delay},get events(){return events},advance(time){now=new Date(time);queued.fn();}};
}
test('quiet hours start exactly at 23:00 Moscow and end at 06:00, even without reopening',()=>{
 const clock=at('2026-12-11T19:59:59.600Z');
 assert.equal(clock.api.luluThoughtsQuietHours(),false);
 assert.equal(clock.delay,400);
 clock.advance('2026-12-11T20:00:00Z');
 assert.equal(clock.events,1);
 assert.equal(clock.api.luluThoughtsQuietHours(),true);
 assert.equal(clock.api.luluThoughtsQuietHours(new Date('2026-12-11T21:00:00Z')),true);
 assert.equal(clock.delay,7*3600000);
 clock.advance('2026-12-12T03:00:00Z');
 assert.equal(clock.events,2);
 assert.equal(clock.api.luluThoughtsQuietHours(),false);
 assert.equal(clock.delay,17*3600000);
 assert.match(app,/bindLuluThought\(host,profile,\(\)=>visible\(\)&&!luluThoughtsQuietHours\(\)/);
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
