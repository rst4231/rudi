'use strict';
const test=require('node:test');const assert=require('node:assert/strict');const H=require('../api/alice-supplements.cjs');const Course=require('../public/supplement-course.js');
async function regressSupplement({H,Course,assert}){
 let n=0,state=null,marks=[],items=[],seen=new Set(),now=Date.parse('2026-12-06T04:00:00Z');
 const cache={get:async()=>state,set:async(_k,value)=>{state=JSON.parse(JSON.stringify(value));},delete:async()=>{state=null;}};
 const make=(id,name,status='active',count=1)=>({id,name,status,course:{startDate:'2026-11-18',durationDays:0},schedule:{timesPerDay:count}});
 const reset=()=>{items=[make('z','Золофт'),make('m','Магний')];seen=new Set();marks=[];state=null;n=0;};
 const store={moscowDateKey:()=>Course.day(new Date(now)),readSupplements:async actor=>({items:actor==='Рустам'?items:[]}),markSupplementTaken:async(actor,id,o)=>{const k=id+':'+o.slot;const duplicate=seen.has(k);if(!duplicate){marks.push({actor,id,slot:o.slot});seen.add(k);}return {duplicate,date:Course.day(new Date(now)),state:{items}};}};
 async function say(raw){const req={body:{version:'1.0',session:{new:n===0,session_id:'supp-v53',message_id:n++,skill_id:'test',application:{application_id:'test'}},request:{type:'SimpleUtterance',original_utterance:raw,command:raw}}};const r=await H.handleAliceSupplement(req,{env:{},store,course:Course,now,dialogCache:cache,shoppingAction:async()=>null,aiClassify:async()=>null});return r?.response?.text||'';}
 reset();await say('Я Рустам');assert.match(await say('Отметь Золофт'),/Золофт отмечен у Рустама/);assert.equal(marks.length,1);assert.equal(marks[0].id,'z');assert.match(await say('Отметь Золофт'),/уже отмечен/);assert.equal(marks.length,1);
 for(const q of ['серталин','сертралин','заловт','аллофт']){reset();await say('Я Рустам');assert.match(await say('Отметь '+q),/Ты имеешь в виду Золофт/);assert.equal(marks.length,0);assert.match(await say('Да'),/Золофт отмечен/);assert.equal(marks.length,1);}
 reset();await say('Я Рустам');assert.match(await say('Отметь серталин'),/Ты имеешь в виду/);assert.match(await say('Нет'),/не отмечен/);assert.equal(marks.length,0);
 reset();await say('Я Рустам');await say('Отметь серталин');items[0].status='paused';assert.match(await say('Да'),/статус изменился/);assert.equal(marks.length,0);
 reset();await say('Я Рустам');items.push(make('s','Сертралин'));assert.match(await say('Отметь серталин'),/несколько/);assert.equal(marks.length,0);
 reset();await say('Я Рустам');assert.match(await say('Отметь неизвестное'),/Активные у Рустама: Золофт, Магний/);assert.equal(marks.length,0);assert.match(await say('Золофт'),/Золофт отмечен/);assert.equal(marks.length,1);
 reset();await say('Я Рустам');items[0].schedule.timesPerDay=2;assert.match(await say('Отметь серталин'),/Ты имеешь в виду/);assert.match(await say('Да'),/Какой прием/);assert.equal(marks.length,0);assert.match(await say('Второй'),/Золофт отмечен/);assert.equal(marks[0].slot,1);
 reset();await say('Я Рустам');assert.match(await say('Я еще не выпил Золофт'),/ничего не отметил/i);assert.equal(marks.length,0);
}

test('safe supplement name confirmation',async()=>regressSupplement({H,Course,assert}));
