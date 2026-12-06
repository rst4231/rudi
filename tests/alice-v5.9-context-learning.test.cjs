'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const H=require('../api/alice-supplements.cjs'),Extra=require('../api/alice-extra-actions.cjs'),AI=require('../api/alice-ai-intent.cjs');

test('local context and profile-scoped learning survive new voice sessions',async()=>{
 let state=null,n=0,session='context1',calls=0,writes=0;
 const stored=new Map(),old=Extra.run;
 const cache={get:async()=>state,set:async(_k,value)=>{state=JSON.parse(JSON.stringify(value));},delete:async()=>{state=null;}};
 const alias={get:async k=>stored.get(k),set:async(k,v)=>stored.set(k,v)};
 Extra.run=async(op,who)=>({message:op+' '+who});
 const say=async raw=>H.handleAliceSupplement({body:{version:'1.0',session:{new:n===0,session_id:session,message_id:n++,skill_id:'test',application:{application_id:'test'}},request:{type:'SimpleUtterance',original_utterance:raw,command:raw}}},{env:{},dialogCache:cache,aiAliasCache:alias,shoppingAction:async(req,o)=>{if(req.body.request.command==='добавь молоко'){writes++;return {response:{response:{text:'Добавил: молоко.'}},mutation:true,undo:{type:'products',actor:o.actor}}}return null;},aiClassify:async()=>{calls++;return {data:{op:'add',arg:'молоко'}}}});
 try{
  await say('');await say('Рустам');
  assert.match((await say('С кем ты сейчас разговариваешь?')).response.text,/Рустамом/);
  assert.match((await say('Сколько у меня звезд?')).response.text,/stars Рустам/);
  assert.match((await say('А она?')).response.text,/stars Диана/);
  assert.match((await say('А я?')).response.text,/stars Рустам/);
  assert.match((await say('Повтори')).response.text,/stars Рустам/);
  await say('Сколько осталось голодать?');
  assert.match((await say('А сколько осталось?')).response.text,/fasting-status Рустам/);
  assert.equal(calls,0);
  await say('Молоко закончилось, надо купить');
  assert.equal(stored.size,0);assert.equal(writes,0);
  await say('Да');assert.equal(stored.size,1);assert.equal(writes,1);
  state=null;n=0;session='context2';await say('');await say('Рустам');
  assert.match((await say('Молоко закончилось, надо купить')).response.text,/да или нет/);
  assert.equal(calls,1);assert.equal(writes,1);
  await say('Нет');assert.equal(writes,1);
  await say('Теперь я Диана');assert.match((await say('С кем ты сейчас разговариваешь?')).response.text,/Дианой/);
  await say('Молоко закончилось, надо купить');assert.equal(calls,2);await say('Нет');assert.equal(writes,1);
 }finally{Extra.run=old;}
});

test('AI providers fail over on limit, invalid JSON and unknown intent',async()=>{
 for(const [first,env,expected] of [
  ['limit',{GROQ_API_KEY:'fake',RUDI_ALICE_CF_ACCOUNT_ID:'a'.repeat(32),RUDI_ALICE_CF_API_TOKEN:'fake'},'cloudflare'],
  ['invalid',{GROQ_API_KEY:'fake',RUDI_ALICE_CF_ACCOUNT_ID:'a'.repeat(32),RUDI_ALICE_CF_API_TOKEN:'fake'},'cloudflare'],
  ['unknown',{GROQ_API_KEY:'fake',RUDI_ALICE_CF_ACCOUNT_ID:'a'.repeat(32),RUDI_ALICE_CF_API_TOKEN:'fake'},'cloudflare']
 ]){
  const calls=[];
  const result=await AI.classify('Нужно докупить молоко',{speaker:'Рустам',env,timeoutSignal:()=>undefined,fetchImpl:async url=>{
   calls.push(url);
   if(calls.length===1){
    if(first==='limit')return {ok:false,status:429};
    return {ok:true,json:async()=>({choices:[{message:{content:first==='invalid'?'bad json':'{"op":"unknown"}'}}]})};
   }
   return {ok:true,json:async()=>({choices:[{message:{content:'{"op":"add","arg":"молоко"}'}}]})};
  }});
  assert.equal(result.provider,expected);assert.equal(result.intent.command,'добавь молоко');assert.equal(calls.length,2);
 }
});

test('Gemini is never called by the voice classifier, even if a key exists',async()=>{
 const calls=[];
 const result=await AI.classify('Нужно докупить молоко',{speaker:'Рустам',env:{GROQ_API_KEY:'fake',GEMINI_API_KEY:'fake'},timeoutSignal:()=>undefined,fetchImpl:async url=>{calls.push(url);return {ok:false,status:429};}});
 assert.equal(result,null);assert.equal(calls.length,1);assert.match(calls[0],/api\.groq\.com/);
});
