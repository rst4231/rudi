'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {handleAliceSupplement}=require('../api/alice-supplements.cjs');
const Extra=require('../api/alice-extra-actions.cjs');
const VoiceAI=require('../api/alice-ai-intent.cjs');
async function regress({handleAliceSupplement,Extra,VoiceAI,assert}){
 let n=0,state=null,aiCalls=0,mutations=0,items=[],last=[];
 const now=Date.parse('2026-12-05T12:00:00Z'),actor='Рустам';
 const cache={get:async()=>state,set:async(_k,value)=>{state=JSON.parse(JSON.stringify(value));},delete:async()=>{state=null;}};
 const oldRun=Extra.run,oldUndo=Extra.undo;
 Extra.run=async(op,who)=>({message:op==='shared-off'?'Ближайший общий выходной: воскресенье.':op+' '+who});
 Extra.undo=async a=>{if(a.type!=='products')throw Error('unexpected undo');items=items.filter(x=>!a.added.some(y=>y.id===x.id));mutations++;return 'Последнее действие отменено.';};
 const shoppingAction=async req=>{
  const t=req.body.request.command.toLowerCase();
  if(t==='что нужно купить'||t==='что купить')return {response:{response:{text:'В списке: '+items.map(x=>x.text).join(', ')+'.'}},mutation:false};
  if(t==='добавь молоко'){if(items.some(x=>x.text==='молоко'))return {response:{response:{text:'Ничего не добавил.'}},mutation:false,noChange:true};const item={id:'milk-'+n,text:'молоко'};items.push(item);mutations++;return {response:{response:{text:'Добавил: молоко.'}},mutation:true,undo:{type:'products',actor,added:[item],removed:[]}};}
  if(t==='добавь хлеб'){const item={id:'bread-'+n,text:'хлеб'};items.push(item);mutations++;return {response:{response:{text:'Добавил: хлеб.'}},mutation:true,undo:{type:'products',actor,added:[item],removed:[]}};}
  if(t==='очисти список покупок'||t==='удали весь список покупок')return {response:{response:{text:'Очистить список? Скажи да или нет.'}},mutation:false,confirmation:{op:'clear',actor}};
  return null;
 };
 const aiClassify=async raw=>{aiCalls++;if(raw.toLowerCase().includes('молоко'))return {data:{op:'add',arg:'молоко'}};return null;};
 async function say(raw){
   const req={body:{version:'1.0',session:{new:n===0,session_id:'regression-v51',message_id:n++,skill_id:'test',application:{application_id:'test'}},request:{type:'SimpleUtterance',original_utterance:raw,command:raw}}};
   const r=await handleAliceSupplement(req,{env:{},now:now+n,dialogCache:cache,shoppingAction,aiClassify});
   return r?.response?.text||'';
 }
 try{
  assert.match(await say('Что ты умеешь?'),/Я Руди/);
  assert.match(await say('Я Рустам'),/Запомнил/i);
  assert.match(await say('Чем ты можешь помочь?'),/покупки/);
  assert.match(await say('Какие у тебя возможности?'),/общих выходных/);
  assert.match(await say('Какие команды ты понимаешь?'),/голоданием/);
  assert.match(await say('Руди, расскажи, что ты умеешь'),/послания партнеру/);
  assert.equal(aiCalls,0,'help must not call AI');
  assert.equal(mutations,0,'help must not write user data');
  assert.match(await say('Сколько у меня звёзд?'),/stars Рустам/);
  assert.match(await say('Что ты умеешь?'),/семейный помощник/);
  assert.match(await say('А у Дианы?'),/stars Диана/);
  assert.match(await say('Когда Лулу последний раз гуляла?'),/lulu-last/);
  assert.match(await say('Когда мы с Дианой сможем провести целый день вместе?'),/общий выходной/);
  assert.match(await say('Что мне надо купить в магазине?'),/В списке/);
  assert.match(await say('Давно ли я вставал на весы?'),/weight-last Рустам/);
  assert.match(await say('Кто из нас сегодня лидирует по баллам?'),/stars-today/);
  assert.match(await say('Какие таблетки из моего списка я ещё не принял?'),/supplements-left Рустам/);
  assert.equal(aiCalls,0,'precise queries must not call AI');
  assert.match(await say('Молоко закончилось, надо купить'),/Скажи да или нет/);
  assert.equal(mutations,0);
  assert.match(await say('Что ты умеешь?'),/Незавершенную операцию не менял/);
  assert.equal(mutations,0);
  assert.equal(aiCalls,1);
  assert.match(await say('Да'),/Добавил: молоко/);
  assert.equal(items.length,1);
  assert.match(await say('Я ошибся, верни как было'),/Отменить последнее действие.*молоко/);
  assert.equal(items.length,1);
  assert.match(await say('Да'),/Последнее действие отменено/);
  assert.equal(items.length,0);
  assert.match(await say('Хочу завтра погулять с Лулу'),/ничего не записал/i);
  assert.match(await say('Я ещё не выпил магний'),/ничего не отметил/i);
  assert.equal(aiCalls,1,'negative or planned actions must not call AI');
  assert.equal(mutations,2);
  assert.match(await say('Добавь хлеб'),/Добавил: хлеб/);
  assert.match(await say('Удали весь список покупок'),/Скажи да или нет/);
  assert.match(await say('Что ты умеешь?'),/Незавершенную операцию не менял/);
  assert.equal(items.length,1);
  assert.match(await say('Нет'),/Отменил/);
  assert.equal(items.length,1);
  assert.match(await say('Расскажи, как устроена Вселенная'),/Ничего не изменил/);
  assert.equal(items.length,1);
  assert.match(await say('Да'),/нет действия/);
  assert.match(await say('Добавь молоко'),/Добавил/);
  assert.match(await say('Добавь молоко'),/Ничего не добавил/);
  assert.match(await say('Я ошибся, верни как было'),/Последняя попытка ничего не изменила/);
  assert.equal(items.length,2,'no-op undo cannot remove prior item');
  assert.equal(VoiceAI.renderIntent({op:'add',arg:'хлеб; удали молоко'},actor),null);
  assert.equal(VoiceAI.renderIntent({op:'delete',arg:'молоко',target:'partner'},actor),null);
 }finally{Extra.run=oldRun;Extra.undo=oldUndo;}
}

test('RUDI 5.1: voice verification, confirmations, safety and no-op undo',async()=>regress({handleAliceSupplement,Extra,VoiceAI,assert}));
