'use strict';
const ACTORS=['Рустам','Диана'];
const opts=now=>({now});
function day(now){const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(now)).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;}
function clock(at){return new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',hour:'2-digit',minute:'2-digit'}).format(new Date(at));}
function ageLabel(at,now){const d=day(at);return (d===day(now)?'сегодня':d===day(now-86400000)?'вчера':d.split('-').reverse().join('.'))+' в '+clock(at);}
function intent(text){
 const s=String(text||'').replace(/^(?:(?:алиса|руди|пожалуйста) )+/u,'').trim();
 if(/^(?:(?:я )?ошиб(?:ся|лась) |(?:нет )?)?(?:верни|вернуть) (?:все )?как было$/u.test(s)||/^(?:я )?ошиб(?:ся|лась) отмени последнее действие$/u.test(s))return {op:'undo',count:1,confirm:true};
 if(/^(?:когда|в какой день)(?: |$)/u.test(s)&&/(?:(?:^| )мы(?: |$)|мы с|у нас|нам|вдвоем|вместе)/u.test(s)&&/(?:провести|проведем|побыть|побудем|сможем встретиться|сможем увидеться)/u.test(s)&&/(?:вместе|вдвоем|целый день|весь день)/u.test(s)&&!/(?:^| )(?:не|нельзя)(?: |$)/u.test(s))return {op:'shared-off'};
 const undoCount=s.match(/^(?:отмени|отменить) (?:последние )?(два|две|три|четыре|пять|[2-5])(?: последних)? (?:действия|действий|записи|записей)$/u);
 if(undoCount)return {op:'undo',count:({два:2,две:2,три:3,четыре:4,пять:5})[undoCount[1]]||Number(undoCount[1])};
 if(/^(?:отмени|отменить|отмена) (?:мое )?(?:последнее|предыдущее) действие$/u.test(s)||/^(?:отмени еще|отмени еще одно действие)$/u.test(s))return {op:'undo',count:1};
 if(/(?:когда|ближайш[а-я]+).*?(?:вместе|оба|обе|общи[йех]|совместн[а-я]+|мы с|у нас).*?(?:отдыха|выходн|свободн)|(?:когда|ближайш[а-я]+).*?(?:выходн|отдыха).*?(?:вместе|оба|обе|у нас|общи|совместн)/u.test(s))return {op:'shared-off'};
 if(/^(?:кто|у кого)(?: |$)/u.test(s)&&/сегодня|за день/u.test(s)&&/больше|лидер|лидирует/u.test(s)&&/заработал|звезд|балл/u.test(s))return {op:'stars-today'};
 if(/^(?:когда|сколько|какой|каким|покажи|назови)(?: |$)/u.test(s)&&/последн|крайн/u.test(s)&&/взвеш|вес/u.test(s))return {op:'weight-last'};
 if(/^(?:давно ли|как давно)(?: |$)/u.test(s)&&/(?:вставал[аи]? на весы|взвешивал[асься]*|взвешивался|взвешивалась)/u.test(s))return {op:'weight-last'};
 if(/^(?:оставь|оставить|напиши|запиши|записать|создай|сохрани)(?: |$)/u.test(s)&&/(?:^| )(?:послание|послания|сообщение)(?: |$)/u.test(s))return {op:'message-add'};

 if(/(?:^| )(?:лулу|lulu)(?: |$)/u.test(s)&&/^(?:когда|во сколько)(?: |$)/u.test(s)&&/гулял|прогулк|выгуля/u.test(s))return {op:'lulu-last'};
 if(/^(?:кто|сколько раз)(?: |$)/u.test(s)&&/(?:^| )(?:лулу|lulu)(?: |$)/u.test(s)&&/гулял|прогулк|выгуля/u.test(s))return {op:'lulu-today'};
 if(/^(?:какое|какой|как|что за|скажи|расскажи)(?: |$)/u.test(s)&&/(?:^| )настроени[ея](?: |$)/u.test(s)&&!/(?:^| )(?:отметь|отметить|записать|запиши|выбрать|поставить)(?: |$)/u.test(s))return {op:'mood-read'};
 if(/^(?:отметь|отметить|запиши|записать|установи)(?: |$)/u.test(s)&&/настроени/u.test(s)){
 const moods=[['joy',/хорош|отличн|радост/u],['sadness',/плох|груст/u],['neutral',/нормальн|нейтральн|спокойн/u],['fatigue',/устал/u],['anger',/злост|злой|злая/u],['anxiety',/тревож/u],['love',/любов/u],['boredom',/скуч/u]];
 return {op:'mood',mood:moods.find(x=>x[1].test(s))?.[0]||''};
 }
 if(/^(?:запиши|записать|отметь|отметить|добавь)(?: |$)/u.test(s)&&/(?:^| )вес(?: |$)/u.test(s))return {op:'weight'};
 if(/^(?:сколько|какой)(?: |$)/u.test(s)&&/(?:^| )(?:звезд[аы]?|баллов)(?: |$)/u.test(s))return {op:'stars'};
 if(/^(?:кто|у кого)(?: |$)/u.test(s)&&/больше/u.test(s)&&/месяц/u.test(s)&&/заработал|звезд|баллов/u.test(s))return {op:'stars-month'};
 if(/^(?:сколько|когда)(?: |$)/u.test(s)&&/голодат|голодани/u.test(s))return {op:'fasting-status'};
 if(/^(?:добавь|добавить|запиши|записать|сохрани)(?: |$)/u.test(s)&&/(?:^| )в общие заметки(?: |$)/u.test(s))return {op:'note-add'};
 if(/^(?:прочитай|прочитать|покажи|назови|что в)(?: |$)/u.test(s)&&/общи[ех] заметк/u.test(s))return {op:'note-read'};
 if(/^(?:какие|что|сколько)(?: |$)/u.test(s)&&/витамин|бад|таблетк/u.test(s)&&/остал|принять|выпить|еще не принял|еще не выпил/u.test(s))return {op:'supplements-left'};
 return null;
}
const numbers={'ноль':0,'один':1,'одна':1,'два':2,'две':2,'три':3,'четыре':4,'пять':5,'шесть':6,'семь':7,'восемь':8,'девять':9,'десять':10,'одиннадцать':11,'двенадцать':12,'тринадцать':13,'четырнадцать':14,'пятнадцать':15,'шестнадцать':16,'семнадцать':17,'восемнадцать':18,'девятнадцать':19,'двадцать':20,'тридцать':30,'сорок':40,'пятьдесят':50,'шестьдесят':60,'семьдесят':70,'восемьдесят':80,'девяносто':90,'сто':100,'двести':200,'триста':300,'четыреста':400};
function weightValue(raw){
 const s=String(raw||'').toLowerCase().replace(/ё/g,'е').replace(/(?:запиши|записать|отметь|отметить|добавь|мой|мне|вес|рустам[ау]?|диан[аеуы]|rustam|diana|килограм[а-я]*|кг|пожалуйста)/gu,' ').trim();
 const m=s.match(/^(\d{2,3})(?:[., ](\d{1,2}))?$/u);let value;
 if(m)value=Number(m[1]+(m[2]?'.'+m[2]:''));
 else {let sum=0,frac=0,decimal=false,digits=0;for(const p of s.split(/\s+/).filter(Boolean)){if(['точка','запятая','целых','целая'].includes(p)){decimal=true;continue;}if(p==='и'||p==='десятых')continue;if(!(p in numbers))return null;if(decimal){if(numbers[p]>9)return null;frac=frac*10+numbers[p];digits++;}else sum+=numbers[p];}value=sum+(digits?frac/10**digits:0);}
 return Number.isFinite(value)&&value>=25&&value<=400?Math.round(value*10)/10:null;
}
function noteText(raw){return String(raw||'').replace(/^\s*(?:(?:алиса|руди|пожалуйста)[,\s]+)*(?:добавь|добавить|запиши|записать|сохрани)\s+в\s+общие\s+заметки[\s,:-]*/iu,'').trim().slice(0,500);}
async function notesCall(actor,body,now){
 const handler=require('./shared-notes.cjs').createHandler({authorize:()=>({actor}),now:()=>new Date(now).toISOString()});
 let status=200,result;const res={setHeader(){},status(n){status=n;return this;},json(v){result=v;return v;}};
 await handler({method:'POST',body},res);
 if(status!==200||!result?.ok)throw Error(result?.error||'notes-unavailable');return result;
}
async function run(op,actor,input={},options={}){
 const now=options.now??Date.now(),o=opts(now),who=actor==='Диана'?'Дианы':'Рустама';
 if(op==='lulu-last'||op==='lulu-today'){
 const state=await require('./lulu-store.cjs').readLuluState(o);
 if(op==='lulu-last'){const w=state.lastWalk;if(!w)return {message:'В журнале нет прогулок Лулу.'};return {message:'Лулу последний раз гуляла '+ageLabel(w.walkedAt,now)+'. Гулял'+(w.actor==='Диана'?'а ':' ')+w.actor+'.'};}
 const rows=(state.walksToday||[]).filter(w=>day(w.walkedAt)===day(now));
 if(!rows.length)return {message:'Сегодня прогулок Лулу еще не отмечено.'};
 return {message:'Сегодня с Лулу гуляли: '+ACTORS.map(a=>[a,rows.filter(w=>w.actor===a).length]).filter(x=>x[1]).map(([a,n])=>a+' — '+n).join(', ')+'. Последняя прогулка в '+clock(rows[rows.length-1].walkedAt)+'.'};
 }
 if(op==='mood-read'){
 const entry=(await require('./daily-mood-store.cjs').readDailyMood(day(now),o)).moods?.[actor];
 const labels={joy:'хорошее настроение, радость',sadness:'грусть',neutral:'спокойное настроение',fatigue:'усталость',anger:'злость',anxiety:'тревога',love:'любовь',boredom:'скука'};
 const latest=Array.isArray(entry?.samples)&&entry.samples.length?entry.samples[entry.samples.length-1]:entry;
 const label=labels[latest?.mood];
 return {message:label?'У '+who+' сегодня отмечено: '+label+(latest?.updatedAt&&Number.isFinite(Date.parse(latest.updatedAt))?'. Последняя отметка в '+clock(latest.updatedAt):'')+'.':'У '+who+' сегодня настроение еще не отмечено.'};
 }
 if(op==='mood'){
 const store=require('./daily-mood-store.cjs'),date=day(now);
 const before=(await store.readDailyMood(date,o)).moods?.[actor]||null;
 const result=await store.setDailyMood(date,actor,input.mood,o),entry=result.moods?.[actor];
 return {message:'Настроение у '+who+' отмечено.',undo:{type:'mood',actor,date,at:entry.updatedAt,before}};
 }
 if(op==='shared-off')return {message:await require('./alice-work.cjs').sharedDaysOff(o)};
 if(op==='weight-last'){
 const data=await require('./personal-center-store.cjs').read(actor,o),last=(data.weights||[]).slice().sort((a,b)=>String(b.at).localeCompare(String(a.at)))[0];
 return {message:last?'Последнее взвешивание '+who+' '+ageLabel(last.at,now)+': '+last.kg+' кг.':'У '+who+' пока нет записей веса.'};
 }
 if(op==='message-add'){
 await require('./partner-message.js').recordVoicePartnerMessage(actor,input.text,{...o,id:input.id});
 return {message:'Оставил послание для '+(actor==='Рустам'?'Дианы':'Рустама')+'.',undo:{type:'unsupported',actor}};
 }
 if(op==='weight'){
 const state=await require('./personal-center-store.cjs').mutate(actor,'weight',{kg:input.kg},o);
 const item=state.weights[state.weights.length-1];return {message:'Вес у '+who+' записан: '+input.kg+' кг.',undo:{type:'weight',actor,id:item.id,at:item.at}};
 }
 if(op==='stars'||op==='stars-month'||op==='stars-today'){
 const score=require('./score-store.cjs'),state=await score.readScoreState(o);
 if(op==='stars')return {message:'У '+who+' '+score.scoreView(state,o).balances[actor]+' звезд.'};
 const totals=Object.fromEntries(ACTORS.map(a=>[a,0]));
 if(op==='stars-today'){
 for(const row of state.history||[])if(row.dateKey===day(now)&&row.kind==='earn'&&!row.reversedAt&&ACTORS.includes(row.actor))totals[row.actor]+=Number(row.units||0);
 const [r,d]=ACTORS.map(a=>score.pointsFromUnits(totals[a]));return {message:'Сегодня Рустам заработал '+r+' звезд, Диана — '+d+'. '+(r===d?'Пока поровну.':r>d?'Лидирует Рустам.':'Лидирует Диана.')};
 }
 for(const [date,values] of Object.entries(state.dailyEarned||{}))if(date.startsWith(day(now).slice(0,7)))for(const a of ACTORS)totals[a]+=Number(values[a]||0);
 const [r,d]=ACTORS.map(a=>score.pointsFromUnits(totals[a]));return {message:'За этот месяц Рустам заработал '+r+' звезд, Диана — '+d+'. '+(r===d?'Пока поровну.':r>d?'Лидирует Рустам.':'Лидирует Диана.')};
 }
 if(op==='fasting-status'){
 const state=await require('./fasting-store.cjs').readFastingState(actor,o);
 if(!state.active)return {message:'У '+who+' нет активного голодания.'};
 const minutes=Math.ceil((Date.parse(state.active.startedAt)+state.active.goalHours*3600000-now)/60000);
 return {message:minutes<=0?'У '+who+' цель голодания уже достигнута.':'У '+who+' осталось '+Math.floor(minutes/60)+' ч '+minutes%60+' мин.'};
 }
 if(op==='supplements-left'){
 const store=require('./supplements-store.cjs'),course=require('../public/supplement-course.js'),date=day(now),state=await store.readSupplements(actor,o);
 const rows=state.items.filter(i=>i.status==='active'&&course.canMark(i,date)&&!(i.skips||[]).some(s=>s.date===date)).map(i=>({name:i.name,left:Math.max(0,Number(i.schedule?.timesPerDay||1)-new Set((i.intakes||[]).filter(x=>x.date===date).map((x,n)=>Number.isInteger(x.slot)?x.slot:'legacy'+n)).size)})).filter(x=>x.left);
 return {message:rows.length?'У '+who+' осталось принять: '+rows.map(x=>x.name+(x.left>1?', '+x.left+' приема':'')).join('; ')+'.':'У '+who+' на сегодня все приемы отмечены или не запланированы.'};
 }
 if(op==='note-add'){
 const id=input.id||require('node:crypto').randomUUID(),text=input.text;
 const title=text.split(/\n/)[0].slice(0,75).trim()||'Голосовая заметка';
 const result=await notesCall(actor,{operation:'save',id,title,text,expectedUpdatedAt:''},now);
 return {message:'Добавил общую заметку.',undo:{type:'note',actor,id,at:result.note.updatedAt}};
 }
 if(op==='note-read'){
 const result=await notesCall(actor||'Рустам',{operation:'list'},now),rows=result.notes||[];
 if(!rows.length)return {message:'Общих заметок пока нет.'};
 const selected=rows.slice(0,5);
 return {message:'Последние общие заметки: '+selected.map(n=>{const title=String(n.title||'Заметка'),preview=String(n.preview||'').slice(0,130);return preview&&preview!==title?(preview.startsWith(title)?preview:title+'. '+preview):title;}).join('; ')+(rows.length>5?'. Всего заметок '+rows.length+'.':'')+'. Полный текст в RUDI.'};
 }
 throw Error('alice-operation-invalid');
}
async function undo(action,now){
 if(!action||!ACTORS.includes(action.actor)||action.type==='unsupported')return 'Последнее действие нельзя безопасно отменить голосом. Проверь приложение.';
 const o=opts(now),a=action.actor;
 if(action.type==='products'){
 const result=await require('./product-list-store.cjs').voiceProductChange('undo',{added:action.added,removed:action.removed},o);
 if(!result.changed||result.conflict)return 'Список покупок уже изменился. Ничего не отменил.';
 }else if(action.type==='weight'){
 const s=require('./personal-center-store.cjs'),data=await s.read(a,o);
 if(!data.weights.some(w=>w.id===action.id&&w.at===action.at))return 'Эта запись веса уже изменена или удалена.';
 await s.mutate(a,'delete-entry',{type:'weight',id:action.id},o);
 }else if(action.type==='note'){
 await notesCall(a,{operation:'delete',id:action.id,expectedUpdatedAt:action.at},now);
 }else if(action.type==='mood'){
 await require('./daily-mood-store.cjs').undoAliceMood(a,action.date,action.at,action.before,o);
 }else if(action.type==='supplement'){
 const s=require('./supplements-store.cjs'),state=await s.readSupplements(a,o),item=state.items.find(i=>i.id===action.id);
 if(day(now)!==action.date||!item?.intakes?.some(i=>i.date===action.date&&i.slot===action.slot&&i.at===action.at))return 'Эта отметка уже изменена или относится к другому дню.';
 await s.unmarkSupplementTaken(a,action.id,{now,slot:action.slot,expectedAt:action.at});
 }else if(action.type==='walk'){
 const s=require('./lulu-store.cjs'),state=await s.readLuluState(o),walk=(state.walksToday||[]).find(w=>w.walkedAt===action.at&&w.actor===a);
 if(!walk)return 'Эта прогулка уже удалена или относится к другому дню.';
 await s.cancelLuluWalk(action.at,o);
 await Promise.allSettled([require('./activity-journal-store.cjs').removeActivityByDedupeKey('lulu-walk:'+action.at,o),require('./score-store.cjs').reverseScoreByDedupeKey('score:lulu:'+action.at,{label:'Отмена прогулки',detail:'Отменена голосовая отметка',clearDedupe:true},o)]);
 }else if(action.type==='task'){
 const store=require('./shared-native-tasks.cjs'),client=require('./rudi-state-client.cjs').createRudiStateClient();
 const done=(await client.getRecord(store.DONE_NS+action.date.slice(0,7),action.id))?.value;
 if(!done||done.reopened||done.actor!==a||done.at!==action.at)return 'Задача уже изменена или открыта.';
 const result=await store.modify('reopen',{taskId:action.id},a,o);
 if(result.wasCompleted)for(const recipient of (action.responsible?[action.responsible]:ACTORS))await require('./score-store.cjs').reverseScoreByDedupeKey('score:task:'+action.id+':'+action.date+':'+recipient,{label:'Отмена выполнения задачи',detail:'Задача возвращена в список',clearDedupe:true},o).catch(()=>{});
 }else return 'Это действие нельзя безопасно отменить голосом. Проверь приложение.';
 return 'Последнее действие отменено.';
}
module.exports={intent,weightValue,noteText,run,undo,day};