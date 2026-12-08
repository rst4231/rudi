'use strict';
const test=require('node:test');const assert=require('node:assert/strict');const H=require('../api/alice-supplements.cjs');const Course=require('../public/supplement-course.js');
async function regressSupplement({H,Course,assert}){
 let n=0,state=null,marks=[],items=[],seen=new Set(),now=Date.parse('2026-12-06T04:00:00Z');
 const aliasRecords=new Map();let aliasReads=0,aliasWrites=0;
 const aliasCache={get:async k=>{aliasReads++;return aliasRecords.get(k)},set:async(k,v)=>{aliasWrites++;aliasRecords.set(k,JSON.parse(JSON.stringify(v)))}};
 const cache={get:async()=>state,set:async(_k,value)=>{state=JSON.parse(JSON.stringify(value));},delete:async()=>{state=null;}};
 const make=(id,name,status='active',count=1)=>({id,name,status,course:{startDate:'2026-11-18',durationDays:0},schedule:{timesPerDay:count}});
 const reset=()=>{items=[make('z','Золофт'),make('m','Магний')];seen=new Set();marks=[];state=null;n=0;aliasRecords.clear();aliasReads=aliasWrites=0;};
 const store={moscowDateKey:()=>Course.day(new Date(now)),readSupplements:async actor=>({items:actor==='Рустам'?items:[]}),markSupplementTaken:async(actor,id,o)=>{const k=id+':'+o.slot;const duplicate=seen.has(k);if(!duplicate){marks.push({actor,id,slot:o.slot});seen.add(k);}return {duplicate,date:Course.day(new Date(now)),state:{items}};}};
 async function say(raw){const req={body:{version:'1.0',session:{new:n===0,session_id:'supp-v53',message_id:n++,skill_id:'test',application:{application_id:'test'}},request:{type:'SimpleUtterance',original_utterance:raw,command:raw}}};const r=await H.handleAliceSupplement(req,{env:{},store,course:Course,now,dialogCache:cache,supplementAliasCache:aliasCache,shoppingAction:async()=>null,aiClassify:async()=>null});return r?.response?.text||'';}
 reset();await say('Я Рустам');assert.match(await say('Отметь Золофт'),/Золофт отмечен у Рустама/);assert.equal(marks.length,1);assert.equal(marks[0].id,'z');assert.match(await say('Отметь Золофт'),/уже отмечен/);assert.equal(marks.length,1);assert.equal(aliasReads,0);assert.equal(aliasWrites,0);
 for(const q of ['серталин','сертралин','заловт','аллофт','залог','золог']){reset();await say('Я Рустам');assert.match(await say('Отметь '+q),/Ты имеешь в виду Золофт/);assert.equal(marks.length,0);assert.match(await say('Да'),/Золофт отмечен/);assert.equal(marks.length,1);}
 reset();await say('Я Рустам');assert.match(await say('Отметь серталин'),/Ты имеешь в виду/);assert.match(await say('Нет'),/не отмечен/);assert.equal(marks.length,0);
 reset();await say('Я Рустам');await say('Отметь серталин');items[0].status='paused';assert.match(await say('Да'),/статус изменился/);assert.equal(marks.length,0);
 reset();await say('Я Рустам');items.push(make('s','Сертралин'));assert.match(await say('Отметь серталин'),/несколько/);assert.equal(marks.length,0);
 for(const q of ['Б12','B12','В12','б 12','бэ двенадцать','би двенадцать','витамин б двенадцать','витамин В 12']){reset();items.push(make('b','B12'),make('b2','B2'));await say('Я Рустам');assert.match(await say('Отметь '+q),/B12 отмечен/);assert.equal(marks.length,1);assert.equal(marks[0].id,'b');}
 reset();items.push(make('d','Витамин d3'),make('combo','Витамин д3+к2'),make('iron','Железо + Витамин C'));await say('Я Рустам');assert.match(await say('Отметь витамин дэ три'),/Витамин d3 отмечен/);assert.equal(marks[0].id,'d');assert.match(await say('Отметь д три плюс ка два'),/Витамин д3\+к2 отмечен/);assert.equal(marks[1].id,'combo');assert.match(await say('Отметь железо плюс витамин цэ'),/Железо \+ Витамин C отмечен/);assert.equal(marks[2].id,'iron');assert.equal(marks.length,3);
 reset();items.push(make('b','B12','paused'),make('b2','B2'));await say('Я Рустам');assert.match(await say('Отметь бэ двенадцать'),/не активен|курс недоступен/);assert.equal(marks.length,0);
 reset();await say('Я Рустам');assert.match(await say('Отметь неизвестное'),/Активные у Рустама: Золофт, Магний/);assert.equal(marks.length,0);assert.match(await say('Золофт'),/Золофт отмечен/);assert.equal(marks.length,1);
 reset();await say('Я Рустам');items[0].schedule.timesPerDay=2;assert.match(await say('Отметь серталин'),/Ты имеешь в виду/);assert.match(await say('Да'),/Какой прием/);assert.equal(marks.length,0);assert.match(await say('Второй'),/Золофт отмечен/);assert.equal(marks[0].slot,1);
 reset();await say('Я Рустам');assert.match(await say('Я еще не выпил Золофт'),/ничего не отметил/i);assert.equal(marks.length,0);
 reset();await say('');assert.match(await say('Рустам, отметь залог'),/Ты имеешь в виду Золофт/);assert.equal(marks.length,0);assert.match(await say('Да'),/Золофт отмечен/);assert.equal(marks.length,1);assert.equal(aliasWrites,1);
 state=null;n=0;seen.clear();marks=[];now+=86400000;await say('Я Рустам');assert.match(await say('Я выпил залог'),/Золофт отмечен/);assert.equal(marks.length,1);
 reset();await say('Я Рустам');assert.match(await say('Я еще не выпил залог'),/ничего не отметил/i);assert.equal(marks.length,0);assert.match(await say('Отметь залог'),/Ты имеешь в виду Золофт/);assert.match(await say('Нет'),/не отмечен/);assert.equal(marks.length,0);
 reset();await say('Я Рустам');assert.match(await say('Отметь заловт'),/Ты имеешь в виду Золофт/);assert.equal(aliasWrites,0);
 assert.match(await say('Да'),/Золофт отмечен/);assert.equal(aliasWrites,1);
 state=null;n=0;seen.clear();marks=[];now+=86400000;await say('Я Рустам');
 assert.match(await say('Отметь заловт'),/Золофт отмечен/);assert.equal(marks.length,1);assert.equal(aliasWrites,1);
 assert.match(await say('Отметь серталин'),/Ты имеешь в виду Золофт/);assert.match(await say('Нет'),/не отмечен/);assert.equal(aliasWrites,1);
 items.push(make('s','Сертралин'));assert.match(await say('Отметь заловт'),/несколько/);assert.equal(marks.length,1);
 items.pop();items[0].status='paused';assert.match(await say('Отметь заловт'),/Ничего не отметил/);assert.equal(marks.length,1);
 reset();await say('Я Рустам');await say('Отметь заловт');await say('Да');assert.equal(aliasWrites,1);
 items[0]=make('new-z','Золофт');assert.match(await say('Отметь заловт'),/Ты имеешь в виду Золофт/);assert.equal(marks.length,1);
 reset();await say('Я Рустам');await say('Отметь заловт');await say('Нет');assert.equal(aliasWrites,0);
 assert.match(await say('Отметь заловт'),/Ты имеешь в виду Золофт/);assert.equal(marks.length,0);
 reset();await say('Я Рустам');items[0].schedule.timesPerDay=2;await say('Отметь заловт');await say('Да');assert.equal(aliasWrites,0);await say('Второй');assert.equal(aliasWrites,1);
 state=null;n=0;seen.clear();marks=[];await say('Я Рустам');assert.match(await say('Отметь заловт'),/Какой прием/);assert.equal(marks.length,0);assert.match(await say('Первый'),/Золофт отмечен/);assert.equal(marks[0].slot,0);
}

