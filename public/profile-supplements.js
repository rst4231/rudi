(()=>{'use strict';
const API='/api/supplements';
const HABITS_API='/api/habits';
const STORAGE='rudi-personal-profile-v1:';
const HOME_TOOLS_STALE_MS=10*60*1000;
let actor='',items=[],profile=null,overlay=null,list=null,statusNode=null,tile=null,summary=null,summaryMeta=null,recommendationNode=null,recommendationWrap=null,recommendationToggle=null,collapseButton=null,undoTimer=null,habitUndoTimer=null,trackerGroup=null,homeToolsLoadedActor='',homeToolsLoadedAt=0,homeToolsLoadPromise=null,habitInfoModal=null,habitInfoClose=null,supplementSummaryNode=null,supplementProgressFill=null,supplementPercentNode=null,guidanceEnrichmentPromise=null,supplementInfoModal=null,supplementInfoTitle=null,supplementInfoBody=null,supplementInfoClose=null,supplementReminderBadge=null,habitReminderBadge=null,reminderBadgeTimer=0,habitTodayReminder={today:'',habits:[],statuses:{}};
let homeToolsRequestActor='',homeToolsLoadSequence=0;
let habitState={habits:[],archivedHabits:[],completedIds:[],notDoneIds:[],statuses:{},streaks:{},stats:{},bonusIds:[],collapsed:false,today:'',date:'',done:0,total:0,canCompleteToday:false},habitTile=null,habitList=null,habitProgressText=null,habitProgressFill=null,habitPercentNode=null,habitCollapseButton=null,habitInfoButton=null,habitInfoPanel=null,habitAddButton=null,habitForm=null,habitInput=null,habitPurposeInput=null,habitStatusNode=null,habitDateStrip=null,habitDateInput=null,habitYesterdayQuote=null,habitHistory={},habitSelectedDate='',habitArchiveExpanded=false,habitExpandedId='',habitDateRequestSeq=0,habitDateInputLastValue='';

function initData(){return String(window.Telegram?.WebApp?.initData||'')}
function storageKey(){return STORAGE+(actor||'unknown')}
function readPrefs(){try{return JSON.parse(localStorage.getItem(storageKey())||'{}')||{}}catch{return{}}}
function writePrefs(patch){try{localStorage.setItem(storageKey(),JSON.stringify({...readPrefs(),...patch}))}catch{}}
const READ_CACHE_TTL_MS=5*60*1000;
const HABIT_READ_CACHE_TTL_MS=5*60*1000;
const supplementReadCache=new Map();
const habitReadCache=new Map();
const habitOptimisticStatuses=new Map();
const habitOptimisticKey=(date,id)=>actor+'|'+date+'|'+id;
function requestCacheKey(operation,payload){return String(actor||'')+'|'+String(operation||'')+'|'+JSON.stringify(payload||{})}
async function withReadDeadline(task,readOnly){
  if(!readOnly)return task(undefined);
  const ctrl=typeof AbortController==='function'?new AbortController():null;
  let timer;
  const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>{
    try{ctrl?.abort()}catch(_){}
    reject(new Error('rudi-read-timeout'));
  },10500)});
  try{return await Promise.race([task(ctrl?.signal),deadline])}
  finally{clearTimeout(timer)}
}
function showHabitLoadFailure(message='Не удалось загрузить привычки.'){
  if(habitProgressText)habitProgressText.textContent='Не удалось загрузить';
  if(habitList)habitList.replaceChildren();
  if(!habitStatusNode)return;
  habitStatusNode.replaceChildren();
  habitStatusNode.appendChild(document.createTextNode(message+' '));
  const retry=document.createElement('button');
  retry.type='button';retry.className='personal-habits-retry';retry.textContent='Повторить загрузку';
  retry.addEventListener('click',()=>{setHabitStatus('');void loadHomeTools({force:true})});
  habitStatusNode.appendChild(retry);
  habitStatusNode.hidden=false;habitStatusNode.classList.add('is-error');
}
function persistHabitSnapshot(data){try{if(actor&&data?.ok)localStorage.setItem(STORAGE+'habits-last:'+actor,JSON.stringify({data,at:Date.now()}))}catch(_){}}
function lastHabitSnapshot(){try{const row=JSON.parse(localStorage.getItem(STORAGE+'habits-last:'+actor)||'null');return row?.data?.ok?row:null}catch(_){return null}}
function cachedRead(cache,key,ttl=READ_CACHE_TTL_MS){
  const row=cache.get(key);
  if(!row||Date.now()-Number(row.savedAt||0)>Math.max(1000,Number(ttl)||READ_CACHE_TTL_MS)){cache.delete(key);return null}
  return row.data;
}
function saveCachedRead(cache,key,data){cache.set(key,{savedAt:Date.now(),data});return data}
function clearReadCache(cache){cache.clear()}


const OFFLINE_SUP_COMMANDS=new Set(['add','remove','restore','update','take','untake','skip','note']);
function supplementDate(at){
 return new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(at));
}
function offlineSuppItem(name,id,at){
 return{id,name,description:'',intakeGuidance:'',evidenceLevel:'',ingredients:[],goal:'',
 schedule:{dosage:'',time:'',times:[''],food:'any',timesPerDay:1},
 course:{startDate:'',durationDays:0},status:'active',expirationDate:'',
 intakes:[],skips:[],notes:[],statusHistory:[],createdAt:at,updatedAt:at,describedAt:''};
}
function localSupplementMutation(snapshot,command,payload,at,id){
 const rows=Array.isArray(snapshot.items)?snapshot.items.map(x=>({...x})):[],i=rows.findIndex(x=>x.id===String(payload.id||'')),
 existing=rows[i]||null,date=supplementDate(at);
 let item=existing,removed=null,note=null;
 if(command==='add'){
  const name=String(payload.name||'').trim();
  if(!name)throw Error('supplement-name-required');
  if(rows.some(x=>x.name.toLocaleLowerCase('ru')===name.toLocaleLowerCase('ru')))throw Error('supplement-duplicate');
  item=offlineSuppItem(name,payload.id,at);rows.unshift(item);
 }else if(command==='restore'){
  item=payload.item;if(!item?.id)throw Error('supplement-restore-invalid');
  if(!rows.some(x=>x.id===item.id))rows.unshift(item);
 }else{
  if(!existing)throw Error('supplement-not-found');
  if(command==='remove'){removed=existing;rows.splice(i,1);item=null}
  if(command==='update'){
   const patch=payload.patch||{},status=patch.status??existing.status;
   item={...existing,goal:patch.goal??existing.goal,ingredients:patch.ingredients??existing.ingredients,
    status,expirationDate:patch.expirationDate??existing.expirationDate,
    schedule:{...existing.schedule,...patch.schedule},
    course:window.RudiSupplementCourse?.forUpdate(existing,patch,date)||{...existing.course,...patch.course},updatedAt:at,
    statusHistory:status!==existing.status?[...(existing.statusHistory||[]),{status,at}]:existing.statusHistory};
   rows[i]=item;
  }
  if(command==='take'){
   if(window.RudiSupplementCourse&&!window.RudiSupplementCourse.canMark(existing,date))throw Error('supplement-course-inactive');
   const target=Math.max(1,Math.min(12,Number(existing.schedule?.timesPerDay)||1));
   const filled=new Set(existing.intakes.filter(x=>x.date===date&&Number.isInteger(x.slot)).map(x=>x.slot));
   const legacy=existing.intakes.filter(x=>x.date===date&&!Number.isInteger(x.slot));
   for(const row of legacy){const next=Array.from({length:target},(_,i)=>i).find(i=>!filled.has(i));if(next!==undefined)filled.add(next)}
   const slot=Number.isInteger(payload.slot)?payload.slot:Array.from({length:target},(_,i)=>i).find(i=>!filled.has(i));
   if(Number.isInteger(slot)&&slot>=0&&slot<target&&!filled.has(slot)){
    item={...existing,intakes:[...existing.intakes,{date,at,slot}],
      skips:(existing.skips||[]).filter(x=>x.date!==date),updatedAt:at};rows[i]=item;
   }
  }
  if(command==='untake'){
   const onDate=existing.intakes.map((x,index)=>({...x,index})).filter(x=>x.date===date);
   const used=new Set(onDate.filter(x=>Number.isInteger(x.slot)).map(x=>x.slot));
   for(const row of onDate.filter(x=>!Number.isInteger(x.slot))){
    const next=Array.from({length:12},(_,i)=>i).find(i=>!used.has(i));row.slot=next;if(next!==undefined)used.add(next);
   }
   const match=Number.isInteger(payload.slot)?onDate.find(x=>x.slot===payload.slot):onDate[onDate.length-1];
   if(match){item={...existing,intakes:existing.intakes.filter((_,j)=>j!==match.index),updatedAt:at};rows[i]=item}
  }
  if(command==='skip'){
   if(window.RudiSupplementCourse&&!window.RudiSupplementCourse.canMark(existing,date))throw Error('supplement-course-inactive');
   if(existing.intakes.some(x=>x.date===date))throw Error('supplement-already-taken');
   if(!existing.skips.some(x=>x.date===date)){
    item={...existing,skips:[...existing.skips,{date,at}],updatedAt:at};rows[i]=item;
   }
  }
  if(command==='note'){
   const message=String(payload.text||'').trim().slice(0,500);
   if(!message)throw Error('supplement-note-required');
   note={id:'note-'+id,date,at,text:message};
   item={...existing,notes:[...(existing.notes||[]),note],updatedAt:at};rows[i]=item;
  }
 }
 return {snapshot:{...snapshot,items:rows,interactionCheck:null},item,removed,note,date};
}

