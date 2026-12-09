'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const H=require('../api/alice-supplements.cjs');
const AI=require('../api/alice-ai-intent.cjs');
const Course=require('../public/supplement-course.js');

function fixture({answer='Мелатонин', items, resolver}={}){
  let state=null, number=0;
  const calls=[],writes=[];
  const now=Date.parse('2026-12-09T08:30:00Z');
  const make=(id,name,extra={})=>({id,name,status:'active',schedule:{timesPerDay:1},...extra});
  items=items||[make('mel','Мелатонин'), make('mag','Магний')];
  const store={
    moscowDateKey:()=>Course.day(new Date(now)),
    readSupplements:async who=>({items:who==='Рустам'?items:[]}),
    markSupplementTaken:async(who,id,o)=>{writes.push({who,id,slot:o.slot});return {date:'2026-12-09',state:{items}};}
  };
  const dialogCache={get:async()=>state,set:async(_k,value)=>{state=structuredClone(value)},delete:async()=>{state=null}};
  const say=async raw=>(await H.handleAliceSupplement({body:{version:'1.0',session:{new:number===0,session_id:'supp-ai-example',message_id:number++,skill_id:'test',application:{application_id:'test'}},request:{type:'SimpleUtterance',original_utterance:raw,command:raw}}},
    {env:{},store,dialogCache,now, aiSupplementName:async(...a)=>{calls.push(a);return resolver?resolver(...a):answer;}})).response.text;
  async function intro(){await say('');await say('Рустам');}
  return {say,intro,calls,writes,items};
}

test('first eligible utterance asks AI for only the fragment; confirmation precedes a write',async()=>{
  const {say,calls,writes}=fixture();
  await say('');
  assert.match(await say('Рустам, отметь мяталон'),/Мелатонин.*да или нет/iu);
  assert.deepEqual(calls.map(x=>x[0]),['мяталон']);
  assert.equal(writes.length,0);
  assert.match(await say('Да'),/Мелатонин отмечен/iu);
  assert.deepEqual(writes,[{who:'Рустам',id:'mel',slot:0}]);
});

test('local definite and local ambiguous names never go to AI',async()=>{
  const {say,intro,calls,writes,items}=fixture();
  await intro();
  assert.match(await say('Отметь Магний'),/отмечен/iu);
  items.push({id:'mag2',name:'Магний',status:'active'});
  assert.match(await say('Отметь Магний'),/несколько/iu);
  assert.equal(calls.length,0); assert.equal(writes.length,1);
});

test('AI result must be exact and uniquely active; rejecting suggestion never writes',async()=>{
  const a=fixture({answer:'Валериана'});
  await a.intro();
  assert.match(await a.say('Отметь мяталон'),/не распознал/iu);
  assert.equal(a.writes.length,0);
  const c=fixture();
  await c.intro();
  assert.match(await c.say('Отметь мяталон'),/Скажи да или нет/iu);
  assert.match(await c.say('Нет'),/не отмечен/iu);
  assert.equal(c.writes.length,0);
});

test('pre-approval pin expires if entry changes; multi-dose still asks which known slot',async()=>{
  const {say,intro,writes,items}=fixture();
  await intro();
  assert.match(await say('Отметь мяталон'),/Скажи да или нет/iu);
  items[0].status='paused';
  assert.match(await say('Да'),/статус изменился/iu);
  items[0].status='active';items[0].schedule.timesPerDay=2;
  assert.match(await say('Отметь мяталон'),/Скажи да или нет/iu);
  assert.match(await say('Да'),/Какой прием/iu);
  assert.equal(writes.length,0);
  assert.match(await say('Второй'),/отмечен/iu);
  assert.deepEqual(writes,[{who:'Рустам',id:'mel',slot:1}]);
});

test('guarded language, sensitive name text and multiple targets never reach name resolver',async()=>{
  const {say,intro,calls,writes}=fixture();
  await intro();
  for(const raw of ['не принимал мяталон','Я выпью мяталон','отметь мяталон завтра','отметь мяталон 50 мг','отметь паспорт и мяталон','отметь мяталон, лолаг','отметь мяталон Диане','отметь ли мяталон?','отметь диагноз депрессия','отметь почта name@example.com','отметь для мамы мяталон']){
    await say(raw);
  }
  assert.equal(calls.length,0);assert.equal(writes.length,0);
});

test('Groq name resolver sends just isolated fragment, not speaker, command, names list, or profile',async()=>{
  const env={GROQ_API_KEY:'fake'};
  let captured;
  const fetchImpl=async(url,init)=>{captured={url,body:JSON.parse(init.body)};return {ok:true,json:async()=>({choices:[{message:{content:'{"name":"Мелатонин"}'}}]})};};
  assert.equal(await AI.resolveSupplementName('мяталон',{env,fetchImpl}),'мелатонин');
  assert.match(captured.url,/api\.groq\.com/u);
  assert.deepEqual(JSON.parse(captured.body.messages.at(-1).content),{fragment:'мяталон'});
  assert.equal(await AI.resolveSupplementName('мяталон 50 мг',{env,fetchImpl}),null);
  const invalid=async()=>({ok:true,json:async()=>({choices:[{message:{content:'{"name":"Мелатонин","extra":"что-то"}'}}]})});
  assert.equal(await AI.resolveSupplementName('мяталон',{env,fetchImpl:invalid}),null);
  assert.equal(await AI.resolveSupplementName('мяталон',{env,fetchImpl:async()=>({ok:false,status:429})}),null);
});
