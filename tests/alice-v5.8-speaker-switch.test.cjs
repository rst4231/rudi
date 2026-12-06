'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const H=require('../api/alice-supplements.cjs');
const Extra=require('../api/alice-extra-actions.cjs');
async function runSwitch(H,Extra,assert){
 let state=null,n=0,ai=0,writes=0;
 const cache={get:async()=>state,set:async(_k,value)=>{state=JSON.parse(JSON.stringify(value));},delete:async()=>{state=null;}};
 const old=Extra.run;
 Extra.run=async(op,who)=>({message:op+' '+who});
 const say=async raw=>H.handleAliceSupplement({body:{version:'1.0',session:{new:n===0,session_id:'switch-v58',message_id:n++,skill_id:'test',application:{application_id:'test'}},request:{type:'SimpleUtterance',original_utterance:raw,command:raw}}},{env:{},dialogCache:cache,shoppingAction:async(req,o)=>{if(o.confirmed){writes++;return null}if(req.body.request.command==='удали хлеб')return {response:{response:{text:'Подтверди удаление'}},confirmation:{actor:o.actor,op:'delete'}};return null},aiClassify:async()=>{ai++;return null;}});
 try{
  await say('');assert.equal((await say('Рустам')).session_state.rudiSpeaker,'Рустам');
  assert.match((await say('Сколько у меня звезд?')).response.text,/stars Рустам/);
  assert.match((await say('А у Дианы?')).response.text,/stars Диана/);assert.equal(state.speaker,'Рустам');
  await say('удали хлеб');assert.ok(state.confirmation);
  const switched=await say('Руди, переключись на Диану');assert.equal(switched.session_state.rudiSpeaker,'Диана');assert.equal(switched.response.end_session,false);assert.match(switched.response.text,/незавершенную команду отменил/);assert.equal(state.confirmation,null);assert.equal(state.pending,null);assert.equal(state.aiProposal,null);assert.deepEqual(state.queue,[]);assert.deepEqual(state.undoStack,[]);assert.equal(state.lastQuery,null);
  await say('да');assert.equal(writes,0);
  assert.match((await say('Сколько у меня звезд?')).response.text,/stars Диана/);
  assert.equal((await say('Теперь говорит Рустам')).session_state.rudiSpeaker,'Рустам');
  assert.equal((await say('Теперь я Диана')).session_state.rudiSpeaker,'Диана');
  assert.equal((await say('Теперь я Рустам')).session_state.rudiSpeaker,'Рустам');
  assert.equal((await say('Это Диана')).session_state.rudiSpeaker,'Диана');
  assert.equal((await say('Это Рустам')).session_state.rudiSpeaker,'Рустам');
  assert.equal((await say('Теперь говорит Диана')).session_state.rudiSpeaker,'Диана');
  assert.equal((await say('Переключись на Рустама')).session_state.rudiSpeaker,'Рустам');
  assert.equal((await say('Я Диана')).session_state.rudiSpeaker,'Диана');
  assert.equal(H.speakerSwitch('Сколько звезд у Рустама?','Диана'),'');
  assert.equal(H.speakerSwitch('Я Рустам','Диана',true),'');
  assert.equal(H.speakerSwitch('Переключись на Рустама','Диана',true),'Рустам');
  assert.equal(ai,0);
 }finally{Extra.run=old;}
}
test('speaker switches locally and clears old confirmations',()=>runSwitch(H,Extra,assert));