async function request(operation,payload={},options={}){
  const readOnly=operation==='list'||operation==='overview';
  const cacheKey=requestCacheKey(operation,payload);
  const offline=window.rudiOfflineContent,who=actor;
  if(offline?.actor?.()===who&&operation==='list'){
    const local=await offline.cached('supplements').catch(()=>null);
    const rows=await offline.pending('wellness').catch(()=>[]);
    if(local&&(offline.isOffline()||rows.some(row=>row.data?.area==='supplements'))){
      saveCachedRead(supplementReadCache,cacheKey,local);
      return local;
    }
    if(offline.isOffline())return local||{ok:true,actor:who,items:[],recommendation:null,interactionCheck:null};
  }
  if(offline?.actor?.()===who&&OFFLINE_SUP_COMMANDS.has(operation)){
    const before=await offline.cached('supplements').catch(()=>null)||{ok:true,actor:who,
      items:items||[],profile,recommendation:null,interactionCheck:null};
    const at=new Date().toISOString(),id=window.crypto?.randomUUID?.()||'sup-'+Date.now()+'-'+Math.random().toString(36).slice(2);
    const localPayload={...payload,at};
    if(operation==='add')localPayload.id='supp-'+id;
    if((operation==='remove'||operation==='update')){
      const record=before.items.find(row=>row.id===String(payload.id||''));
      const pending=await offline.pending('wellness');
      if(record&&!pending.some(row=>row.data?.area==='supplements'&&row.data.payload?.id===payload.id))
        localPayload.expectedUpdatedAt=record.updatedAt;
    }
    const result=localSupplementMutation(before,operation,localPayload,at,id);
    await offline.commitWellness('supplements',operation,localPayload,'supplements',result.snapshot);
    clearReadCache(supplementReadCache);
    if(!offline.isOffline())void offline.flush();
    return {ok:true,actor:who,...result,items:result.snapshot.items,offlinePending:true};
  }
  if(readOnly&&!options.force){
    const cached=cachedRead(supplementReadCache,cacheKey);
    if(cached)return cached;
  }
  const {response,data}=await withReadDeadline(async signal=>{
    const response=await fetch(API,{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},
      body:JSON.stringify({operation,initData:initData(),...payload}),...(signal?{signal}:{})});
    const data=await response.json().catch(()=>({}));return {response,data};
  },readOnly);
  if(!response.ok||!data?.ok){const error=new Error(String(data?.error||'supplements-request-failed'));error.status=response.status;throw error}
  if(readOnly){
    if(operation==='list'&&offline?.actor?.()===who){
      const pending=await offline.pending('wellness').catch(()=>[]);
      if(!pending.some(row=>row.data?.area==='supplements'))await offline.capture('supplements',data).catch(()=>{});
    }
    return saveCachedRead(supplementReadCache,cacheKey,data);
  }
  clearReadCache(supplementReadCache);
  return data;
}
async function habitRequest(operation,payload={},options={}){
  const readOnly=operation==='list'||operation==='overview';
  const cacheKey=requestCacheKey(operation,payload);
  if(readOnly&&!options.force){
    const cached=cachedRead(habitReadCache,cacheKey,HABIT_READ_CACHE_TTL_MS);
    if(cached)return cached;
  }
  const {response,data}=await withReadDeadline(async signal=>{
    const response=await fetch(HABITS_API,{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},
      body:JSON.stringify({operation,initData:initData(),...payload}),...(signal?{signal}:{})});
    const data=await response.json().catch(()=>({}));return {response,data};
  },readOnly);
  if(!response.ok||!data?.ok){const error=new Error(String(data?.error||'habits-request-failed'));error.status=response.status;throw error}
  if(data.score)document.dispatchEvent(new CustomEvent('rudi:score-updated',{detail:{score:data.score}}));
  if(readOnly){if(operation==='list'&&!payload.date)persistHabitSnapshot(data);return saveCachedRead(habitReadCache,cacheKey,data)}
  clearReadCache(habitReadCache);
  document.dispatchEvent(new Event('rudi:calendar-recap-dirty'));
  return data;
}
function errorText(error){
  const code=String(error?.message||error);
  if(code==='supplement-duplicate')return 'Такой БАД уже есть.';
  if(code==='supplement-ai-quota')return 'Groq временно достиг лимита. Попробуй позже.';
  if(code.startsWith('supplement-ai-')||code==='groq-api-key-missing')return 'Не удалось получить описание от AI.';
  return 'Не удалось выполнить действие.';
}
function setStatus(text,error=false){if(!statusNode)return;statusNode.textContent=text||'';statusNode.hidden=!text;statusNode.classList.toggle('is-error',Boolean(error))}
function setHabitStatus(text,error=false){if(!habitStatusNode)return;habitStatusNode.textContent=text||'';habitStatusNode.hidden=!text;habitStatusNode.classList.toggle('is-error',Boolean(error))}
function habitDateKey(date){const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);
  const map=Object.fromEntries(parts.map(p=>[p.type,p.value]));return [map.year,map.month,map.day].join('-')}
function habitParseDateKey(value){const match=String(value||'').match(/^(\d{4})-(\d{2})-(\d{2})$/);return match?new Date(Date.UTC(Number(match[1]),Number(match[2])-1,Number(match[3]),12)):null}
function habitDateLabel(value){
  const date=habitParseDateKey(value);if(!date)return'';
  const today=habitState.today||habitDateKey(new Date());
  if(value===today)return'Сегодня';
  const base=habitParseDateKey(today),yesterday=base?habitDateKey(new Date(base.getTime()-86400000)):'';
  if(value===yesterday)return'Вчера';
  return new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',timeZone:'Europe/Moscow'}).format(date);
}
function renderHabitDates(){
  if(!habitDateStrip)return;
  const today=habitState.today||habitDateKey(new Date()),selected=habitSelectedDate||habitState.date||today;
  habitDateStrip.replaceChildren();
  const base=habitParseDateKey(today);if(!base)return;
  for(let offset=6;offset>=0;offset--){
    const date=new Date(base.getTime()-offset*86400000),key=habitDateKey(date);
    const button=document.createElement('button');button.type='button';button.className='personal-habit-date';button.classList.toggle('is-selected',key===selected);button.dataset.date=key;
    const weekday=document.createElement('span');weekday.textContent=new Intl.DateTimeFormat('ru-RU',{weekday:'short',timeZone:'Europe/Moscow'}).format(date).replace('.','');
    const day=document.createElement('strong');day.textContent=new Intl.DateTimeFormat('ru-RU',{day:'2-digit',timeZone:'Europe/Moscow'}).format(date);
    button.append(weekday,day);
    button.addEventListener('click',()=>loadHabitsForDate(key));
    habitDateStrip.appendChild(button);
  }
  if(habitDateInput){habitDateInput.max=today;habitDateInput.value=selected}
}
async function loadHabitsForDate(date){
  const target=String(date||'').trim();if(!target)return;
  if(target===habitState.date&&target===habitSelectedDate){renderHabitDates();return}
  const requestId=++habitDateRequestSeq;
  habitSelectedDate=target;setHabitStatus('');renderHabitDates();
  const cacheKey=requestCacheKey('list',{date:target});
  const cached=cachedRead(habitReadCache,cacheKey,HABIT_READ_CACHE_TTL_MS);
  if(cached){
    applyHabitView(cached);
    return;
  }
  if(habitTile)habitTile.classList.add('is-date-loading');
  try{
    const data=await habitRequest('list',{date:target});
    if(requestId!==habitDateRequestSeq)return;
    applyHabitView(data);
  }
  catch(error){
    if(requestId!==habitDateRequestSeq)return;
    console.error('RUDI_HABIT_DATE_UI_ERROR',error);setHabitStatus('Не удалось загрузить выбранную дату.',true)
  }
  finally{if(requestId===habitDateRequestSeq&&habitTile)habitTile.classList.remove('is-date-loading')}
}
function habitEmoji(name,index=0){
 const value=String(name||'').toLowerCase().replace(/ё/g,'е');
 if(/алкогол|спирт|пив|вино|трезв/.test(value))return'🍷';
 if(/никотин|курю|курить|курен|сигар|вейп|табак/.test(value))return'🚭';
 if(/кофе|кофеин|капучин|эспрессо/.test(value))return'☕';
 if(/вод|пить/.test(value))return'💧';
 if(/заряд|трен|спорт|ходь|шаг/.test(value))return'🏃';
 if(/чит|книг/.test(value))return'📚';
 if(/медит|дых/.test(value))return'🧘';
 if(/сон|спать|ложиться/.test(value))return'🌙';
 if(/сахар|слад/.test(value))return'🍎';
 if(/уч|англ|язык/.test(value))return'🧠';
 const fallback=['🎯','🌿','✨','🧩','💪','📌','🌻','📖'];
 return fallback[Math.abs(index)%fallback.length];
}
function habitDisplayEmoji(habit,index=0){
 const saved=String(habit?.emoji||'').trim();
 return saved&&saved!=='🌱'?saved:habitEmoji(habit?.name,index);
}
function habitSummaryNames(items){
  const names=(Array.isArray(items)?items:[]).map(item=>String(item?.name||'').trim()).filter(Boolean);
  if(names.length<=4)return names.join(', ');
  return names.slice(0,4).join(', ')+' и ещё '+(names.length-4);
}
function renderHabitYesterdayQuote(){
  if(!habitYesterdayQuote)return;
  const today=habitState.today||habitDateKey(new Date());
  const base=habitParseDateKey(today);
  const yesterday=base?habitDateKey(new Date(base.getTime()-86400000)):'';
  const view=yesterday?habitHistory?.[yesterday]:null;
  if(!view||typeof view!=='object'){
    habitYesterdayQuote.textContent='Вчера данных по привычкам пока нет. Сегодня можно начать с одной простой привычки и задать хороший ритм.';
    habitYesterdayQuote.hidden=false;
    return;
  }
  const habits=Array.isArray(view.habits)?view.habits:[];
  const statuses=view.statuses&&typeof view.statuses==='object'?view.statuses:{};
  const done=habits.filter(item=>statuses[item.id]==='done');
  const total=habits.length;
  const praise=total===0
    ? 'Сегодня можно начать с одной небольшой привычки.'
    : done.length===total
      ? 'Отличная работа! Все привычки выполнены, так держать!'
      : done.length>0
        ? 'Хорошая работа! Каждый выполненный шаг имеет значение.'
        : 'Сегодня новый день. Начни с малого, всё получится!';
  habitYesterdayQuote.textContent='Вчера '+(actor==='Диана'?'выполнила':'выполнил')+' '+done.length+' из '+total+' привычек. '+praise;
  habitYesterdayQuote.hidden=false;
}
function applyHabitView(data){
  const date=String(data?.date||data?.today||'');
  const statuses={...(data?.statuses&&typeof data.statuses==='object'?data.statuses:{})};
  const prefix=actor+'|'+date+'|';
  for(const [key,status] of habitOptimisticStatuses)if(key.startsWith(prefix))statuses[key.slice(prefix.length)]=status;
  const view={...data,statuses};
  if(String(view?.date||view?.today||'')===String(view?.today||'')){
    habitTodayReminder={today:String(view?.today||''),habits:Array.isArray(view?.habits)?view.habits:[],statuses:view?.statuses&&typeof view.statuses==='object'?{...view.statuses}:{}};
  }
  habitState={
    habits:Array.isArray(view?.habits)?view.habits:[],
    archivedHabits:Array.isArray(view?.archivedHabits)?view.archivedHabits:[],
    completedIds:Array.isArray(view?.completedIds)?view.completedIds:[],
    notDoneIds:Array.isArray(view?.notDoneIds)?view.notDoneIds:[],
    statuses:view?.statuses&&typeof view.statuses==='object'?view.statuses:{},
    streaks:view?.streaks&&typeof view.streaks==='object'?view.streaks:{},
    stats:view?.stats&&typeof view.stats==='object'?view.stats:{},
    calendarHistory:view?.calendarHistory&&typeof view.calendarHistory==='object'?view.calendarHistory:habitState.calendarHistory||{},
    bonusIds:Array.isArray(view?.bonusIds)?view.bonusIds:[],
    collapsed:habitState.collapsed===true,today:String(view?.today||''),date:String(view?.date||view?.today||''),
    done:Number(view?.done||0),total:Number(view?.total||0),canCompleteToday:Boolean(view?.canCompleteToday)
  };
  if(view?.history&&typeof view.history==='object'){
    habitHistory={...habitHistory,...view.history};
    for(const [dayKey,dayView] of Object.entries(view.history)){
      if(dayKey&&dayView&&typeof dayView==='object')saveCachedRead(habitReadCache,requestCacheKey('list',{date:dayKey}),{ok:true,actor,...dayView});
    }
  }
  habitSelectedDate=habitState.date||habitState.today||habitSelectedDate;
  renderHabitDates();renderHabits();renderHabitYesterdayQuote();applyHabitCollapse();updateReminderBadges();
}
function applyHabitCollapse(){if(!habitTile)return;habitState={...habitState,collapsed:false};habitTile.classList.remove('is-collapsed');updateReminderBadges()}

