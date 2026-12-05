'use strict';
const {getWorkWeek,rollingStart}=require('./work-calendar.cjs');
const {readWorkplaceForSummary}=require('./calendar-workplace.cjs');
function workIntent(text){
  const s=String(text||'');
  if(/^(?:добавь|добавить|купи|купить|удали|убери|отметь|запиши)(?: |$)/u.test(s))return null;
  if(!/(?:^| )(?:работает|работаю|работать|работа|работы|работе|смена|смену|смены|смене|график|выходной|выходная|выходные)(?: |$)/u.test(s))return null;
  const nearest=/(?:^| )(?:когда|ближайш[а-я]+|следующ[а-я]+)(?: |$)/u.test(s)&&/(?:^| )выходн[а-я]+(?: |$)/u.test(s);
  const day=/(?:^| )послезавтра(?: |$)/u.test(s)?2:/(?:^| )сегодня(?: |$)/u.test(s)?0:1;
  return {nearest,day};
}
function dayLabel(key){
  return new Intl.DateTimeFormat('ru-RU',{timeZone:'UTC',weekday:'long',day:'numeric',month:'long'}).format(new Date(key+'T12:00:00Z'));
}
function dateKey(now,offset){
  return rollingStart(new Date(now),'Europe/Moscow',offset);
}
async function runAliceWork(actor,intent,{now=Date.now(),workWeek=getWorkWeek,workplace=readWorkplaceForSummary}={}){
  const day=Number(intent.day)||0;
  const key=dateKey(now,day),label=day===0?'сегодня':day===2?'послезавтра':'завтра';
  if(actor==='Рустам'){
    if(intent.nearest)return 'В графике Рустама нет отдельного расписания выходных.';
    const place=await workplace(key);
    if(place==='home'||place==='coworking')return 'Рустам '+label+' работает '+(place==='home'?'дома.':'в коворкинге.')+' Время не указано.';
    return 'У Рустама '+label+' рабочее место не указано. Не могу подтвердить, рабочий это день или выходной.';
  }
  if(actor!=='Диана')throw Error('work-actor-invalid');
  const first=await workWeek({now:new Date(now),view:'week',preferCached:true,fetchTimeoutMs:1100});
  if(!first?.configured||!Array.isArray(first.days))return 'График Дианы сейчас недоступен.';
  const prefix=first.stale?'По последнему сохраненному графику. ':'';
  if(intent.nearest){
    const today=dateKey(now,0);
    let days=first.days.filter(d=>d.date>=today&&d.working===false);
    // Expand only if fewer than two days off are found in the initial week.
    if(days.length<2){
      const later=await workWeek({now:new Date(Date.parse(dateKey(now,7)+'T12:00:00+03:00')),view:'week',preferCached:true,fetchTimeoutMs:1100}).catch(()=>null);
      if(later?.configured&&!later.stale&&Array.isArray(later.days))days=days.concat(later.days.filter(d=>d.working===false));
    }
    const nearest=[...new Set(days.map(d=>d.date))].sort().slice(0,2);
    if(!nearest.length)return prefix+'В доступном графике ближайших выходных Дианы не найдено.';
    return prefix+(nearest.length===1?'Ближайший выходной Дианы: ':'Ближайшие выходные Дианы: ')+nearest.map(dayLabel).join(' и ')+'.';
  }
  const row=first.days.find(d=>d.date===key);
  if(!row||typeof row.working!=='boolean')return 'На '+label+' график Дианы недоступен.';
  if(!row.working)return prefix+'У Дианы '+label+' выходной.';
  const events=Array.isArray(row.events)?row.events:[];
  const shifts=events.slice(0,5).map(e=>{
    const title=String(e.title||'').trim().slice(0,100);
    const name=title&&!/^работа$/iu.test(title)?title+'. ':'';
    return name+(e.startTime&&e.endTime?'С '+e.startTime+' до '+e.endTime+(e.endTime<=e.startTime?' следующего дня':'')+'.':'Время смены не указано.');
  });
  return prefix+'Диана '+label+' работает. '+(shifts.join(' ')||'Время смены не указано.');
}
module.exports={workIntent,runAliceWork,dayLabel};
