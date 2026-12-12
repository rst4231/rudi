const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'../public/app.js'),'utf8');
const RudiDailyCompliments=require('../public/daily-compliments.js');
const day=86400000;
const start=Date.UTC(2026,11,11);
function fixture(){
  const segment=source.match(/function renderDailyCompliment[\s\S]*?(?=\n      function secureRandom)/)?.[0];
  assert.ok(segment,'The daily compliment calendar is missing');
  const element={textContent:'',hidden:true};
  const context={RudiDailyCompliments,state:{},document:{getElementById:id=>id==='compliment'?element:null},todayState(){return context.state},DAY:day,currentComplimentDateKey:''};
  vm.createContext(context);
  const api=vm.runInContext(segment+'; ({dailyComplimentForDate:RudiDailyCompliments.dailyComplimentForDate,renderDailyCompliment})',context);
  return {api,element,context};
}
test('364 complete, unique days; no recycling before or after',()=>{
  const {api}=fixture();
  const values=Array.from({length:364},(_,i)=>api.dailyComplimentForDate(start+i*day));
  assert.equal(new Set(values.map(v=>v.normalize('NFKC').toLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,''))).size,364);
  for (const value of values) assert.match(value,/^[А-ЯЁ].+[.!?]$/u);
  assert.equal(api.dailyComplimentForDate(start-day),'');
  assert.equal(api.dailyComplimentForDate(start+364*day),'');
});
test('repaints the same phrase on the same Moscow date and switches across midnight',()=>{
  const {api,element,context}=fixture();
  context.state={utc:start,key:'2026-12-11'}; api.renderDailyCompliment();
  assert.equal(element.hidden,false); const first=element.textContent;
  api.renderDailyCompliment(); assert.equal(element.textContent,first);
  context.state={utc:start+day,key:'2026-12-12'}; api.renderDailyCompliment();
  assert.notEqual(element.textContent,first);
  context.state={utc:start+364*day,key:'2027-12-10'}; api.renderDailyCompliment();
  assert.equal(element.hidden,true);
});
test('compliment is mounted in the real Home greeting',()=>{
  assert.match(source,/compliment.id='compliment'/);
  assert.match(source,/intro.append\(greeting,dateHeading,compliment\)/);
});
