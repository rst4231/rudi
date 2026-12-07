'use strict';
const test=require('node:test');const assert=require('node:assert/strict');const H=require('../api/alice-supplements.cjs');
async function regressGreeting({H,assert}){
 let state=null,n=0;
 const cache={get:async()=>state,set:async(_k,value)=>{state=JSON.parse(JSON.stringify(value));},delete:async()=>{state=null;}};
 async function say(raw){const req={body:{version:'1.0',session:{new:n===0,session_id:'greeting-v55',message_id:n++,skill_id:'test',application:{application_id:'test'}},request:{type:'SimpleUtterance',original_utterance:raw,command:raw}}};return await H.handleAliceSupplement(req,{env:{},dialogCache:cache,shoppingAction:async()=>null,aiClassify:async()=>null});}
 for(const name of ['Рустам','Диана']){state=null;n=0;
 const hello=await say('');assert.equal(hello.response.text,'Я здесь. Кто говорит и что сделать?');assert.equal(hello.response.tts,hello.response.text);assert.equal(hello.response.end_session,false);assert.equal(state.pending.phase,'speaker_intro');
 assert.equal((await say('Не знаю')).response.text,'Кто со мной говорит?');
 const answer=await say(name);assert.equal(answer.response.text,'Запомнил тебя, '+name+'. Что хочешь сделать или узнать?');assert.equal(state.speaker,name);assert.equal(state.pending,null);assert.equal(answer.response.end_session,false);assert.equal(answer.response.tts,answer.response.text);
 }
}

test('short greeting with one question',async()=>regressGreeting({H,assert}));