test('safe supplement name confirmation',async()=>regressSupplement({H,Course,assert}));

test('vitamin variants and conservative pronunciation suggestions',()=>{
 const exact=[['B12','Витамин бэ двенадцать'],['B12','В 12'],['Витамин d3','витамин дэ три'],['Омега 3','омега три'],['Л- теанин','эль теанин'],['Железо + Витамин C','железо с витамином си'],['Витамин д3+к2','д три к два'],['Магний','магния'],['Креатин','креатина'],['Атаракс','атаракса'],['Бринтеликс','бринтеликса'],['Ламотриджин','ламотриджина'],['Колофорт','колофорта'],['Триптофан','триптофана'],['Нобен','нобена'],['Тирозин','тирозина'],['Рыбий жир','рыбий жир'],['Золофт','золофта']];
 for(const [name,q] of exact){assert.equal(H.matchItems([{id:'x',name}],q).length,1,name+' / '+q);}
 const uncertain=[['Золофт','залог'],['Атаракс','аторакс'],['Бринтеликс','бринтелликс'],['Ламотриджин','ламотригин'],['Колофорт','калофорт'],['Триптофан','трептофан'],['Креатин','криатин'],['Л Теанин','эль тианин'],['Магний','магнии'],['Нобен','набен'],['Тирозин','терозин'],['Рыбий жир','рыбный жир']];
 for(const [name,q] of uncertain){assert.equal(H.supplementSuggestions([{id:'x',name}],q).length,1,name+' / '+q);}
 assert.equal(H.supplementSuggestions([{id:'x',name:'B2'}],'Б12').length,0);
 assert.equal(H.matchItems([{id:'x',name:'D2'}],'дэ три').length,0);
 assert.deepEqual(H.splitTargets('отметь магний и бэ двенадцать'),['магний','бэ двенадцать']);
});
