'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const H=require('../api/alice-supplements.cjs');
const Extra=require('../api/alice-extra-actions.cjs');

test('speaker intro can execute the rest of the same utterance without greeting',async()=>{
  let state=null,n=0,calls=[],ai=0;
  const cache={get:async()=>state,set:async(_k,value)=>{state=JSON.parse(JSON.stringify(value));},delete:async()=>{state=null;}};
  const old=Extra.run;
  Extra.run=async(op,who)=>({message:op+' '+who});
  const say=async(raw,id=n++)=>H.handleAliceSupplement({body:{version:'1.0',session:{new:id===0,session_id:'intro-command',message_id:id,skill_id:'test',application:{application_id:'test'}},request:{type:'SimpleUtterance',original_utterance:raw,command:raw}}},{env:{},dialogCache:cache,shoppingAction:async(req,o)=>{
    const command=req.body.request.command;
    calls.push({actor:o.actor,command});
    if(/^добавь /u.test(command))return {response:{response:{text:'Добавил '+command.slice(7)}},mutation:true};
    return null;
  },aiClassify:async()=>{ai++;return null;}});
  try{
    await say('');
    const added=await say('Рустам, добавь хлеб');
    assert.equal(added.response.text,'Добавил хлеб');
    assert.equal(added.session_state.rudiSpeaker,'Рустам');
    assert.equal(state.pending,null);
    assert.deepEqual(calls,[{actor:'Рустам',command:'добавь хлеб'}]);
    assert.deepEqual(await say('Рустам, добавь хлеб',1),added);
    assert.equal(calls.length,1);
    assert.match((await say('Сколько у меня звезд?')).response.text,/stars Рустам/);
    state=null;n=0;
    await say('');
    const stars=await say('Это Диана. Сколько у меня звезд?');
    assert.equal(stars.response.text,'stars Диана');
    assert.equal(stars.session_state.rudiSpeaker,'Диана');
    assert.equal(state.pending,null);
    state=null;n=0;
    await say('');
    assert.equal((await say('Рустам')).response.text,'Запомнил тебя, Рустам. Что хочешь сделать или узнать?');
    state=null;n=0;
    await say('');
    assert.equal((await say('Рустам или Диана')).response.text,'Кто со мной говорит?');
    assert.equal(state.speaker,'');
    assert.equal(ai,0);
  }finally{Extra.run=old;}
});