function moscowClockMinutes(now=new Date()){
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Moscow',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now);
  const map=Object.fromEntries(parts.map(part=>[part.type,part.value]));
  return Number(map.hour||0)*60+Number(map.minute||0);
}
function supplementPlannedIntakes(item){return Math.max(1,Math.min(12,Math.round(Number(item?.schedule?.timesPerDay)||1)))}
function supplementIntakesOn(item,date){return(Array.isArray(item?.intakes)?item.intakes:[]).filter(row=>String(row?.date||'')===String(date||'')).length}
function handledSupplementToday(item,today){
  return supplementIntakesOn(item,today)>=supplementPlannedIntakes(item)
    ||(Array.isArray(item?.skips)&&item.skips.some(row=>String(row?.date||'')===today));
}
function overdueSupplementCount(now=new Date()){
  const today=habitDateKey(now),minutes=moscowClockMinutes(now);
  return activeSupplementItems().reduce((overdue,item)=>{
    if((item.skips||[]).some(row=>String(row?.date||'')===today))return overdue;
    const expected=supplementPlannedIntakes(item);
    const configured=Array.isArray(item?.schedule?.times)?item.schedule.times:[item?.schedule?.time];
    const due=configured.slice(0,expected).reduce((count,value)=>{
      const match=String(value||'').match(/^(\d{2}):(\d{2})$/);
      return match&&minutes>=Number(match[1])*60+Number(match[2])?count+1:count;
    },0);
    return overdue+Math.max(0,due-supplementIntakesOn(item,today));
  },0);
}
function pendingHabitCount(now=new Date()){
  if(moscowClockMinutes(now)<20*60)return 0;
  const today=habitDateKey(now);
  if(String(habitTodayReminder.today||'')!==today)return 0;
  const statuses=habitTodayReminder.statuses||{};
  return (habitTodayReminder.habits||[]).filter(habit=>!['done','notdone'].includes(String(statuses[String(habit?.id||'')]||'pending'))).length;
}
function paintReminderBadge(node,count){
  if(!node)return;
  const value=Math.max(0,Math.round(Number(count)||0));
  node.textContent=value>99?'99+':String(value);
  node.hidden=value<=0;
}
let courseRenderDay='';
function updateReminderBadges(){
  const day=habitDateKey(new Date());
  const changed=courseRenderDay&&courseRenderDay!==day;courseRenderDay=day;
  if(changed&&items.length){render();return}
  const supplementCount=overdueSupplementCount();
  const habitCount=pendingHabitCount();
  paintReminderBadge(supplementReminderBadge,supplementCount);
  paintReminderBadge(habitReminderBadge,habitCount);
  document.documentElement.dataset.supplementReminderCount=String(supplementCount);
  document.documentElement.dataset.habitReminderCount=String(habitCount);
  try{window.dispatchEvent(new CustomEvent('rudi:attention-change',{detail:{source:'home-reminders',habitCount,supplementCount}}))}catch(_){}
}
function startReminderBadgeClock(){
  if(reminderBadgeTimer)return;
  reminderBadgeTimer=setInterval(updateReminderBadges,60000);
}

