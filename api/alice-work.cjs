'use strict';
const {getWorkWeek,rollingStart}=require('./work-calendar.cjs');
const {readWorkplaceForSummary}=require('./calendar-workplace.cjs');
function dateOffset(text,now=Date.now()){
  const s=String(text||'').toLowerCase().replace(/ё/g,'е').trim();
  if(/(?:^| )послезавтра(?: |$)/u.test(s))return 2;
  if(/(?:^| )завтра(?: |$)/u.test(s))return 1;
  if(/(?:^| )сегодня(?: |$)/u.test(s))return 0;
  if(/(?:^| )вчера(?: |$)/u.test(s))return -1;
  const m=s.match(/(?:^| )через (?:(\d{1,3}|один|одну|два|две|три|четыре|пять|шесть|семь|восемь|девять|десять|одиннадцать|двенадцать) )?(день|дня|дней|неделю|недели|недель)(?: |$)/u);
  if(m){
    const words=['','один','два','три','четыре','пять','шесть','семь','восемь','девять','десять','одиннадцать','двенадцать'];
    const n=!m[1]?1:m[1]==='одну'?1:m[1]==='две'?2:/^\d+$/.test(m[1])?Number(m[1]):words.indexOf(m[1]);
    const d=n*(m[2].startsWith('недел')?7:1);
    return d>=0&&d<=366?d:null;
  }
  if(/(?:^| )на следующей неделе(?: |$)/u.test(s))return 7;
  const w=s.match(/(?:^| )(?:в|во|на) (следующ[а-я]+ )?(понедельник|вторник|среду|четверг|пятницу|субботу|воскресенье)(?: |$)/u);
  if(w){
    const weekday=['воскресенье','понедельник','вторник','среду','четверг','пятницу','субботу'].indexOf(w[2]);
    const today=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(new Intl.DateTimeFormat('en-US',{timeZone:'Europe/Moscow',weekday:'short'}).format(new Date(now)));
    const delta=(weekday-today+7)%7;
    return w[1]?delta+7:delta||7;
  }
  return null;
}
function workIntent(text,now=Date.now()){
  const s=String(text||'').replace(/^(?:пожалуйста |алиса |руди )+/u,'');
  if(/^(?:добавь|добавить|купи|купить|удали|убери|отметь|запиши)(?: |$)/u.test(s))return null;
  if(!/(?:^| )(?:работает|работаю|работать|работа|работы|работе|работаешь|работал|рабочее место|смена|смену|смены|смене|график|отдыхает|отдыхаю|отдыхать|отдых|выходной|выходная|выходные|выходных)(?: |$)/u.test(s))return null;
  const d=dateOffset(s,now);
  const nearest=d===null&&/(?:^| )(?:когда|ближайш[а-я]+|следующ[а-я]+)(?: |$)/u.test(s)&&/(?:^| )(?:выходн[а-я]+|отдыхает|отдыхаю|отдыхать|отдых)(?: |$)/u.test(s);
  const mode=/(?:^| )(?:где|рабочее место|место работы)(?: |$)/u.test(s)?'location':'status';
  return {nearest,day:d??1,mode};
}
function workFollowup(text,now=Date.now(),previous=null){
  const input=String(text||'').replace(/^(?:а |и |ну |пожалуйста )+/u,'');
  const location=/(?:^| )где(?: |$)/u.test(input);
  const s=input.replace(/(?:^| )(?:у|рустам[ауе]?|rustam|диан[аеуы]|diana|он|она|я|меня|мне|пожалуйста|где)(?= |$)/gu,' ').trim().replace(/\s+/g,' ');
  if(location&&!s&&previous)return {nearest:false,day:previous.day,mode:'location'};
  if(!/^(?:сегодня|завтра|послезавтра|вчера|через (?:(?:\d{1,3}|один|одну|два|две|три|четыре|пять|шесть|семь|восемь|девять|десять|одиннадцать|двенадцать) )?(?:день|дня|дней|неделю|недели|недель)|на следующей неделе|(?:в|во|на) (?:следующ[а-я]+ )?(?:понедельник|вторник|среду|четверг|пятницу|субботу|воскресенье))$/u.test(s))return null;
  const day=dateOffset(s,now);
  return day===null?null:{nearest:false,day,mode:location?'location':previous?.mode||'status'};
}
function dayLabel(key){
  return new Intl.DateTimeFormat('ru-RU',{timeZone:'UTC',weekday:'long',day:'numeric',month:'long'}).format(new Date(key+'T12:00:00Z'));
}
function dateKey(now,offset){
  return rollingStart(new Date(now),'Europe/Moscow',offset);
}
async function rustamWork(intent,{now,day,key,label,workplace,dateKey,dayLabel}){
  const isWeekend=k=>[0,6].includes(new Date(k+'T12:00:00Z').getUTCDay());
  if(intent.nearest){
    const days=[];
    for(let offset=0;offset<14&&days.length<2;offset++){
      const candidate=dateKey(now,offset);
      if(isWeekend(candidate))days.push(dayLabel(candidate));
    }
    return 'Ближайшие выходные Рустама: '+days.join(' и ')+'.';
  }
  if(intent.mode==='location'){
    let place;
    try{place=await workplace(key);}
    catch(e){return 'Не удалось проверить рабочее место Рустама '+label+'.';}
    if(place==='home')return 'Рустам '+label+' работает дома.';
    if(place==='coworking')return 'Рустам '+label+' работает в коворкинге.';
    return 'У Рустама '+label+' рабочее место не выбрано.';
  }
  return isWeekend(key)?'У Рустама '+label+' выходной.':'Да, Рустам '+label+' работает.';
}
async function runAliceWork(actor,intent,{now=Date.now(),workWeek=getWorkWeek,workplace=readWorkplaceForSummary}={}){
  const day=Number(intent.day)||0;
  const key=dateKey(now,day),label=day===0?'сегодня':day===1?'завтра':day===2?'послезавтра':day===-1?'вчера':day===7?'через неделю ('+dayLabel(key)+')':dayLabel(key);
  if(actor==='Рустам')return rustamWork(intent,{now,day,key,label,workplace,dateKey,dayLabel});
  if(actor!=='Диана')throw Error('work-actor-invalid');
  const calendarNow=intent.nearest||(day>=0&&day<7)?new Date(now):new Date(Date.parse(key+'T12:00:00+03:00'));
  const first=await workWeek({now:calendarNow,view:'week',preferCached:true,fetchTimeoutMs:1100});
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
  if(!row||typeof row.working!=='boolean')return 'График Дианы '+label+' недоступен.';
  if(!row.working)return prefix+'У Дианы '+label+' выходной.';
  const events=Array.isArray(row.events)?row.events:[];
  const shifts=events.slice(0,5).map(e=>{
    const title=String(e.title||'').trim().slice(0,100);
    const name=title&&!/^работа$/iu.test(title)?title+'. ':'';
    return name+(e.startTime&&e.endTime?'С '+e.startTime+' до '+e.endTime+(e.endTime<=e.startTime?' следующего дня':'')+'.':'Время смены не указано.');
  });
  return prefix+'Диана '+label+' работает. '+(shifts.join(' ')||'Время смены не указано.');
}

async function sharedDaysOff({now=Date.now(),workWeek=getWorkWeek}={}){
 const today=dateKey(now,0);let stale=false;
 for(const view of ['month','next-month']){
  const result=await workWeek({now:new Date(now),view,preferCached:true,fetchTimeoutMs:1100});
  if(!result?.configured||!Array.isArray(result.days))return 'График Дианы сейчас недоступен.';
  stale=stale||!!result.stale;
  const days=result.days.filter(d=>d.date>=today&&d.working===false&&[0,6].includes(new Date(d.date+'T12:00:00Z').getUTCDay())).map(d=>d.date).sort();
  if(days.length)return (stale?'По последнему сохраненному графику. ':'')+'Ближайший общий выходной: '+dayLabel(days[0])+'.'+(days[1]?' Следующий: '+dayLabel(days[1])+'.':'');
 }
 return (stale?'По сохраненному графику. ':'')+'До конца следующего месяца общих выходных в доступном графике не найдено.';
}

module.exports={sharedDaysOff,workIntent,workFollowup,dateOffset,runAliceWork,dayLabel};