function habitStreakText(value){const n=Math.max(0,Math.round(Number(value)||0)),m100=n%100,m10=n%10,w=m100>=11&&m100<=14?'дней':m10===1?'день':m10>=2&&m10<=4?'дня':'дней';return n+' '+w+' подряд'}
function habitScoreMeta(id){if(habitSelectedDate!==habitState.today)return'За прошлые даты звёзды не меняются';return (habitState.bonusIds||[]).includes(id)?'+0,1 ⭐ за выполнение · −2 ⭐ за невыполнение':'Без бонуса и штрафа'}
function habitScoreMessage(data,id,status){if(habitSelectedDate!==habitState.today)return'Статус сохранён. За прошлые даты звёзды не меняются.';if(!(habitState.bonusIds||[]).includes(id))return'Статус сохранён. Эта привычка без бонуса и штрафа.';const d=Number(data?.scoreDelta||0);if(d>0)return'Баланс: +'+String(Number(d.toFixed(2))).replace('.',',')+' ⭐';if(d<0)return'Баланс: '+String(Number(d.toFixed(2))).replace('.',',')+' ⭐';return status==='done'?'Выполнение сохранено.':'Статус «Не выполнено» сохранён.'}
function launchHabitConfetti(anchor){
  if(!anchor||window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches)return;
  const rect=anchor.getBoundingClientRect(),x=rect.left+rect.width/2,y=rect.top+rect.height/2;
  const layer=document.createElement('div');
  layer.setAttribute('aria-hidden','true');
  Object.assign(layer.style,{position:'fixed',inset:'0',zIndex:'7200',pointerEvents:'none',overflow:'hidden'});
  const colors=['#45c77a','#f0b84b','#ff718d','#70a7ff','#b58cff','#ffffff'];
  for(let i=0;i<30;i++){
    const piece=document.createElement('span');
    const size=5+Math.random()*5,tx=(Math.random()-.5)*220,lift=55+Math.random()*105,fall=110+Math.random()*150,rot=(Math.random()-.5)*900;
    Object.assign(piece.style,{position:'fixed',left:x+'px',top:y+'px',width:size+'px',height:(size*1.55)+'px',borderRadius:Math.random()>.55?'50%':'2px',background:colors[i%colors.length],boxShadow:'0 1px 2px rgba(0,0,0,.12)',willChange:'transform,opacity'});
    layer.appendChild(piece);
    piece.animate([
      {transform:'translate(-50%,-50%) scale(.7) rotate(0deg)',opacity:1},
      {transform:'translate('+tx*.42+'px,'+(-lift)+'px) scale(1) rotate('+(rot*.45)+'deg)',opacity:1,offset:.38},
      {transform:'translate('+tx+'px,'+fall+'px) scale(.9) rotate('+rot+'deg)',opacity:0}
    ],{duration:820+Math.random()*360,delay:Math.random()*90,easing:'cubic-bezier(.2,.72,.24,1)',fill:'forwards'});
  }
  document.body.appendChild(layer);
  setTimeout(()=>layer.remove(),1400);
}
function showHabitUndo({id,date,previousStatus,nextStatus}){
  if(!id||!date)return;
  let bar=document.getElementById('personalHabitsUndo');
  if(!bar){
    bar=document.createElement('div');
    bar.id='personalHabitsUndo';
    bar.className='personal-supplements-undo personal-habits-undo';
    document.body.appendChild(bar);
  }
  clearTimeout(habitUndoTimer);
  bar.replaceChildren();
  const text=document.createElement('span');
  text.textContent=nextStatus==='notdone'?'Отмечено: не выполнено':'Привычка выполнена';
  const button=document.createElement('button');
  button.type='button';
  button.textContent='Отменить';
  button.addEventListener('click',async()=>{
    button.disabled=true;
    try{
      const key=habitOptimisticKey(date,id);
      habitOptimisticStatuses.set(key,previousStatus||'pending');
      if(habitSelectedDate===date){
        habitState={...habitState,statuses:{...habitState.statuses,[id]:previousStatus||'pending'}};
        renderHabits();updateReminderBadges();
      }
      const data=await habitRequest('status',{id,status:previousStatus||'pending',date});
      if(habitSelectedDate===date)applyHabitView(data);
      setHabitStatus('Изменение отменено.');
      bar.classList.remove('is-visible');
      try{window.Telegram?.WebApp?.HapticFeedback?.selectionChanged?.()}catch{}
    }catch(error){
      habitOptimisticStatuses.set(habitOptimisticKey(date,id),nextStatus);
      if(habitSelectedDate===date){
        habitState={...habitState,statuses:{...habitState.statuses,[id]:nextStatus}};
        renderHabits();updateReminderBadges();
      }
      button.disabled=false;
      setHabitStatus('Не удалось отменить изменение.',true);
    }
  });
  bar.append(text,button);
  bar.classList.add('is-visible');
  habitUndoTimer=setTimeout(()=>bar.classList.remove('is-visible'),5000);
}
function paintHabitChoice(row,yes,no,status){
  const done=status==='done',notDone=status==='notdone';
  row.classList.toggle('is-done',done);
  row.classList.toggle('is-notdone',notDone);
  yes.classList.toggle('is-active',done);
  no.classList.toggle('is-active',notDone);
  yes.setAttribute('aria-pressed',String(done));
  no.setAttribute('aria-pressed',String(notDone));
}
function renderHabits(){
  if(!habitList||!habitProgressText||!habitProgressFill)return;
  const habits=Array.isArray(habitState.habits)?habitState.habits:[],statuses=habitState.statuses||{},done=habits.filter(h=>statuses[h.id]==='done').length,total=habits.length,percent=total?Math.round(done/total*100):0;
  const isHistorical=Boolean(habitSelectedDate&&habitSelectedDate!==habitState.today);
  habitTile?.classList.toggle('is-history-date',isHistorical);
  habitProgressText.textContent=total?done+' из '+total+' выполнено'+(isHistorical?' · '+habitDateLabel(habitSelectedDate):''):'Добавь первую привычку';
  habitProgressFill.style.width=percent+'%';if(habitPercentNode)habitPercentNode.textContent=percent+'%';habitList.replaceChildren();
  if(!habits.length){const empty=document.createElement('div');empty.className='personal-habits-empty';empty.textContent='Например: пить воду, читать 20 минут или ложиться спать до 23:00.';habitList.appendChild(empty)}
  for(const habit of habits){
    const id=String(habit.id||''),status=String(statuses[id]||'pending'),isDone=status==='done',isNotDone=status==='notdone';
    const row=document.createElement('div');row.className='personal-habit-row';row.classList.toggle('is-done',isDone);row.classList.toggle('is-notdone',isNotDone);row.classList.toggle('is-history',isHistorical);
    const main=document.createElement('div');main.className='personal-habit-main';
    const emoji=document.createElement('button');emoji.className='personal-habit-emoji';emoji.textContent=habitDisplayEmoji(habit,habits.indexOf(habit));
    const copy=document.createElement('div');copy.className='personal-habit-copy';
    const name=document.createElement('button');name.className='personal-habit-name';name.textContent=String(habit.name||'Привычка');
    const purpose=document.createElement('div');purpose.className='personal-habit-purpose';purpose.textContent=String(habit.purpose||'').trim();purpose.hidden=!purpose.textContent;
    const habitStats=habitState.stats?.[id]||{},notDoneCount=Math.max(0,Number(habitStats.notDone)||0),lostStars=Math.max(0,Number(habitStats.lostStars)||0);
    const streak=document.createElement('div');streak.className='personal-habit-streak';streak.textContent=habitStreakText(habitState.streaks?.[id])+' · '+notDoneCount+' не выполнено · −'+String(Number(lostStars.toFixed(1))).replace('.0','').replace('.',',')+' ⭐';
    const meta=document.createElement('div');meta.className='personal-habit-score-meta';meta.textContent=habitScoreMeta(id);
    copy.append(name,purpose,streak,meta);
    if(isHistorical){
      const dayStatus=document.createElement('div');dayStatus.className='personal-habit-day-status '+(isDone?'is-done':isNotDone?'is-notdone':'is-pending');
      dayStatus.textContent=isDone?'✓ Выполнено в этот день':isNotDone?'✕ Не выполнено в этот день':'— За этот день нет отметки';
      copy.appendChild(dayStatus);
    }
    const remove=document.createElement('button');remove.type='button';remove.className='personal-habit-remove';remove.textContent='×';remove.setAttribute('aria-label','Переместить привычку в архив: '+habit.name);main.append(emoji,copy,remove);
    for(const trigger of [emoji,name]){
      trigger.type='button';trigger.className+=' personal-habit-history-trigger';trigger.dataset.habitHistory=id;
      trigger.setAttribute('aria-expanded',String(habitExpandedId===id));trigger.setAttribute('aria-controls','habit-history-'+id);trigger.setAttribute('aria-label','История за 30 дней: '+habit.name);
      trigger.addEventListener('click',()=>{habitExpandedId=habitExpandedId===id?'':id;renderHabits();habitList.querySelector((trigger===emoji?'.personal-habit-emoji':'.personal-habit-name')+'[data-habit-history="'+id+'"]')?.focus({preventScroll:true})});
    }
    const actions=document.createElement('div');actions.className='personal-habit-actions';
    const yes=document.createElement('button');yes.type='button';yes.className='personal-habit-status-button is-done';yes.textContent='Выполнено';yes.classList.toggle('is-active',isDone);
    const no=document.createElement('button');no.type='button';no.className='personal-habit-status-button is-notdone';no.textContent='Не выполнено';no.classList.toggle('is-active',isNotDone);
    paintHabitChoice(row,yes,no,status);
    const pastDateLocked=Boolean(habitSelectedDate&&habitSelectedDate<habitState.today);
    const todayTimeLocked=habitSelectedDate===habitState.today&&!habitState.canCompleteToday;
    yes.classList.toggle('is-history-locked',pastDateLocked);
    no.classList.toggle('is-history-locked',pastDateLocked);
    yes.classList.toggle('is-time-locked',todayTimeLocked);
    no.classList.toggle('is-time-locked',todayTimeLocked);
    const choiceLocked=pastDateLocked||status!=='pending';
    yes.disabled=choiceLocked;
    no.disabled=choiceLocked;
    yes.setAttribute('aria-disabled',choiceLocked||todayTimeLocked?'true':'false');
    no.setAttribute('aria-disabled',choiceLocked||todayTimeLocked?'true':'false');
    const choiceTitle=pastDateLocked?'Прошлые дни доступны только для просмотра':status!=='pending'?'Отметка уже сделана. Для отмены используйте «Отменить»':todayTimeLocked?'Отметить привычку можно после 20:00':'';
    yes.title=choiceTitle;
    no.title=choiceTitle;
    const actionHint=document.createElement('div');
    actionHint.className='personal-habit-action-hint';
    actionHint.textContent='Отметить привычку можно после 20:00';
    actionHint.hidden=true;
    actions.append(yes,no,actionHint);
    let actionHintTimer=0;
    const showActionHint=(button)=>{
      clearTimeout(actionHintTimer);
      actionHint.dataset.side=button===no?'right':'left';
      actionHint.hidden=false;
      actionHint.classList.remove('is-visible');
      void actionHint.offsetWidth;
      actionHint.classList.add('is-visible');
      actionHintTimer=setTimeout(()=>{
        actionHint.classList.remove('is-visible');
        setTimeout(()=>{actionHint.hidden=true},180);
      },2200);
    };
    const save=async(next,button)=>{
      if(pastDateLocked)return;
      if(todayTimeLocked)return;
      if(status!=='pending')return;
      const previousStatus=status;
      const actionDate=habitSelectedDate||habitState.today;
      paintHabitChoice(row,yes,no,next);
      const key=habitOptimisticKey(actionDate,id);
      habitOptimisticStatuses.set(key,next);
      habitState={...habitState,statuses:{...habitState.statuses,[id]:next}};
      if(actionDate===habitTodayReminder.today)habitTodayReminder={...habitTodayReminder,statuses:{...habitTodayReminder.statuses,[id]:next}};
      if(next==='done'&&previousStatus!=='done')launchHabitConfetti(button);
      setHabitStatus('');renderHabits();updateReminderBadges();
      try{
        const data=await habitRequest('status',{id,status:next,date:actionDate});
        if(habitSelectedDate===actionDate)applyHabitView(data);
        setHabitStatus(habitScoreMessage(data,id,next));
        if(previousStatus!==next)showHabitUndo({id,date:actionDate,previousStatus,nextStatus:next});
      }catch(error){
        habitOptimisticStatuses.delete(key);
        if(habitSelectedDate===actionDate){
          habitState={...habitState,statuses:{...habitState.statuses,[id]:previousStatus}};
          if(actionDate===habitTodayReminder.today)habitTodayReminder={...habitTodayReminder,statuses:{...habitTodayReminder.statuses,[id]:previousStatus}};
          renderHabits();updateReminderBadges();
        }
        console.error('RUDI_HABIT_STATUS_UI_ERROR',error);
        if(!['habit-status-too-early','habit-done-too-early'].includes(String(error?.message||'')))setHabitStatus('Не удалось сохранить статус.',true);
      }
    };
    yes.addEventListener('click',()=>save('done',yes));no.addEventListener('click',()=>save('notdone',no));
    remove.addEventListener('click',async()=>{if(remove.disabled)return;yes.disabled=no.disabled=remove.disabled=true;setHabitStatus('');try{const data=await habitRequest('archive',{id,date:habitSelectedDate||habitState.today});applyHabitView(data);setHabitStatus('Привычка перемещена в архив. Восстановить её нельзя.')}catch(error){console.error('RUDI_HABIT_ARCHIVE_UI_ERROR',error);setHabitStatus('Не удалось переместить привычку в архив.',true);yes.disabled=no.disabled=remove.disabled=false}});
    row.append(main,actions);
    if(habitExpandedId===id&&window.RudiHabitHistory){
      const overrides={};for(const [key,value] of habitOptimisticStatuses){const [owner,date,habitId]=key.split('|');if(owner===actor&&habitId===id)overrides[date]=value}
      const history=habitState.calendarHistory?.[id]||Object.entries(habitHistory).map(([date,view])=>({date,status:view?.statuses?.[id]}));
      if(habitState.statuses[id])overrides[habitState.date||habitState.today]=habitState.statuses[id];
      row.append(window.RudiHabitHistory.render({habit,history,today:habitState.today||habitDateKey(new Date()),overrides}));
    }
    habitList.appendChild(row);
  }
  const archived=Array.isArray(habitState.archivedHabits)?habitState.archivedHabits:[];
  if(archived.length){
    const section=document.createElement('div');section.className='personal-habits-archive';section.classList.toggle('is-expanded',habitArchiveExpanded);
    const title=document.createElement('button');title.type='button';title.className='personal-habits-archive-title';title.setAttribute('aria-expanded',String(habitArchiveExpanded));
    const titleText=document.createElement('span');titleText.textContent='Архив · '+archived.length;
    const arrow=document.createElement('span');arrow.className='personal-habits-archive-arrow';arrow.textContent='⌄';
    title.append(titleText,arrow);
    title.addEventListener('click',()=>{habitArchiveExpanded=!habitArchiveExpanded;renderHabits()});
    section.appendChild(title);
    if(habitArchiveExpanded){
      for(const [index,habit] of archived.entries()){
        const row=document.createElement('div');row.className='personal-habit-archive-row';
        const emoji=document.createElement('span');emoji.textContent=habitDisplayEmoji(habit,index);
        const name=document.createElement('span');name.textContent=habit.name;
        const remove=document.createElement('button');
        remove.type='button';
        remove.className='personal-habit-archive-delete';
        remove.textContent='×';
        remove.setAttribute('aria-label','Удалить из архива: '+habit.name);
        remove.addEventListener('click',async(event)=>{
          event.preventDefault();
          event.stopPropagation();
          if(remove.disabled)return;
          remove.disabled=true;
          setHabitStatus('');
          try{
            applyHabitView(await habitRequest('remove',{id:String(habit.id||''),date:habitSelectedDate||habitState.today}));
            setHabitStatus('Удалено из архива.');
            try{window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.('success')}catch(_){}
          }catch(error){
            console.error('RUDI_HABIT_ARCHIVE_DELETE_UI_ERROR',error);
            remove.disabled=false;
            setHabitStatus('Не удалось удалить из архива.',true);
          }
        });
        row.append(emoji,name,remove);
        section.appendChild(row);
      }
    }
    habitList.appendChild(section);
  }
}
function prefs(){return readPrefs()}
function ageText(age){const n=Math.max(0,Math.round(Number(age)||0));const mod100=n%100,mod10=n%10;const word=mod100>=11&&mod100<=14?'лет':mod10===1?'год':mod10>=2&&mod10<=4?'года':'лет';return n+' '+word}
function emojiForSupplement(name){const value=String(name||'').toLowerCase().replace(/ё/g,'е');if(/креатин/.test(value))return'🏋️';if(/теанин|l[-\s]?theanine/.test(value))return'🍵';if(/витамин\s*d|d3|к2|k2/.test(value))return'☀️';if(/магни/.test(value))return'⚡';if(/омега|рыб/.test(value))return'🐟';if(/желез/.test(value))return'🩸';if(/цинк/.test(value))return'🛡️';if(/мелатонин/.test(value))return'🌙';if(/коллаген/.test(value))return'🦴';if(/протеин|белок/.test(value))return'🥛';if(/витамин\s*c|аскорб/.test(value))return'🍊';return'💊'}
function renderProfileMeta(){if(!summaryMeta)return;summaryMeta.textContent=profile?.age&&profile?.sexLabel?ageText(profile.age)+' · '+profile.sexLabel:'Твоя личная страница в РуДи'}
function activeSupplementItems(){return items.filter(item=>String(item?.status||'active')==='active'&&(!window.RudiSupplementCourse||window.RudiSupplementCourse.canMark(item)))}
function todaySupplementProgress(){const today=habitDateKey(new Date()),active=activeSupplementItems();const taken=active.filter(item=>supplementIntakesOn(item,today)>0).length;return{taken,total:active.length}}
function todaySupplementCount(){return todaySupplementProgress().taken}
const SUPPLEMENT_OUTLINE_LENGTH=168+52*Math.PI;
const SUPPLEMENT_OUTLINE_PATH='M50 3 H71 C85.36 3 97 14.64 97 29 V71 C97 85.36 85.36 97 71 97 H29 C14.64 97 3 85.36 3 71 V29 C3 14.64 14.64 3 29 3 H50';
function renderSupplementProfileOutline(progress){
  const button=document.getElementById('supplementProfileButton');
  if(!button)return;
  const percent=progress.total?Math.max(0,Math.min(100,Math.round(progress.taken/progress.total*100))):0;
  button.dataset.supplementProgress=String(percent);
  button.dataset.supplementComplete=progress.total>0&&progress.taken===progress.total?'1':'0';
  button.setAttribute('aria-label','Открыть БАДы и витамины · '+progress.taken+' из '+progress.total+' принято');
  let svg=button.querySelector('.rudi-supplement-progress-outline');
  if(!svg){
    const ns='http://www.w3.org/2000/svg';
    svg=document.createElementNS(ns,'svg');
    svg.classList.add('rudi-supplement-progress-outline');
    svg.setAttribute('viewBox','0 0 100 100');
    svg.setAttribute('aria-hidden','true');
    svg.setAttribute('focusable','false');
    for(const className of ['rudi-supplement-progress-track','rudi-supplement-progress-value']){
      const path=document.createElementNS(ns,'path');
      path.classList.add(className);
      path.setAttribute('d',SUPPLEMENT_OUTLINE_PATH);
      path.setAttribute('fill','none');
      svg.appendChild(path);
    }
    button.appendChild(svg);
  }
  svg.hidden=progress.total===0;
  const value=svg.querySelector('.rudi-supplement-progress-value');
  if(value)value.style.strokeDasharray=(SUPPLEMENT_OUTLINE_LENGTH*percent/100)+' '+SUPPLEMENT_OUTLINE_LENGTH;
}
function renderSupplementSummary(){
  const progress=todaySupplementProgress(),percent=progress.total?Math.round(progress.taken/progress.total*100):0;
  renderSupplementProfileOutline(progress);
  if(supplementSummaryNode)supplementSummaryNode.textContent='Сегодня принято: '+progress.taken+' из '+progress.total;
  if(supplementProgressFill)supplementProgressFill.style.width=percent+'%';
  if(supplementPercentNode)supplementPercentNode.textContent=percent+'%';
  updateReminderBadges();
}
function supplementEvidenceLabel(value){
  return value==='strong'?'сильная':value==='moderate'?'умеренная':value==='limited'?'ограниченная':'недостаточная';
}
function renderSupplementDescription(item){
  if(!supplementInfoBody)return;
  supplementInfoBody.replaceChildren();
  const description=String(item?.description||'').trim();
  const guidance=String(item?.intakeGuidance||'').trim();
  if(!description&&!guidance){supplementInfoBody.textContent='Описание пока недоступно.';return}
  const main=document.createElement('p');
  const mainLead=document.createElement('strong');mainLead.textContent='💊 Главное. ';
  const mainText=document.createElement('span');mainText.textContent=description||'Краткая справка пока недоступна.';
  main.append(mainLead,mainText);supplementInfoBody.appendChild(main);
  if(guidance){
    const timing=document.createElement('p');
    const timingLead=document.createElement('strong');timingLead.textContent='⏰ Когда принимать. ';
    const timingText=document.createElement('em');timingText.textContent=guidance;
    timing.append(timingLead,timingText);supplementInfoBody.appendChild(timing);
  }
  const evidence=document.createElement('p');
  const evidenceLead=document.createElement('strong');evidenceLead.textContent='📚 Доказательность. ';
  const evidenceText=document.createElement('em');evidenceText.textContent='Уровень: '+supplementEvidenceLabel(String(item?.evidenceLevel||''));
  evidence.append(evidenceLead,evidenceText);supplementInfoBody.appendChild(evidence);
  if(Array.isArray(item?.ingredients)&&item.ingredients.length){
    const ingredients=document.createElement('p');
    const ingredientsLead=document.createElement('strong');ingredientsLead.textContent='🧪 Активные вещества. ';
    const ingredientsText=document.createElement('span');ingredientsText.textContent=item.ingredients.join(', ');
    ingredients.append(ingredientsLead,ingredientsText);supplementInfoBody.appendChild(ingredients);
  }
}
function ensureSupplementInfoModal(){
  if(supplementInfoModal)return supplementInfoModal;
  supplementInfoModal=document.createElement('div');supplementInfoModal.className='habit-info-modal supplement-info-modal';supplementInfoModal.hidden=true; supplementInfoModal.setAttribute('role','presentation');
  const backdrop=document.createElement('button');backdrop.type='button';backdrop.className='habit-info-modal-backdrop';backdrop.setAttribute('aria-label','Закрыть описание');
  const dialog=document.createElement('section');dialog.className='habit-info-modal-dialog';dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-labelledby','supplementInfoModalTitle');
  supplementInfoClose=document.createElement('button');supplementInfoClose.type='button';supplementInfoClose.className='habit-info-modal-close';supplementInfoClose.setAttribute('aria-label','Закрыть');supplementInfoClose.textContent='×';
  supplementInfoTitle=document.createElement('strong');supplementInfoTitle.id='supplementInfoModalTitle';supplementInfoTitle.className='habit-info-modal-title';
  supplementInfoBody=document.createElement('div');supplementInfoBody.className='habit-info-modal-copy';
  dialog.append(supplementInfoClose,supplementInfoTitle,supplementInfoBody);supplementInfoModal.append(backdrop,dialog);document.body.appendChild(supplementInfoModal);
  const closeInfo=()=>{supplementInfoModal.hidden=true;document.body.classList.remove('habit-info-modal-open')};
  backdrop.addEventListener('click',closeInfo);supplementInfoClose.addEventListener('click',closeInfo);
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!supplementInfoModal.hidden)closeInfo()});
  return supplementInfoModal;
}
async function openSupplementInfo(item){
  ensureSupplementInfoModal();
  supplementInfoTitle.textContent=String(item?.name||'БАД');
  supplementInfoBody.textContent='Загружаю описание…';
  supplementInfoModal.hidden=false;document.body.classList.add('habit-info-modal-open');
  let current=item;
  if(!current?.description||!current?.intakeGuidance||/невозможно.{0,50}рассматривать.{0,30}БАД/i.test(current.description)){
    try{
      const data=await request('describe',{id:item.id});
      if(data?.item){
        current=data.item;
        const index=items.findIndex(row=>row.id===current.id);
        if(index>=0)items[index]=current;
      }
    }catch(error){
      console.warn('RUDI_SUPPLEMENT_INFO_WARN',String(error?.message||error));
    }
  }
  supplementInfoTitle.textContent=String(current?.name||item?.name||'БАД');
  renderSupplementDescription(current);
}
async function enrichExistingSupplementGuidance(){
  if(guidanceEnrichmentPromise)return guidanceEnrichmentPromise;
  const pending=items.filter(item=>item?.description&&!item?.intakeGuidance).map(item=>String(item.id||'')).filter(Boolean);
  if(!pending.length)return null;
  guidanceEnrichmentPromise=(async()=>{
    for(const id of pending){
      try{
        const data=await request('describe',{id});
        const index=items.findIndex(row=>row.id===id);
        if(index>=0&&data?.item)items[index]=data.item;
      }catch(error){
        console.warn('RUDI_SUPPLEMENT_GUIDANCE_ENRICH_WARN',id,String(error?.message||error));
      }
    }
    render();
  })().finally(()=>{guidanceEnrichmentPromise=null});
  return guidanceEnrichmentPromise;
}
function applyCollapse(){
  if(!tile)return;
  tile.classList.remove('is-collapsed');
  updateReminderBadges();
}
function applyPosition(){}
function render(){
  if(window.RudiSupplementCourse)items=items.map(item=>window.RudiSupplementCourse.apply(item));
  if(!list)return;
  renderSupplementSummary();
  list.replaceChildren();
  if(!items.length){
    const empty=document.createElement('div');empty.className='personal-supplements-empty';empty.textContent='Пока ничего не добавлено.';list.appendChild(empty);document.dispatchEvent(new CustomEvent('rudi:supplements-render'));return;
  }
  for(let item of items){
    const card=document.createElement('article');card.className='supplement-card';card.dataset.id=item.id;
    const top=document.createElement('div');top.className='supplement-card-top';
    const name=document.createElement('div');name.className='supplement-card-name';const emoji=document.createElement('span');emoji.className='supplement-card-emoji';emoji.textContent=emojiForSupplement(item.name);const label=document.createElement('span');label.textContent=item.name;name.append(emoji,label);
    const info=document.createElement('button');info.type='button';info.className='supplement-info-button';info.setAttribute('aria-label','Информация о '+item.name);info.title='Описание';info.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.25"/><path d="M12 10.8v5.1"/><circle class="is-dot" cx="12" cy="7.7" r=".85"/></svg>';
    const topActions=document.createElement('div');topActions.className='supplement-card-top-actions';topActions.append(info);top.append(name,topActions);
    card.append(top);
    info.addEventListener('click',event=>{event.stopPropagation();openSupplementInfo(item)});
    list.appendChild(card);
  }
  document.dispatchEvent(new CustomEvent('rudi:supplements-render'));
}
function showActionUndo(message,undo){
  if(typeof undo!=='function')return;
  let bar=document.getElementById('personalSupplementsUndo');
  if(!bar){bar=document.createElement('div');bar.id='personalSupplementsUndo';bar.className='personal-supplements-undo';document.body.appendChild(bar)}
  clearTimeout(undoTimer);bar.replaceChildren();
  const text=document.createElement('span');text.textContent=String(message||'Изменение сохранено');
  const button=document.createElement('button');button.type='button';button.textContent='Отменить';
  button.addEventListener('click',async()=>{
    button.disabled=true;
    try{await undo();bar.classList.remove('is-visible')}
    catch(error){button.disabled=false;setStatus(errorText(error),true)}
  });
  bar.append(text,button);bar.classList.add('is-visible');
  undoTimer=setTimeout(()=>bar.classList.remove('is-visible'),6000);
}
function showUndo(removed){
  if(!removed)return;
  showActionUndo('БАД удалён',async()=>{
    const data=await request('restore',{item:removed});
    items=data.items||[];
    render();
  });
}
function setupDrag(handle){
  let dragging=false,startY=0;
  handle.addEventListener('pointerdown',(event)=>{
    if(!overlay||overlay.hidden)return;
    dragging=true;startY=event.clientY;handle.setPointerCapture?.(event.pointerId);tile.classList.add('is-dragging');document.body.classList.add('personal-supplement-dragging');event.preventDefault();
  });
  handle.addEventListener('pointermove',(event)=>{
    if(!dragging)return;
    const rect=summary.getBoundingClientRect();
    if(event.clientY<rect.top+rect.height/2)summary.parentElement.insertBefore(trackerGroup,summary);
    else summary.parentElement.insertBefore(trackerGroup,summary.nextSibling);
  });
  const finish=(event)=>{
    if(!dragging)return;dragging=false;tile.classList.remove('is-dragging');document.body.classList.remove('personal-supplement-dragging');
    const position=trackerGroup.nextElementSibling===summary?'top':'bottom';writePrefs({position});
    try{handle.releasePointerCapture?.(event.pointerId)}catch{}
  };
  handle.addEventListener('pointerup',finish);handle.addEventListener('pointercancel',finish);
}
function setupEdgeSwipeBack(){
  if(!overlay||overlay.dataset.edgeSwipeBound==='1')return;
  overlay.dataset.edgeSwipeBound='1';
  let tracking=false,startX=0,startY=0,lastX=0,lastY=0;
  const reset=()=>{tracking=false;startX=0;startY=0;lastX=0;lastY=0};
  overlay.addEventListener('pointerdown',event=>{
    if(overlay.hidden||document.body.classList.contains('supplement-editor-open'))return;
    if(event.pointerType==='mouse'&&event.button!==0)return;
    if(event.clientX>32)return;
    tracking=true;startX=lastX=event.clientX;startY=lastY=event.clientY;
  },{passive:true});
  overlay.addEventListener('pointermove',event=>{
    if(!tracking)return;
    lastX=event.clientX;lastY=event.clientY;
    const dx=lastX-startX,dy=Math.abs(lastY-startY);
    if(dx<0||dy>42&&dy>Math.abs(dx)*0.8)reset();
  },{passive:true});
  overlay.addEventListener('pointerup',event=>{
    if(!tracking)return;
    lastX=event.clientX;lastY=event.clientY;
    const dx=lastX-startX,dy=Math.abs(lastY-startY);
    const shouldClose=dx>=70&&dx>=dy*1.35;
    reset();
    if(shouldClose)close();
  },{passive:true});
  overlay.addEventListener('pointercancel',reset,{passive:true});
}
function build(){
  if(overlay)return overlay;
  overlay=document.createElement('section');overlay.id='personalProfilePage';overlay.className='personal-profile-page';overlay.hidden=true;overlay.setAttribute('aria-label','Личная страница');
  const bar=document.createElement('header');bar.className='personal-profile-bar';
  const back=document.createElement('button');back.type='button';back.className='personal-profile-back';back.setAttribute('aria-label','Назад');back.textContent='‹';
  const title=document.createElement('div');title.className='personal-profile-title';title.textContent='Личная страница';
  const spacer=document.createElement('span');spacer.className='personal-profile-spacer';bar.append(back,title,spacer);
  const content=document.createElement('div');content.className='personal-profile-content';
  summary=document.createElement('article');summary.className='personal-summary-card';
  const summaryName=document.createElement('div');summaryName.id='personalProfileName';summaryName.className='personal-summary-name';
  summaryMeta=document.createElement('div');summaryMeta.className='personal-summary-text';summaryMeta.textContent='Твоя личная страница в РуДи';
  recommendationWrap=document.createElement('div');recommendationWrap.className='personal-daily-recommendation';
  const recommendationLabel=document.createElement('div');recommendationLabel.className='personal-daily-recommendation-label';recommendationLabel.textContent='Рекомендация дня';
  recommendationNode=document.createElement('div');recommendationNode.className='personal-daily-recommendation-text';recommendationNode.textContent='Загружаю…';
  recommendationToggle=document.createElement('button');recommendationToggle.type='button';recommendationToggle.className='personal-daily-recommendation-toggle';recommendationToggle.textContent='Показать полностью';recommendationToggle.hidden=true;
  recommendationToggle.addEventListener('click',()=>{const expanded=recommendationWrap.classList.toggle('is-expanded');recommendationToggle.textContent=expanded?'Свернуть':'Показать полностью'});
  recommendationWrap.append(recommendationLabel,recommendationNode,recommendationToggle);summary.append(summaryName,summaryMeta,recommendationWrap);

  const habitCalendar=document.createElement('div');habitCalendar.className='personal-habits-calendar';
  habitDateStrip=document.createElement('div');habitDateStrip.className='personal-habits-date-strip';
  const habitCalendarPicker=document.createElement('label');habitCalendarPicker.className='personal-habits-calendar-picker';habitCalendarPicker.setAttribute('aria-label','Выбрать прошлую дату');habitCalendarPicker.title='Выбрать прошлую дату';habitCalendarPicker.innerHTML='<span aria-hidden="true">📅</span>';
  habitDateInput=document.createElement('input');habitDateInput.type='date';habitDateInput.className='personal-habits-date-input';habitCalendarPicker.appendChild(habitDateInput);
  habitCalendar.append(habitDateStrip,habitCalendarPicker);

  const homeToolsHost=document.getElementById('homeTileHost')||document.querySelector('.shell');
  habitYesterdayQuote=document.getElementById('habitYesterdayQuote');
  habitTile=document.getElementById('habitHomeTile');
  if(!habitTile){habitTile=document.createElement('section');habitTile.id='habitHomeTile';habitTile.className='personal-habits-tile home-tools-tile';habitTile.dataset.appTabSection='habits';habitTile.hidden=true;homeToolsHost?.appendChild(habitTile)}
  const habitHead=document.createElement('div');habitHead.className='personal-habits-head';
  const habitLead=document.createElement('div');habitLead.className='personal-home-tile-lead';
  const habitIcon=document.createElement('span');habitIcon.className='personal-home-tile-icon is-habit';habitIcon.textContent='🌱';habitReminderBadge=document.getElementById('habitProfileBadge');
  const habitTitleWrap=document.createElement('div');habitTitleWrap.className='personal-habits-title-wrap';
  const habitHeading=document.createElement('h2');habitHeading.textContent='Трекер привычек';
  habitProgressText=document.createElement('div');habitProgressText.className='personal-habits-progress-text';habitProgressText.textContent='Загружаю…';
  setTimeout(()=>{if(habitProgressText?.textContent==='Загружаю…')
    showHabitLoadFailure('Загрузка не завершилась. Проверь соединение или повтори запрос.')},14500);
  habitTitleWrap.append(habitHeading,habitProgressText);habitLead.append(habitIcon,habitTitleWrap);
  const habitHeadActions=document.createElement('div');habitHeadActions.className='personal-habits-head-actions';
  habitInfoButton=document.createElement('button');habitInfoButton.type='button';habitInfoButton.className='personal-habits-info';habitInfoButton.textContent='ⓘ';habitInfoButton.setAttribute('aria-label','Как работают звёзды за привычки');
  habitHeadActions.append(habitInfoButton);habitHead.append(habitLead,habitHeadActions);
  habitInfoModal=document.createElement('div');habitInfoModal.className='habit-info-modal';habitInfoModal.hidden=true;habitInfoModal.setAttribute('role','presentation');
  const habitInfoBackdrop=document.createElement('button');habitInfoBackdrop.type='button';habitInfoBackdrop.className='habit-info-modal-backdrop';habitInfoBackdrop.setAttribute('aria-label','Закрыть информацию');
  const habitInfoDialog=document.createElement('section');habitInfoDialog.className='habit-info-modal-dialog';habitInfoDialog.setAttribute('role','dialog');habitInfoDialog.setAttribute('aria-modal','true');habitInfoDialog.setAttribute('aria-labelledby','habitInfoModalTitle');
  habitInfoClose=document.createElement('button');habitInfoClose.type='button';habitInfoClose.className='habit-info-modal-close';habitInfoClose.setAttribute('aria-label','Закрыть');habitInfoClose.textContent='×';
  const habitInfoTitle=document.createElement('strong');habitInfoTitle.id='habitInfoModalTitle';habitInfoTitle.className='habit-info-modal-title';habitInfoTitle.textContent='Как работают звёзды';
  habitInfoPanel=document.createElement('div');habitInfoPanel.className='habit-info-modal-copy';
  const habitFemale=actor==='Диана';habitInfoPanel.innerHTML='<p><b>Здесь всё просто.</b></p><p>Первые <b>3 привычки</b> дают или забирают звёзды.</p><p>🟢 '+(habitFemale?'Сделала':'Сделал')+' привычку → получишь <b>+0,1 ⭐</b>.<br>🔴 '+(habitFemale?'Не сделала':'Не сделал')+' → снимется <b>−2 ⭐</b>.</p><p>Кнопку <b>«Выполнено»</b> за сегодня можно нажать после <b>20:00 МСК</b>. Само начисление звёзд от времени не зависит.</p><p>Если до конца дня не выбрать статус у бонусной привычки, снимется <b>−2 ⭐</b>.</p><p>🔥 Если одна привычка выполнена <b>21 день подряд без единого штрафа</b>, начисляется <b>+5 ⭐</b>. За одну непрерывную серию бонус выдаётся один раз. После срыва новая серия может заработать новый бонус.</p><p>Остальные привычки можно просто отмечать. За них обычные ежедневные звёзды не добавляются и не снимаются, но бонус за 21 день действует для любой привычки.</p><p>Если случайно '+(habitFemale?'нажала':'нажал')+' <b>«Выполнено»</b> или <b>«Не выполнено»</b>, у тебя есть <b>5 секунд</b>, чтобы нажать <b>«Отменить»</b>.</p><p>За прошлые дни звёзды не меняются. Если нажмёшь кнопку несколько раз, звёзды дважды не начислятся и не спишутся.</p>';
  habitInfoDialog.append(habitInfoClose,habitInfoTitle,habitInfoPanel);habitInfoModal.append(habitInfoBackdrop,habitInfoDialog);document.body.appendChild(habitInfoModal);
  const habitBody=document.createElement('div');habitBody.className='personal-habits-body';
  const habitProgressRow=document.createElement('div');habitProgressRow.className='personal-habits-progress-row';
  const habitProgress=document.createElement('div');habitProgress.className='personal-habits-progress';
  habitProgressFill=document.createElement('span');habitProgressFill.className='personal-habits-progress-fill';habitProgress.append(habitProgressFill);
  habitPercentNode=document.createElement('span');habitPercentNode.className='personal-habits-percent';habitPercentNode.textContent='0%';
  habitProgressRow.append(habitProgress,habitPercentNode);
  habitList=document.createElement('div');habitList.className='personal-habits-list';
  habitStatusNode=document.createElement('div');habitStatusNode.className='personal-habits-status';habitStatusNode.hidden=true;
  habitAddButton=document.createElement('button');habitAddButton.type='button';habitAddButton.className='personal-habits-add';habitAddButton.textContent='+ Добавить привычку';
  habitForm=document.createElement('form');habitForm.className='personal-habits-form';habitForm.hidden=true;
  habitInput=document.createElement('input');habitInput.type='text';habitInput.maxLength=80;habitInput.autocomplete='off';habitInput.placeholder='Например: Читать 20 минут';
  habitPurposeInput=document.createElement('input');habitPurposeInput.type='text';habitPurposeInput.maxLength=180;habitPurposeInput.autocomplete='off';habitPurposeInput.placeholder='Зачем тебе эта привычка?';
  const habitFormActions=document.createElement('div');habitFormActions.className='personal-habits-form-actions';
  const habitCancel=document.createElement('button');habitCancel.type='button';habitCancel.className='personal-habits-cancel';habitCancel.textContent='Отмена';
  const habitSave=document.createElement('button');habitSave.type='submit';habitSave.className='personal-habits-save';habitSave.textContent='Добавить';
  habitFormActions.append(habitCancel,habitSave);habitForm.append(habitInput,habitPurposeInput,habitFormActions);
  habitBody.append(habitList,habitStatusNode,habitAddButton,habitForm);habitTile.append(habitHead,habitProgressRow,habitCalendar,habitBody);

  tile=document.getElementById('supplementsHomeTile');
  if(!tile){tile=document.createElement('section');tile.id='supplementsHomeTile';tile.className='personal-supplements-tile home-tools-tile';tile.dataset.appTabSection='supplements';tile.hidden=true;homeToolsHost?.appendChild(tile)}
  const head=document.createElement('div');head.className='personal-supplements-head';
  const supplementLead=document.createElement('div');supplementLead.className='personal-home-tile-lead';
  const supplementIcon=document.createElement('span');supplementIcon.className='personal-home-tile-icon is-supplement';supplementIcon.textContent='💊';supplementReminderBadge=document.getElementById('supplementProfileBadge');
  const supplementTitleWrap=document.createElement('div');supplementTitleWrap.className='personal-supplements-title-wrap';
  const heading=document.createElement('h2');heading.textContent='БАДы и витамины';
  supplementSummaryNode=document.createElement('div');supplementSummaryNode.className='personal-supplements-summary';supplementSummaryNode.textContent='Сегодня принято: 0 из 0';
  supplementTitleWrap.append(heading,supplementSummaryNode);supplementLead.append(supplementIcon,supplementTitleWrap);
  head.append(supplementLead);
  const supplementProgressRow=document.createElement('div');supplementProgressRow.className='personal-supplements-progress-row';
  const supplementProgress=document.createElement('div');supplementProgress.className='personal-supplements-progress';
  supplementProgressFill=document.createElement('span');supplementProgressFill.className='personal-supplements-progress-fill';supplementProgress.append(supplementProgressFill);
  supplementPercentNode=document.createElement('span');supplementPercentNode.className='personal-supplements-percent';supplementPercentNode.textContent='0%';
  supplementProgressRow.append(supplementProgress,supplementPercentNode);
  const body=document.createElement('div');body.className='personal-supplements-body';
  const form=document.createElement('form');form.className='personal-supplements-form';
  const input=document.createElement('input');input.type='text';input.maxLength=120;input.placeholder='Название БАДа';input.autocomplete='off';
  const add=document.createElement('button');add.type='submit';add.textContent='Добавить';form.append(input,add);
  statusNode=document.createElement('div');statusNode.className='personal-supplements-status';statusNode.hidden=true;
  const offlineStatus=document.createElement('div');offlineStatus.id='supplementOfflineSync';offlineStatus.className='personal-supplements-status';offlineStatus.hidden=true;
  list=document.createElement('div');list.className='personal-supplements-list';
  body.append(form,statusNode,offlineStatus,list);tile.append(head,supplementProgressRow,body);
  const movedNotice=document.createElement('article');movedNotice.className='personal-tools-moved-notice';movedNotice.innerHTML='<strong>Трекер привычек и БАДы открываются из твоего блока на главной</strong>';
  content.append(summary,movedNotice);overlay.append(bar,content);document.body.appendChild(overlay);
  back.addEventListener('click',close);
  habitInfoButton.setAttribute('aria-controls','habitInfoModalTitle');
  const setHabitInfoOpen=(open)=>{
    habitInfoModal.hidden=!open;
    document.body.classList.toggle('habit-info-modal-open',open);
    habitInfoButton.classList.toggle('is-active',open);
    habitInfoButton.setAttribute('aria-expanded',String(open));
    if(open)requestAnimationFrame(()=>habitInfoClose.focus({preventScroll:true}));
    else requestAnimationFrame(()=>habitInfoButton.focus({preventScroll:true}));
  };
  habitInfoButton.addEventListener('click',()=>setHabitInfoOpen(true));
  habitInfoClose.addEventListener('click',()=>setHabitInfoOpen(false));
  habitInfoBackdrop.addEventListener('click',()=>setHabitInfoOpen(false));
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!habitInfoModal.hidden)setHabitInfoOpen(false)});
  const interactiveTap=(target,root)=>{
    if(!(target instanceof Element))return true;
    if(window.getSelection?.()?.toString?.().trim())return true;
    const hit=target.closest('button,a,input,select,textarea,label,[role="button"],[role="link"],[contenteditable="true"],[data-action],[onclick],.score-sticker,.profile-score-sticker,[data-score-actor]');
    return Boolean(hit&&root.contains(hit));
  };
  const commitHabitCalendarDate=()=>{
    const value=String(habitDateInput.value||'').trim();
    if(!value||value===habitDateInputLastValue&&value===habitSelectedDate)return;
    habitDateInputLastValue=value;
    loadHabitsForDate(value);
  };
  habitDateInput.addEventListener('input',commitHabitCalendarDate);
  habitDateInput.addEventListener('change',commitHabitCalendarDate);
  habitDateInput.addEventListener('blur',commitHabitCalendarDate);
  habitAddButton.addEventListener('click',()=>{habitAddButton.hidden=true;habitForm.hidden=false;habitInput.value='';habitPurposeInput.value='';requestAnimationFrame(()=>habitInput.focus({preventScroll:true}))});
  habitCancel.addEventListener('click',()=>{habitForm.hidden=true;habitAddButton.hidden=false;habitInput.value='';habitPurposeInput.value='';setHabitStatus('')});
  habitForm.addEventListener('submit',async(event)=>{
    event.preventDefault();const name=habitInput.value.trim(),purpose=habitPurposeInput.value.trim();if(!name||!purpose||habitSave.disabled){if(name&&!purpose){setHabitStatus('Напиши, зачем тебе эта привычка.',true);habitPurposeInput.focus({preventScroll:true})}return}
    habitSave.disabled=true;habitInput.disabled=true;habitPurposeInput.disabled=true;habitCancel.disabled=true;setHabitStatus('');
    try{applyHabitView(await habitRequest('add',{name,purpose,date:habitSelectedDate||habitState.today}));habitInput.value='';habitPurposeInput.value='';habitForm.hidden=true;habitAddButton.hidden=false}
    catch(error){const code=String(error?.message||error);setHabitStatus(code==='habit-duplicate'?'Такая привычка уже есть.':code==='habit-purpose-required'?'Напиши, зачем тебе эта привычка.':'Не удалось добавить привычку.',true)}
    finally{habitSave.disabled=false;habitInput.disabled=false;habitPurposeInput.disabled=false;habitCancel.disabled=false}
  });
  form.addEventListener('submit',async(event)=>{
    event.preventDefault();
    const name=input.value.trim();
    if(!name||add.disabled)return;
    let success=false;
    add.disabled=true;input.disabled=true;setStatus('');
    add.classList.remove('is-success');add.classList.add('is-loading');add.textContent='Добавляю…';
    try{
      const data=await request('add',{name});
      items=data.items||[];input.value='';render();success=true;
      add.classList.remove('is-loading');add.classList.add('is-success');add.textContent='✓ Добавлено';
    }catch(error){
      console.error('RUDI_SUPPLEMENT_ADD_UI_ERROR',error);
      setStatus(errorText(error),true);
    }finally{
      input.disabled=false;
      if(success){
        setTimeout(()=>{add.disabled=false;add.classList.remove('is-success');add.textContent='Добавить';input.focus({preventScroll:true})},650);
      }else{
        add.disabled=false;add.classList.remove('is-loading','is-success');add.textContent='Добавить';
      }
    }
  });
  applyCollapse(false);applyHabitCollapse();startReminderBadgeClock();updateReminderBadges();document.dispatchEvent(new CustomEvent('rudi:home-tiles-ready'));setupEdgeSwipeBack();return overlay;
}
async function loadHomeTools({force=false}={}){
  const nextActor=String(document.body.dataset.rudiActor||'').trim();
  if(!['Рустам','Диана'].includes(nextActor)){
    if(habitProgressText)showHabitLoadFailure('Дождись входа в RUDI и повтори загрузку.');
    return;
  }
  if(!force&&homeToolsLoadedActor===nextActor&&Date.now()-homeToolsLoadedAt<HOME_TOOLS_STALE_MS)return;
  if(!force&&homeToolsLoadPromise&&homeToolsRequestActor===nextActor)return homeToolsLoadPromise;
  const changedActor=actor!==nextActor;
  actor=nextActor;
  if(changedActor){
    clearReadCache(supplementReadCache);clearReadCache(habitReadCache);
    homeToolsLoadedActor='';homeToolsLoadedAt=0;habitArchiveExpanded=false;habitExpandedId='';habitHistory={};habitState={...habitState,calendarHistory:{}};
  }
  try{build()}catch(error){
    console.error('RUDI_HOME_TOOLS_BUILD_ERROR',String(error?.stack||error));
    showHabitLoadFailure('Не удалось открыть трекер. Повтори попытку.');
    return;
  }
  if(changedActor){applyCollapse(false);habitState={...habitState,collapsed:false}}
  setStatus('Загружаю…');setHabitStatus('');
  if(habitProgressText)habitProgressText.textContent='Загружаю…';
  const token=++homeToolsLoadSequence;
  homeToolsRequestActor=nextActor;
  let supplementOk=false,habitOk=false;
  const supplementsJob=Promise.resolve().then(()=>request('list',{}, {force})).then(data=>{
    if(token!==homeToolsLoadSequence||actor!==nextActor)return;
    items=Array.isArray(data.items)?data.items:[];profile=data.profile||null;
    renderProfileMeta();render();setStatus(window.rudiOfflineContent?.isOffline?.()?'Офлайн · локальная копия':'');supplementOk=true;
    void enrichExistingSupplementGuidance();
  }).catch(error=>{
    if(token!==homeToolsLoadSequence||actor!==nextActor)return;
    console.error('RUDI_SUPPLEMENTS_HOME_LOAD_ERROR',String(error?.message||error));
    setStatus(errorText(error),true);
  });
  const habitsJob=Promise.resolve().then(()=>habitRequest('list',{}, {force})).then(data=>{
    if(token!==homeToolsLoadSequence||actor!==nextActor)return;
    habitSelectedDate=String(data?.date||data?.today||'');
    applyHabitView(data);habitOk=true;
  }).catch(error=>{
    if(token!==homeToolsLoadSequence||actor!==nextActor)return;
    console.error('RUDI_HABITS_HOME_LOAD_ERROR',String(error?.message||error));
    const backup=lastHabitSnapshot();
    if(backup){
      habitSelectedDate=String(backup.data.date||backup.data.today||'');
      applyHabitView(backup.data);
      setHabitStatus('Нет свежих данных. Показана сохранённая копия. Повтори загрузку позже.',true);
    }else{
      const reason=String(error?.message||error);
      const message=/rudi-session|telegram-auth|access-denied/i.test(reason)
        ?'Сессия истекла или вход не подтверждён. Вернись на главный экран и войди снова.'
        :reason==='rudi-read-timeout'?'Сервер не ответил за 10 секунд. Повтори загрузку.'
        :'Ошибка соединения с сервером привычек. Попробуй ещё раз.';
      showHabitLoadFailure(message);
    }
  });
  const flight=Promise.allSettled([habitsJob,supplementsJob]).then(()=>{
    if(token!==homeToolsLoadSequence||actor!==nextActor)return;
    if(habitOk&&supplementOk){homeToolsLoadedActor=nextActor;homeToolsLoadedAt=Date.now()}
    else{homeToolsLoadedActor='';homeToolsLoadedAt=0}
  }).finally(()=>{if(homeToolsLoadPromise===flight)homeToolsLoadPromise=null});
  homeToolsLoadPromise=flight;
  return flight;
}
async function open(){return loadHomeTools()}
function close(){}
function bindName(){
  const name=document.getElementById('displayName');
  if(name)name.classList.remove('personal-profile-name-link');
  const update=()=>{const who=String(document.body.dataset.rudiActor||'').trim();
    if(who)void loadHomeTools().catch(error=>{console.error('RUDI_HABIT_LOAD_UNHANDLED',error);showHabitLoadFailure('Ошибка загрузки. Попробуй ещё раз.')})};
  update();new MutationObserver(update).observe(document.body,{attributes:true,attributeFilter:['data-rudi-actor']});
  window.addEventListener('pageshow',update);
  window.addEventListener('rudi:app-tab-change',()=>{if(document.body.dataset.appTab==='habits')update()});
}
window.addEventListener('rudi-content-operation-synced',event=>{
 if(event.detail?.actor!==actor||event.detail?.area!=='supplements')return;
 void window.rudiOfflineContent.pending('wellness').then(async rows=>{
  if(rows.some(row=>row.data?.area==='supplements'))return;
  clearReadCache(supplementReadCache);
  await loadHomeTools({force:true});
 });
});
window.addEventListener('rudi-content-network-recovered',()=>{
 if(document.body?.dataset?.appTab==='supplements')void loadHomeTools({force:true});
});
async function calendarHabitList(date,expectedActor){
 if(actor!==expectedActor)await loadHomeTools({force:false});
 if(actor!==expectedActor||document.body.dataset.rudiActor!==expectedActor)throw Error('habit-actor-changed');
 try{return await habitRequest('list',{date},{force:true})}catch(error){
  const saved=lastHabitSnapshot()?.data;
  const view=date===saved?.today?saved:saved?.history?.[date];
  if(!view)throw error;
  return {...view,ok:true,actor:expectedActor,offlineSnapshot:true,today:saved.today,date};
 }
}
async function calendarHabitStatus(date,id,status,expectedActor){
 if(actor!==expectedActor||document.body.dataset.rudiActor!==expectedActor)throw Error('habit-actor-changed');
 const data=await habitRequest('status',{date,id,status});
 if(actor!==expectedActor||document.body.dataset.rudiActor!==expectedActor)throw Error('habit-actor-changed');
 habitOptimisticStatuses.set(habitOptimisticKey(date,id),status);
 if(habitSelectedDate===date)applyHabitView(data);
 else if(date===data.today){habitTodayReminder={today:data.today,habits:data.habits||[],statuses:{...(data.statuses||{})}};updateReminderBadges()}
 if(date===data.today)persistHabitSnapshot({...data,history:lastHabitSnapshot()?.data?.history||{}});
 return data;
}
window.RudiSupplementApp={
  request,
  calendarHabitList,
  calendarHabitStatus,
  getActor:()=>actor,
  getItems:()=>items,
  getLuluHabitSummary:()=>({date:habitTodayReminder.today,total:habitTodayReminder.habits.length,
    done:habitTodayReminder.habits.filter(habit=>habitTodayReminder.statuses?.[habit.id]==='done').length}),
  setItems:(next)=>{items=Array.isArray(next)?next:items;render()},
  render,
  setStatus,
  open,
  close,
  emojiForSupplement,
  showUndo,
  showActionUndo,
  loadHomeTools,
  refresh:()=>loadHomeTools({force:true}),
};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',bindName,{once:true});else bindName();
})();