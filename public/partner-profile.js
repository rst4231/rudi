/* Reuse the live partner card and its existing data, without duplicating IDs or requests. */
(()=>{'use strict';
 let active=null;
 const bindings=new WeakMap();
 const actorBindings=new Map();
 function selectPartnerPlans(actor,data={},now=new Date()){
  const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now).map(p=>[p.type,p.value]));
  const today=p.year+'-'+p.month+'-'+p.day,clock=Number(p.hour)*60+Number(p.minute),valid=d=>/^\d{4}-\d{2}-\d{2}$/.test(String(d||''))&&!Number.isNaN(Date.parse(d+'T12:00:00Z'));
  let dayOff=null;
  if(actor==='Рустам')for(let i=0;i<8;i++){const date=new Date(today+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+i);if([0,6].includes(date.getUTCDay())){dayOff=date.toISOString().slice(0,10);break}}
  else if(data.work?.configured)dayOff=(data.work.days||[]).filter(d=>valid(d.date)&&d.date>=today&&d.working===false).sort((a,b)=>a.date.localeCompare(b.date))[0]?.date||null;
  const events=[];
  for(const day of data.shared?.days||[]){
   if(!valid(day.date)||day.date<today)continue;
   for(const event of day.events||[]){
    const assigned=String(event.assignee||'').trim();
    if(event.completed||event.personal||event.privateLocal||event.assigned!==false&&assigned&&!['Вместе','вместе'].includes(assigned))continue;
    const time=String(event.startTime||''),end=String(event.endTime||time),m=end.match(/^(\d{1,2}):(\d{2})$/);
    if(day.date===today&&!event.allDay&&m&&Number(m[1])*60+Number(m[2])<clock)continue;
    events.push({title:String(event.title||'Совместное дело'),date:day.date,time:event.allDay?'':time});
   }
  }
  events.sort((a,b)=>(a.date+' '+(a.time||'00:00')).localeCompare(b.date+' '+(b.time||'00:00')));
  return {dayOff,dayOffToday:dayOff===today,dayOffTomorrow:!!dayOff&&Date.parse(dayOff+'T12:00:00Z')-Date.parse(today+'T12:00:00Z')===86400000,event:events[0]||null};
 }
 function partnerCalendarMonth(now=new Date(),offset=0){
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now).map(p=>[p.type,p.value]));
  const today=parts.year+'-'+parts.month+'-'+parts.day;
  const first=new Date(Date.UTC(+parts.year,+parts.month-1+offset,1));
  return {today,month:first.toISOString().slice(0,7)};
 }
 function partnerCalendarDays(actor,data={},month){
  if(!/^(20\d{2}|2100)-(0[1-9]|1[0-2])$/.test(String(month||'')))return [];
  const [year,m]=month.split('-').map(Number),count=new Date(Date.UTC(year,m,0)).getUTCDate();
  const rows=new Map((data.work?.configured&&Array.isArray(data.work.days)?data.work.days:[]).filter(row=>row&&typeof row.date==='string').map(row=>[row.date,row]));
  return Array.from({length:count},(_,index)=>{
   const date=month+'-'+String(index+1).padStart(2,'0'),weekday=new Date(Date.UTC(year,m-1,index+1)).getUTCDay(),row=rows.get(date);
   const working=actor==='Рустам'?![0,6].includes(weekday):typeof row?.working==='boolean'?row.working:null;
   return {date,day:index+1,weekday,working};
  });
 }
 function partnerSelectedDay(data,date){
  const month=(data.calendar||[]).find(m=>m.month===date.slice(0,7));
  const groups={morning:[],day:[],evening:[],untimed:[]};
  const normalize=value=>{const m=/^(\d{1,2}):(\d{2})$/.exec(String(value||''));return m&&+m[1]<24&&+m[2]<60?m[1].padStart(2,'0')+':'+m[2]:''};
  for(const [privateTask,rows] of [[false,month?.sharedTasks],[true,month?.privateTasks]]){
   for(const task of Array.isArray(rows)?rows:[]){
    if(task.date!==date)continue;
    const start=normalize(task.startTime),end=start?normalize(task.endTime):'',hour=start?+start.slice(0,2):-1;
    const group=hour<0?'untimed':hour<12?'morning':hour<18?'day':'evening';
    groups[group].push({title:privateTask?'Личное дело':String(task.title||'Совместное дело'),time:start+(end&&end!==start?'–'+end:''),privateTask,completed:task.completed===true});
   }
  }
  for(const rows of Object.values(groups))rows.sort((a,b)=>a.time.localeCompare(b.time));
  return {groups,sharedAvailable:month?.sharedAvailable===true,privateAvailable:month?.privateAvailable===true};
 }
 function createPartnerPlansCache(actor,loadPlans,{storage=null,key='',clock=()=>Date.now()}={}){
  const ttl=5*60*1000,maxAge=30*60*1000,retry=60*1000;
  let entry=null,pending=null,generation=0,lastAttempt=-Infinity,attemptMonth='';
  const month=()=>partnerCalendarMonth(new Date(clock())).month;
  const valid=e=>e&&e.month===month()&&Number.isFinite(e.at)&&clock()>=e.at&&clock()-e.at<maxAge&&Array.isArray(e.data?.calendar);
  const complete=data=>{
   const current=month(),next=partnerCalendarMonth(new Date(clock()),1).month;
   return data?.work?.available!==false&&[current,next].every(m=>data?.calendar?.some(r=>r.month===m&&r.sharedAvailable===true&&r.privateAvailable===true));
  };
  const safeData=data=>{
   const safeTime=row=>({date:row.date,startTime:row.startTime||'',endTime:row.endTime||'',completed:row.completed===true});
   const calendar=(Array.isArray(data?.calendar)?data.calendar:[]).map(m=>({month:m.month,privateAvailable:m.privateAvailable===true,sharedAvailable:m.sharedAvailable===true,privateTasks:(m.privateTasks||[]).map(safeTime),sharedTasks:(m.sharedTasks||[]).map(row=>({...safeTime(row),title:String(row.title||'Совместное дело'),assigned:!!row.assigned}))}));
   const work=data?.work||{},days=(work.days||[]).map(d=>({date:d.date,working:d.working,events:(d.events||[]).map(row=>({allDay:!!row.allDay,startTime:row.startTime||'',endTime:row.endTime||''}))}));
   const together=new Map();
   for(const m of calendar)for(const task of m.sharedTasks){if(task.assigned)continue;if(!together.has(task.date))together.set(task.date,{date:task.date,events:[]});together.get(task.date).events.push({...task,allDay:!task.startTime})}
   return {calendar,work:{configured:!!work.configured,available:work.available,days,staleMonths:work.staleMonths||[]},shared:{connected:calendar.some(m=>m.sharedAvailable),unavailable:calendar.length!==2||calendar.some(m=>!m.sharedAvailable),days:[...together.values()]}};
  };
  function read(){
   if(!entry&&storage&&key)try{const stored=JSON.parse(storage.getItem(key)||'null');if(valid(stored)&&stored.complete)entry={...stored,data:safeData(stored.data)};else storage.removeItem(key)}catch(_){}
   if(!valid(entry)){entry=null;return null}
   return {...entry,stale:!entry.complete||clock()-entry.at>=ttl};
  }
  function invalidate(){
   generation++;pending=null;entry=null;lastAttempt=-Infinity;attemptMonth='';
   if(storage&&key)try{storage.removeItem(key)}catch(_){}
  }
  function load(){
   const current=month(),cached=read();
   if(cached&&!cached.stale)return Promise.resolve(cached);
   if(pending&&pending.month===current)return pending.promise;
   if(attemptMonth===current&&clock()-lastAttempt<retry)return cached?Promise.resolve(cached):Promise.reject(Error('partner-calendar-retry'));
   attemptMonth=current;lastAttempt=clock();const token=generation;
   const promise=Promise.resolve().then(()=>loadPlans?.()).then(value=>{
    if(token!==generation||current!==month())throw Error('partner-calendar-invalidated');
    const data=safeData(value),ok=complete(data);
    if(!ok&&cached?.complete&&valid(cached))return {...cached,stale:true};
    entry={month:current,at:clock(),complete:ok,data};
    if(ok&&storage&&key)try{storage.setItem(key,JSON.stringify(entry))}catch(_){}
    return {...entry,stale:!ok};
   }).catch(error=>{
    if(token===generation&&valid(cached))return {...cached,stale:true};
    throw error;
   }).finally(()=>{if(pending?.promise===promise)pending=null});
   pending={month:current,promise};return promise;
  }
  return {read,load,invalidate};
 }
 function addPlans(page,actor,plansCache){
  const card=document.createElement('section');card.className='partner-plans';
  card.innerHTML='<h2>Календарь</h2><div class="partner-work-calendar"><div class="partner-calendar-navigation"><button type="button" class="partner-calendar-prev" aria-label="Предыдущий месяц">‹</button><strong class="partner-calendar-month" aria-live="polite"></strong><button type="button" class="partner-calendar-next" aria-label="Следующий месяц">›</button></div><div class="partner-calendar-weekdays" aria-hidden="true"><span>Пн</span><span>Вт</span><span>Ср</span><span>Чт</span><span>Пт</span><span>Сб</span><span>Вс</span></div><div class="partner-calendar-grid" role="group" aria-label="Рабочие и выходные дни партнёра"></div><div class="partner-calendar-legend"><span data-kind="off">Выходные</span><span data-kind="work">Рабочие</span><span data-kind="unknown" hidden>Нет данных</span></div><p class="partner-calendar-status" role="status">Обновляю график…</p></div><div class="partner-calendar-agenda"><h3 class="partner-calendar-selected" aria-live="polite"></h3><p class="partner-calendar-shift" hidden></p><p class="partner-calendar-agenda-status" role="status"></p><div class="partner-calendar-periods"></div></div><div class="partner-plan-row"><span class="partner-plan-icon" aria-hidden="true">♡</span><div><h3>Совместное событие</h3><p class="partner-next-event">Обновляю календарь…</p><small class="partner-event-time"></small></div></div>';
  (page.querySelector('.partner-today')||page.querySelector('.partner-hero')).before(card);
  const event=card.querySelector('.partner-next-event'),time=card.querySelector('.partner-event-time');
  const grid=card.querySelector('.partner-calendar-grid'),monthLabel=card.querySelector('.partner-calendar-month'),prev=card.querySelector('.partner-calendar-prev'),nextMonth=card.querySelector('.partner-calendar-next'),status=card.querySelector('.partner-calendar-status'),unknown=card.querySelector('[data-kind="unknown"]');
  const agenda=card.querySelector('.partner-calendar-periods'),selectedLabel=card.querySelector('.partner-calendar-selected'),agendaStatus=card.querySelector('.partner-calendar-agenda-status'),shift=card.querySelector('.partner-calendar-shift');
  const dateLabel=date=>new Intl.DateTimeFormat('ru-RU',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(date+'T12:00:00Z'));
  let offset=0,data={},loaded=false,failed=false,stale=false,loadedDay='',revision=0,loading=false,selected=partnerCalendarMonth().today;
  let agendaSignature='';
  function renderAgenda(){
   const detail=partnerSelectedDay(data,selected);
   const work=data.work?.days?.find(day=>day.date===selected);
   const ranges=(work?.events||[]).filter(row=>!row.allDay&&/^\d{2}:\d{2}$/.test(row.startTime||'')&&/^\d{2}:\d{2}$/.test(row.endTime||'')).map(row=>row.startTime+'–'+row.endTime);
   const signature=JSON.stringify([selected,detail,ranges,work?.working,loaded,failed,stale]);
   if(signature===agendaSignature)return;
   agendaSignature=signature;
   selectedLabel.textContent=dateLabel(selected);
   shift.textContent=actor==='Диана'&&work?.working===true?(ranges.join(', ')||'Рабочий день'):'';
   shift.hidden=!shift.textContent;
   agendaStatus.textContent=!loaded?'Загружаю дела…':failed||!detail.sharedAvailable&&!detail.privateAvailable?'Не удалось загрузить дела':!detail.sharedAvailable?'Совместный календарь недоступен':!detail.privateAvailable?'Личный календарь недоступен':stale?'Сохранённые данные':'';
   agendaStatus.hidden=!agendaStatus.textContent;
   agenda.replaceChildren();
   for(const [key,label] of [['morning','Утро'],['day','День'],['evening','Вечер'],['untimed','Без времени']]){
    const rows=detail.groups[key];
    if(key==='untimed'&&!rows.length)continue;
    const section=document.createElement('section');section.className='partner-calendar-period';section.dataset.period=key;
    const head=document.createElement('h4');head.textContent=label;section.append(head);
    if(!rows.length){const empty=document.createElement('p');empty.className='partner-calendar-empty';empty.textContent=!loaded?'…':detail.sharedAvailable&&detail.privateAvailable?'—':'Нет доступных дел';if(loaded&&detail.sharedAvailable&&detail.privateAvailable)empty.setAttribute('aria-label','Нет дел');section.append(empty)}
    for(const task of rows){
     const row=document.createElement('div');row.className='partner-calendar-task';if(task.privateTask)row.classList.add('is-private');if(task.completed)row.classList.add('is-completed');
     const name=document.createElement('span');name.textContent=task.title;row.append(name);
     if(task.time){const clock=document.createElement('time');clock.textContent=task.time;row.append(clock)}
     section.append(row);
    }
    agenda.append(section);
   }
  }
  function select(date){
   const changed=selected!==date;
   selected=date;
   for(const cell of grid.querySelectorAll('button[data-date]')){const on=cell.dataset.date===selected;cell.classList.toggle('is-selected',on);cell.setAttribute('aria-pressed',String(on))}
   renderAgenda();
   if(changed)window.RudiMotion?.play(agenda);
  }
  function renderCalendar(){
   const {today,month}=partnerCalendarMonth(new Date(),offset),days=partnerCalendarDays(actor,data,month);
   if(!selected.startsWith(month+'-'))selected=month===today.slice(0,7)?today:month+'-01';
   monthLabel.textContent=new Intl.DateTimeFormat('ru-RU',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(month+'-01T12:00:00Z')).replace(/ г\.$/,'');
   prev.disabled=offset===0;nextMonth.disabled=offset===1;grid.replaceChildren();
   const monthData=(data.calendar||[]).find(row=>row.month===month);
   const busy=new Set([...(monthData?.sharedTasks||[]),...(monthData?.privateTasks||[])].map(row=>row.date));
   const gap=days.length?(days[0].weekday+6)%7:0;
   for(let i=0;i<gap;i++){const blank=document.createElement('span');blank.setAttribute('aria-hidden','true');grid.append(blank)}
   for(const day of days){
    const cell=document.createElement('button'),kind=day.working===true?'work':day.working===false?'off':'unknown';
    cell.type='button';cell.className='partner-calendar-day';cell.dataset.kind=kind;cell.dataset.date=day.date;cell.textContent=String(day.day);
    if(day.date===today){cell.classList.add('is-today');cell.setAttribute('aria-current','date')}
    if(busy.has(day.date))cell.classList.add('has-tasks');
    const label=dateLabel(day.date)+' · '+(kind==='off'?'Выходной':kind==='work'?'Рабочий день':'Нет данных')+(busy.has(day.date)?' · Есть дела':'');cell.title=label;cell.setAttribute('aria-label',label);
    cell.addEventListener('click',()=>select(day.date));grid.append(cell);
   }
   const missing=days.some(day=>day.working===null);
   unknown.hidden=!missing;
   status.textContent=actor==='Рустам'?'График 5/2':!loaded?'Обновляю график…':missing?(failed?'Не удалось обновить график':days.every(day=>day.working===null)?'График на этот месяц недоступен':'Часть графика недоступна'):data.work?.staleMonths?.includes(month)?'Сохранённый график · не удалось обновить':'';
   status.hidden=!status.textContent;select(selected);
  }
  prev.addEventListener('click',()=>{if(offset>0){offset--;renderCalendar();window.RudiMotion?.play(grid);window.RudiMotion?.play(agenda)}});
  nextMonth.addEventListener('click',()=>{if(offset<1){offset++;renderCalendar();window.RudiMotion?.play(grid);window.RudiMotion?.play(agenda)}});
  function renderPlanData(snapshot){
   data=snapshot?.data||{};loaded=true;failed=false;stale=snapshot?.stale===true;renderCalendar();
   const next=selectPartnerPlans(actor,data);
   event.textContent=next.event?.title||(data?.shared?.unavailable?'Не удалось обновить календарь':data?.shared?.connected===false?'Совместный календарь не подключён':'Пока нет совместных событий');
   time.textContent=next.event?[dateLabel(next.event.date),next.event.time].filter(Boolean).join(' · '):'';
  }
  function refresh(dayOnly=false){
   const {today}=partnerCalendarMonth();
   if(dayOnly&&today===loadedDay)return;
   if(loading&&today===loadedDay)return;
   const changedMonth=loadedDay&&today.slice(0,7)!==loadedDay.slice(0,7);
   if(changedMonth){
    offset=0;selected=today;data={};loaded=false;stale=false;
    if(typeof active!=='undefined'&&active?.page===page){renderFinances(page,null,actor);void active.updateFinance?.()}
   }else if(selected===loadedDay)selected=today;
   loadedDay=today;const token=++revision;loading=true;
   const cached=plansCache.read();
   if(cached)renderPlanData(cached);
   else if(!loaded){failed=false;renderCalendar()}
   if(cached&&!cached.stale){loading=false;return}
   plansCache.load().then(snapshot=>{
    if(card.isConnected&&token===revision)renderPlanData(snapshot);
   }).catch(()=>{
    if(!card.isConnected||token!==revision)return;
    if(loaded){stale=true;renderCalendar()}
    else{loaded=true;failed=true;renderCalendar();event.textContent='Не удалось обновить календарь';time.textContent=''}
   }).finally(()=>{if(token===revision)loading=false});
  }
  function invalidatePlans(){plansCache.invalidate();loading=false;revision++;if(card.isConnected&&!page.hidden&&!document.hidden)refresh()}
  refresh();
  if(typeof active!=='undefined'&&active?.page===page){active.refreshPlans=refresh;active.invalidatePlans=invalidatePlans}
  return card;
 }
 function addTaskCounts(page,actor,loadTaskCounts,loadPlans){
  const card=document.createElement('section');card.className='partner-task-counts';
  const dayRow=(key,label)=>'<tr data-task-day="'+key+'"><th scope="row">'+label+'<small class="partner-task-workplace" hidden></small><small class="partner-task-day-error" hidden>Недоступно</small></th><td data-period="morning">…</td><td data-period="day">…</td><td data-period="evening">…</td><td class="partner-task-total" data-period="total">…</td></tr>';
  card.innerHTML='<h2>Дела</h2><p class="partner-task-caption" aria-live="polite">Обновляю календарь…</p><table class="partner-task-table" aria-label="Количество всех дел партнёра, включая личные"><colgroup><col class="partner-task-date-col"><col><col><col><col></colgroup><thead><tr><th scope="col" aria-label="Дата"></th><th scope="col">Утром</th><th scope="col">Днём</th><th scope="col">Вечером</th><th scope="col">Всего</th></tr></thead><tbody>'+dayRow('today','Сегодня')+dayRow('tomorrow','Завтра')+'</tbody></table>';
  page.querySelector('.partner-today').before(card);
  const dayData=new Map();
  const popup=document.createElement('dialog');popup.className='partner-shared-task-dialog';popup.innerHTML='<div class="partner-shared-task-head"><h3></h3><button type="button" aria-label="Закрыть">×</button></div><p class="partner-shared-task-scope">В счётчике учтены и личные дела. Здесь только совместные.</p><div class="partner-shared-task-list"></div>';card.append(popup);
  popup.querySelector('button').addEventListener('click',()=>popup.close());
  popup.addEventListener('click',e=>{if(e.target===popup)popup.close()});
  popup.addEventListener('keydown',e=>{if(e.key==='Escape')e.stopPropagation()});
  const openTasks=(key,period)=>{
   const data=dayData.get(key),list=popup.querySelector('.partner-shared-task-list');
   popup.querySelector('h3').textContent=(key==='today'?'Сегодня':'Завтра')+' · Совместные дела'+({morning:' утром',day:' днём',evening:' вечером'}[period]||'');
   list.replaceChildren();
   const rows=(Array.isArray(data?.sharedTasks)?data.sharedTasks:[]).filter(task=>(!task.endAt||Date.now()<task.endAt)&&(period==='total'||task.periods?.includes(period)));
   if(!rows.length){const empty=document.createElement('p');empty.textContent=!Array.isArray(data?.sharedTasks)&&!data?.available?'Данные временно недоступны':'Совместных дел нет';list.append(empty)}
   for(const task of rows){const row=document.createElement('div');row.className='partner-shared-task-row';const title=document.createElement('strong');title.textContent=task.title;row.append(title);if(task.time){const time=document.createElement('small');time.textContent=task.time;row.append(time)}list.append(row)}
   if(!popup.open)popup.showModal();
  };
  card.addEventListener('click',event=>{const cell=event.target.closest('td[data-period]');if(cell&&card.contains(cell))openTasks(cell.closest('tr').dataset.taskDay,cell.dataset.period)});
  card.addEventListener('keydown',event=>{const cell=event.target.closest('td[data-period]');if(cell&&(event.key==='Enter'||event.key===' ')){event.preventDefault();openTasks(cell.closest('tr').dataset.taskDay,cell.dataset.period)}});
  const renderDay=(key,data)=>{
   const row=card.querySelector('[data-task-day="'+key+'"]');
   const place=row.querySelector('.partner-task-workplace');
   place.textContent=actor==='Рустам'?({home:'Дома',coworking:'Коворкинг'}[data?.workplace]||''):'';
   place.hidden=!place.textContent;
   return renderCounts(row,data);
  };
  const renderCounts=(row,data)=>{
   const value=data?{...data,counts:{...data.counts}}:null;
   if(value?.available)for(const expired of value.expirations||[])if(Date.now()>=expired.endAt){
    value.total-=expired.total;
    for(const period of ['morning','day','evening'])value.counts[period]-=expired.counts[period];
   }
   data=value;
   const valid=data?.available&&Number.isInteger(data.total)&&data.total>=0&&['morning','day','evening'].every(period=>Number.isInteger(data.counts?.[period])&&data.counts[period]>=0);
   dayData.set(row.dataset.taskDay,data);
   row.querySelector('.partner-task-day-error').hidden=valid;
   for(const count of row.querySelectorAll('[data-period]')){count.textContent=valid?String(count.dataset.period==='total'?data.total:data.counts[count.dataset.period]):'—';count.tabIndex=0;count.setAttribute('role','button');count.setAttribute('aria-label','Показать совместные дела: '+count.textContent);}
   return valid;
  };
  const unavailable=()=>{if(!card.isConnected)return;card.querySelector('.partner-task-caption').textContent='Не удалось обновить дела';renderDay('today',null);renderDay('tomorrow',null)};
  const caption=card.querySelector('.partner-task-caption');
  const dateFormatter=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'});
  const moscowDay=()=>dateFormatter.format(Date.now());
  let requestedDay=moscowDay(),currentData=null;
  const refreshDay=()=>{
   if(!card.isConnected)return;
   const today=moscowDay();
   if(today!==requestedDay){
    const previousDay=requestedDay;
    requestedDay=today;currentData=null;
    if(popup.open)popup.close();
    renderDay('today',null);renderDay('tomorrow',null);
    caption.textContent='Обновляю календарь…';
    void load(today);
    if(today.slice(0,7)!==previousDay.slice(0,7)&&typeof active!=='undefined'&&active?.page===page){
     renderFinances(page,null,actor);
     void active.updateFinance?.();
    }
    return;
   }
   if(!currentData)return;
   renderCounts(card.querySelector('[data-task-day="today"]'),currentData);
   renderCounts(card.querySelector('[data-task-day="tomorrow"]'),currentData.tomorrow);
  };
  const stillCurrent=day=>card.isConnected&&day===requestedDay;
  const load=day=>Promise.resolve().then(()=>loadTaskCounts?.()).then(data=>{
   if(!stillCurrent(day))return;
   if(day!==moscowDay()){refreshDay();return}
   if(!data?.ok||data.partner!==actor){unavailable();return}
   currentData=data;
   const todayOk=renderDay('today',data),tomorrowOk=renderDay('tomorrow',data.tomorrow);
   const anyShared=[data,data.tomorrow].some(value=>Array.isArray(value?.sharedTasks));
   caption.textContent=todayOk&&tomorrowOk?'Осталось выполнить':todayOk||tomorrowOk||anyShared?'Часть календаря недоступна':'Не удалось обновить дела';

   if(actor==='Диана')Promise.resolve().then(()=>loadPlans?.()).then(plans=>{
    if(!stillCurrent(day))return;
    for(const [key,value] of [['today',data],['tomorrow',data.tomorrow]]){
     if(!value?.date)continue;
     const place=card.querySelector('[data-task-day="'+key+'"] .partner-task-workplace');
     const work=plans?.work,workDay=work?.configured?(work.days||[]).find(row=>row.date===value.date):null;
     const ranges=(workDay?.events||[]).filter(event=>!event.allDay&&/^\d{2}:\d{2}$/.test(event.startTime||'')&&/^\d{2}:\d{2}$/.test(event.endTime||'')).map(event=>event.startTime+'–'+event.endTime);
     place.textContent=workDay?.working===false?'Выходной':workDay?.working===true?(ranges.join(', ')||'Рабочий день'):'График недоступен';
     place.hidden=false;
    }
   }).catch(()=>{});
  }).catch(()=>{if(stillCurrent(day))unavailable()});
  if(typeof active!=='undefined'&&active?.page===page){
   active.refreshTaskCounts=refreshDay;
   active.taskCountsTimer=setInterval(refreshDay,30000);
  }
  void load(requestedDay);
  return card;
 }
 function composePage(page,energy,advice,details){
  const parts=[],groups=[],layout=page.querySelector('.partner-profile-layout');
  const move=(node,target)=>{if(!node)return;const marker=document.createComment('partner-group');node.before(marker);parts.push({node,marker});target.append(node)};

  const meditation=details.querySelector('.meditation-partner-summary:not(.home-partner-last-expense)'),habits=details.querySelector('.profile-partner-habits-summary'),expense=details.querySelector('.home-partner-last-expense'),intakes=details.querySelector('.profile-supplement-intakes');
  const hero=document.createElement('section');hero.className='partner-hero';hero.setAttribute('aria-label','Обзор партнёра');
  const bubbles=document.createElement('div');bubbles.className='partner-hero-bubbles';
  details.prepend(hero);move(page.querySelector('.profile-person-head'),hero);hero.append(bubbles);groups.push(hero);
  // Normalize the circle to Home's existing path length, preserving fasting progress.
  const haloPaths=[...hero.querySelectorAll('.rudi-partner-fasting-outline path')].map(node=>({node,d:node.getAttribute('d'),length:node.getAttribute('pathLength')}));
  for(const {node} of haloPaths){node.setAttribute('d','M50 3 A47 47 0 1 1 50 97 A47 47 0 1 1 50 3');node.setAttribute('pathLength',String(168+52*Math.PI))}
  const restoreHalo=()=>{for(const {node,d,length} of haloPaths){if(d===null)node.removeAttribute('d');else node.setAttribute('d',d);if(length===null)node.removeAttribute('pathLength');else node.setAttribute('pathLength',length)}};

  const habitChip=document.createElement('span');habitChip.className='partner-mood-habits';habitChip.hidden=true;
  const moodAnchor=hero.querySelector('.partner-mood-cbt')||hero.querySelector('#partnerMoodValue');
  if(moodAnchor){moodAnchor.after(habitChip);groups.push(habitChip);move(habits,habitChip)}
  const meditationChip=document.createElement('span');meditationChip.className='partner-mood-meditation';
  if(habitChip.isConnected)habitChip.after(meditationChip);else hero.querySelector('.profile-name-row')?.append(meditationChip);
  groups.push(meditationChip);if(meditation)move(meditation,meditationChip);
  if(habitChip.isConnected&&meditationChip.isConnected){const activity=document.createElement('span');activity.className='partner-mood-activity';habitChip.before(activity);activity.append(habitChip,meditationChip);groups.push(activity);}
  // Keep moved rows inside details: existing live renderers find them here.
  const compactHabits=()=>{
   if(!habits)return;
   const text=habits.textContent.replace(/Привычки:\s*(\d+)\s+из\s+(\d+)/u,'$1/$2');
   if(text!==habits.textContent)habits.textContent=text;
   habitChip.hidden=!(Number(text.match(/(\d+)\s*\/\s*\d+/)?.[1])>0);
  };
  compactHabits();
  const observer=new MutationObserver(()=>{
   compactHabits();
   const late=details.querySelector(':scope>#meditationPartnerSummary');
   if(late)move(late,meditationChip);
  });observer.observe(details,{childList:true});
  if(habits)observer.observe(habits,{childList:true,subtree:true,characterData:true});
  const today=document.createElement('section');today.className='partner-today';today.innerHTML='<h2>Здоровье</h2><h3 class="partner-health-subtitle">БАДы</h3>';
  if(intakes)intakes.before(today);else details.append(today);groups.push(today);
  if(habits){habits.classList.remove('profile-partner-habits-summary');habits.classList.add('partner-habits-plain');}
  move(intakes,today);
  const finances=document.createElement('div');finances.className='partner-finance-inline';
  finances.innerHTML='<div class="partner-finance-limit" role="status">Загружаю лимит…</div><div class="partner-finance-live-data" hidden style="display:none"></div>';
  const person=hero.querySelector('.person');
  (person||hero).append(finances);groups.push(finances);
  move(expense,finances.querySelector('.partner-finance-live-data'));
  const cycle=details.querySelector('.home-cycle-summary');
  if(cycle){
   move(cycle,today);
   const more=document.createElement('details');more.className='partner-cycle-more';more.innerHTML='<summary>Подробнее о самочувствии</summary>';cycle.append(more);groups.push(more);
   for(const node of [...cycle.querySelectorAll('.home-cycle-insight')])move(node,more);
  }
  const birthday=page.querySelector('.partner-birthday'),wishes=page.querySelector('.partner-profile-wishes');
  const gifts=document.createElement('section');gifts.className='partner-gifts';gifts.innerHTML='<h2><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8h18v4H3zM5 12v9h14v-9M12 8v13M12 8H8a3 3 0 1 1 3-3l1 3Zm0 0h4a3 3 0 1 0-3-3l-1 3Z"/></svg>Подарки</h2>';birthday.before(gifts);gifts.append(birthday,wishes);
  return {parts,groups,heroObserver:observer,restoreHalo};
 }
 function renderFinances(page,data,actor){
  const card=page.querySelector('.partner-finance-inline');if(!card)return;
  if(data?.partner&&data.partner!==actor)return;
  let limitStatus=card.querySelector('.partner-finance-limit');
  if(!limitStatus){limitStatus=document.createElement('div');limitStatus.className='partner-finance-limit';limitStatus.setAttribute('role','status');card.prepend(limitStatus)}
  const planned=Number(data?.budget?.plannedLimit),spent=Number(data?.budget?.actualSpent);
  const available=Boolean(data?.budget)&&data.budget.limitConfigured!==false&&data.budget.actualSpent!=null&&Number.isFinite(planned)&&planned>0&&Number.isFinite(spent);
  limitStatus.hidden=false;
  if(!available){limitStatus.replaceChildren();const info=document.createElement('span');info.className='partner-finance-percent';info.textContent=data?.budget&&Number.isFinite(planned)&&planned===0?'Лимит не задан':'Данные временно недоступны';limitStatus.append(info);return}
  if(available){const ratio=Math.max(0,spent/planned*100),exhausted=ratio>=100,percent=exhausted?Math.round(ratio):Math.min(99,Math.round(ratio));
   limitStatus.replaceChildren();const head=document.createElement('div');head.className='partner-finance-inline-row';
   const icon=document.createElement('span');icon.className='partner-finance-money';icon.textContent='💰';icon.setAttribute('aria-hidden','true');
   const number=document.createElement('span');number.className='partner-finance-percent';number.textContent=percent+'%';
   const track=document.createElement('div');track.className='partner-finance-track';track.dataset.level=exhausted?'full':ratio>=75?'mid':'low';track.setAttribute('role','progressbar');track.setAttribute('aria-label','Использовано от лимита');track.setAttribute('aria-valuemin','0');track.setAttribute('aria-valuemax','100');track.setAttribute('aria-valuenow',String(Math.min(100,percent)));
   const fill=document.createElement('i');fill.style.width=Math.min(100,ratio)+'%';track.append(fill);head.append(icon,track,number);limitStatus.append(head);
   if(!card.dataset.motionShown){card.dataset.motionShown='1';window.RudiMotion?.play(fill,'progress')}
   if(exhausted){const title=document.createElement('strong');title.className='partner-finance-exhausted';title.textContent='Лимит исчерпан';limitStatus.append(title)}
  }
 }
 function birthdayInfo(actor,now=new Date()){
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'numeric',day:'numeric'}).formatToParts(now).map(p=>[p.type,p.value]));
  const month=actor==='Диана'?5:2,day=actor==='Диана'?30:3,year=Number(parts.year);
  const today=Date.UTC(year,Number(parts.month)-1,Number(parts.day));
  let target=Date.UTC(year,month,day);if(target<today)target=Date.UTC(year+1,month,day);
  const days=Math.round((target-today)/86400000),n=days%100,last=days%10;
  return {days,date:actor==='Диана'?'30 июня':'3 марта',name:actor==='Диана'?'Дианы':'Рустама',unit:n>=11&&n<=14?'дней':last===1?'день':last>=2&&last<=4?'дня':'дней'};
 }
 function addBirthday(page,actor){
  const card=document.createElement('section');card.className='partner-birthday';
  card.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 21V11h16v10H4Zm0-5c2 2 3-2 5 0s3-2 5 0 4-1 6 0M8 11V7m4 4V7m4 4V7M8 3v1m4-2v2m4-1v1"/></svg><div class="partner-birthday-copy"><h2></h2><span></span></div><div class="partner-birthday-count"><strong></strong><small></small></div>';
  page.querySelector('.partner-profile-wishes').before(card);
  function update(){
   const info=birthdayInfo(actor),today=info.days===0;
   card.classList.toggle('is-today',today);
   card.querySelector('h2').textContent=today?'Сегодня день рождения '+info.name:'До дня рождения '+info.name;
   card.querySelector('.partner-birthday-copy>span').textContent=info.date;
   card.querySelector('strong').textContent=today?'Сегодня':String(info.days);
   card.querySelector('small').textContent=today?'':info.unit;
  }
  update();return update;
 }
 async function addPartnerDetails(page,actor){
  const person=page.querySelector('.partner-hero .person');if(!person)return;
  const row=document.createElement('div');row.className='partner-body-metrics';row.hidden=true;const finances=person.querySelector('.partner-finance-inline');if(finances)finances.before(row);else person.append(row);
  const card=document.createElement('section');card.className='partner-positive-emotions';
  card.innerHTML='<h2>Динамика позитивных эмоций</h2><p role="status">Загружаю динамику…</p><svg viewBox="0 0 350 168" role="img" aria-label="Динамика позитивных эмоций '+actor+' с датами" hidden></svg>';
  (page.querySelector('.partner-gifts')||page.querySelector('#partnerNoteTile')||page.querySelector('.partner-today')).after(card);
  const chart=card.querySelector('svg'),status=card.querySelector('p');
  active.groups.push(row,card);
  const viewer=document.body.dataset.rudiActor,controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),10000);
  try{
   const response=await fetch('/api/personal-center',{method:'POST',credentials:'same-origin',cache:'no-store',signal:controller.signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({operation:'partner-profile',initData:window.Telegram?.WebApp?.initData||''})});
   const data=await response.json();
   if(!row.isConnected)return;
   if(!response.ok||!data.ok||data.actor!==viewer||data.partner!==actor)throw Error('partner-profile-unavailable');
   if(Array.isArray(data.emotions?.daily)&&window.RudiPositiveEmotions){window.RudiPositiveEmotions.render(chart,data.emotions.daily);chart.removeAttribute('hidden');status.hidden=true}
   else status.textContent='Не удалось загрузить динамику настроения.';
   const m=data.metrics||{},items=[['Вес',m.weight,' кг'],['Рост',m.height,' см'],['Возраст',m.age,'']];
   if(!items.some(([,value])=>value!=null))return;
   for(const [label,value,unit] of items){const metric=document.createElement('span');metric.textContent=label+' '+(value==null?'—':String(value).replace('.',',')+unit);row.append(metric)}
   row.hidden=false;
  }catch(_){if(card.isConnected)status.textContent='Не удалось загрузить динамику настроения.'}finally{clearTimeout(timeout)}
 }
 function addCbtStatus(page,actor,loadCbtStatus){
  const mood=page.querySelector('#partnerMoodValue');if(!mood)return;
  const badge=document.createElement('span');badge.className='partner-mood-cbt';badge.hidden=true;
  badge.setAttribute('role','img');badge.setAttribute('aria-label','Проходит КПТ');badge.title='Проходит когнитивно-поведенческую терапию';
  badge.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M12 6c-2-5-7-3-6 1-4 0-4 6-1 7-2 4 3 7 5 4V6m2 0c2-5 7-3 6 1 4 0 4 6 1 7 2 4-3 7-5 4V6M5 10l3 1m-3 4 3-1m11-4-3 1m3 4-3-1"/></svg>';
  mood.after(badge);
  Promise.resolve().then(()=>loadCbtStatus?.()).then(data=>{
   if(!badge.isConnected)return;
   if(data?.partner!==actor||typeof data.active!=='boolean')throw Error('status-unavailable');
   badge.hidden=!data.active;badge.dataset.status=data.active?'active':'inactive';
  }).catch(()=>{if(badge.isConnected){badge.hidden=true;badge.dataset.status='unavailable'}});
 }
 function addWishes(page,actor,loadWishes,openWish){
  const section=document.createElement('section');section.className='partner-profile-wishes';section.setAttribute('aria-label','Желания '+actor);
  section.innerHTML='<div class="partner-wishes-head"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/></svg><h2>Желания</h2><span class="partner-wishes-count" hidden></span></div><div class="partner-wishes-list" aria-live="polite"></div>';
  page.querySelector('.partner-profile-layout').append(section);
  const list=section.querySelector('.partner-wishes-list'),count=section.querySelector('.partner-wishes-count');
  async function refresh(){
   list.textContent='Загружаю желания…';list.classList.add('is-message');
   try{
    const all=await (loadWishes?.()??[]);
    if(!section.isConnected)return;
    const items=(Array.isArray(all)?all:[]).filter(item=>item?.owner===actor);
    list.replaceChildren();list.classList.toggle('is-message',!items.length);count.hidden=!items.length;count.textContent=String(items.length);
    if(!items.length){list.textContent='Пока нет желаний';return}
    for(const item of items){
     let url='';try{const parsed=new URL(String(item.url||''),location.origin);if(item.url&&['https:','http:'].includes(parsed.protocol))url=parsed.href}catch(_){}
     const row=document.createElement('div');row.dataset.rudiItemId=String(item.id||'');row.className='partner-wish-row'+(url?' partner-wish-link':'')+(item.done?' is-done':'');
     const toggle=document.createElement('button');toggle.type='button';toggle.className='partner-wish-toggle';toggle.setAttribute('role','checkbox');toggle.setAttribute('aria-checked',String(!!item.done));toggle.setAttribute('aria-label',item.done?'Вернуть желание':'Отметить выполненным');toggle.textContent=item.done?'✓':'';
     toggle.onclick=async()=>{if(toggle.disabled)return;toggle.disabled=true;try{await window.RudiWishlist.toggle(item.id);await refresh()}catch(_){toggle.disabled=false;toggle.title='Не удалось сохранить. Нажми ещё раз.'}};row.append(toggle);
     const text=document.createElement('span');text.className='partner-wish-text';text.textContent=String(item.text||'Желание');row.append(text);
     if(item.done){const status=document.createElement('span');status.className='partner-wish-done';status.textContent='Исполнено';row.append(status)}
     if(url){const link=document.createElement('a');link.href=url;link.target='_blank';link.rel='noopener noreferrer';link.className='partner-wish-arrow';link.textContent='↗';link.setAttribute('aria-label','Открыть: '+item.text);row.append(link);if(openWish)row.onclick=event=>{if(event.target.closest('button'))return;event.preventDefault();openWish(url)}}
     list.append(row);
    }
   }catch(_){
    if(!section.isConnected)return;
    list.textContent='Не удалось загрузить желания. ';list.classList.add('is-message');
    const retry=document.createElement('button');retry.type='button';retry.className='partner-wishes-retry';retry.textContent='Повторить';retry.onclick=refresh;list.append(retry);
   }
  }
  return refresh();
 }

 function close(fromHistory=false){
  if(!active)return;
  const saved=active;active=null;
  saved.heroObserver?.disconnect();
  saved.restoreHalo?.();
  for(const {node,marker} of saved.parts||[]){
   if(node.classList.contains('partner-habits-plain')){node.textContent=node.textContent.replace(/^(🌱\s*)(\d+)\/(\d+)$/u,'$1Привычки: $2 из $3');node.classList.remove('partner-habits-plain');node.classList.add('profile-partner-habits-summary');}
   marker.replaceWith(node);
  }
  saved.page.querySelector('.partner-cbt-status')?.remove();
  saved.page.querySelector('.partner-mood-cbt')?.remove();
  window.RudiHomeNote?.detachPartner?.();
  for(const group of saved.groups||[])group.remove();
  clearInterval(saved.birthdayTimer);
  clearInterval(saved.taskCountsTimer);
  for(const {node,marker,style} of saved.slots){marker.replaceWith(node);if(style===null)node.removeAttribute('style');else node.setAttribute('style',style)}
  for(const {node,style} of saved.paints){if(style===null)node.removeAttribute('style');else node.setAttribute('style',style)}
  saved.tile.hidden=saved.hidden;
  saved.details.hidden=true;
  saved.page.remove();
  if(!fromHistory)window.RudiMotion?.play(saved.tile,'back');
  saved.unmountPresence?.();
  document.body.classList.remove('partner-profile-open');
  window.scrollTo({top:saved.scroll,left:0,behavior:'instant'});
  if(!fromHistory&&history.state?.rudiPartnerProfile)history.back();
  saved.trigger?.focus?.({preventScroll:true});
 }
 function bind(tile,actor,{openStars,balance,refreshBalance,loadWishes,openWish,loadCbtStatus,loadPlans,loadFinances,loadTaskCounts}){
  if(bindings.has(tile))return;
  const details=tile.querySelector('.profile-person-details');
  if(!details)return;
  details.hidden=true;
  const energy=tile.querySelector('.profile-energy-strip');
  tile.classList.add('partner-profile-card');
  const viewer=document.body.dataset.rudiActor,expected=actor==='Диана'?'Рустам':'Диана';
  let storage=null;try{if(viewer===expected)storage=window.sessionStorage}catch(_){}
  const plansCache=createPartnerPlansCache(actor,loadPlans,{storage,key:'rudi:partner-plans:v2:'+expected+':'+actor});
  function open(trigger){
   if(active)return;
   // Remove leftovers from a previously mounted profile before reusing Home's nodes.
   for(const stale of details.querySelectorAll('.partner-plans'))stale.remove();
   const head=tile.querySelector('.profile-person-head');
   const advice=details.querySelector('.rhythm-advice');
   const slots=[head,details].filter(Boolean).map(node=>{const marker=document.createComment('partner-content');node.before(marker);const style=node.getAttribute('style');node.removeAttribute('style');return {node,marker,style}});
   const page=document.createElement('section');page.className='rudi-meditation-page partner-profile-page';
   page.dataset.noPullRefresh='true';page.dataset.noSwipeBack='true';
   page.setAttribute('aria-label','Профиль: '+actor);
   page.innerHTML='<header class="rudi-app-page-head personal-tool-page-head fasting-page-head meditation-head partner-profile-bar"><button type="button" class="fasting-back-button rudi-app-page-back partner-profile-back" aria-label="Назад"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg></button><div class="fasting-page-title"><h1></h1></div><button type="button" class="partner-profile-stars"></button></header><div class="partner-profile-content"><div class="partner-profile-layout profile-person-card"></div></div>';
   page.querySelector('h1').textContent=actor;
   const stars=page.querySelector('.partner-profile-stars');
   const updateBalance=()=>{
    const count=balance();
    stars.textContent='⭐ '+(count==null?'…':Number(count).toLocaleString('ru-RU',{maximumFractionDigits:2}));
    stars.setAttribute('aria-label','Звёзды '+actor+': '+(count==null?'загружаются':stars.textContent.slice(3))+'. Открыть историю');
   };
   const geometry=[...head.querySelectorAll('.identity,.score-avatar-wrap,.avatar,.person')];
   const paints=[...geometry,...head.querySelectorAll('#partnerHeaderName,.profile-work-status'),...details.querySelectorAll('.rhythm-advice,.meditation-partner-summary,.profile-partner-habits-summary,.home-cycle-status,.home-cycle-advice,.home-cycle-insight')].map(node=>({node,style:node.getAttribute('style')}));
   for(const {node} of paints){node.style.removeProperty('color');node.style.removeProperty('-webkit-text-fill-color')}
   // Release Home's inline sizing while these live nodes belong to the detail page.
   // The full original styles (including avatar photos) are restored through paints on close.
   for(const node of geometry)for(const prop of ['display','grid-template-columns','gap','align-items','align-self','justify-content','width','height','min-width','min-height','max-width','max-height','margin','padding'])node.style.removeProperty(prop);
   active={tile,details,slots,paints,page,trigger,actor,hidden:tile.hidden,scroll:window.scrollY,updateBalance};
   tile.hidden=true;
   details.hidden=false;

   page.querySelector('.partner-profile-layout').append(...slots.map(slot=>slot.node));
   document.body.append(page);
   window.RudiMotion?.play(page,'page');
   active.wishesReady=addWishes(page,actor,loadWishes,openWish);
   active.updateBirthday=addBirthday(page,actor);
   active.birthdayTimer=setInterval(()=>{active?.updateBirthday?.();if(active?.page===page&&!page.hidden&&!document.hidden)active.refreshPlans?.(true)},60000);
   addCbtStatus(page,actor,loadCbtStatus);
   Object.assign(active,composePage(page,null,null,details));

   active.unmountPresence=window.RudiPresence?.mountProfile(page.querySelector('.partner-hero .person'),actor);
   const today=page.querySelector('.partner-today'),note=window.RudiHomeNote?.mountPartner?.();
   if(today&&note)today.after(note);
   active.updateFinance=()=>Promise.resolve().then(()=>loadFinances?.()).then(data=>{if(page.isConnected)renderFinances(page,data,actor)}).catch(()=>{if(page.isConnected)renderFinances(page,null,actor)});
   void active.updateFinance();
   void addPartnerDetails(page,actor);
   active.groups.push(addPlans(page,actor,plansCache));
   document.body.classList.add('partner-profile-open');
   window.RudiViewport?.sync();
   history.pushState({...history.state,rudiPartnerProfile:actor},'','#partner-'+(actor==='Диана'?'diana':'rustam'));
   page.querySelector('.partner-profile-back').onclick=()=>close();
   stars.onclick=()=>{
    page.hidden=true;
    document.body.classList.remove('partner-profile-open');
    openStars(actor);
   };
   updateBalance();page.querySelector('.partner-profile-back').focus({preventScroll:true});
   if(balance()==null)refreshBalance?.();
  }
  const triggers=tile.querySelectorAll('#partnerHeaderName,.partner-header-avatar');
  for(const trigger of triggers){
   trigger.setAttribute('role','button');trigger.tabIndex=0;
   trigger.setAttribute('aria-label','Открыть профиль: '+actor);trigger.removeAttribute('title');
   trigger.addEventListener('click',event=>{event.preventDefault();event.stopImmediatePropagation();open(trigger)},{capture:true});
   trigger.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();event.stopImmediatePropagation();open(trigger)}},{capture:true});
  }
  tile.addEventListener('click',event=>{
   if(active||event.defaultPrevented||document.body.classList.contains('home-layout-editing'))return;
   if(event.target.closest('button,a,input,select,textarea,[role="button"],.profile-energy-strip'))return;
   open(tile.querySelector('#partnerHeaderName'));
  });
  bindings.set(tile,{actor,open});
  actorBindings.set(actor,{tile,open,plansCache});
 }
 window.addEventListener('popstate',()=>{
  if(!active)return;
  if(history.state?.rudiPartnerProfile===active.actor){
   active.page.hidden=false;
   document.body.classList.add('partner-profile-open');
  }else close(true);
 });
 window.addEventListener('rudi:app-tab-change',()=>{
  if(!active)return;
  const visible=document.body.dataset.appTab==='home';
  active.page.hidden=!visible;
  document.body.classList.toggle('partner-profile-open',visible);
  if(visible)active.refreshPlans?.()
 });
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&active&&!active.page.hidden){active.updateBirthday?.();active.refreshPlans?.()}});
 document.addEventListener('keydown',event=>{if(active&&!active.page.hidden&&event.key==='Escape')close()});
 function invalidatePartnerPlans(){
  for(const binding of actorBindings.values())binding.plansCache.invalidate();
  active?.invalidatePlans?.();
 }
 new MutationObserver(()=>{if(active)close(true);for(const binding of actorBindings.values())binding.plansCache.invalidate()}).observe(document.body,{attributes:true,attributeFilter:['data-rudi-actor']});
 async function openWish(actor,{id='',text=''}={}){
  const binding=actorBindings.get(actor);
  if(!binding?.tile.isConnected)return false;
  if(active&&active.actor!==actor)close(true);
  if(!active)binding.open(binding.tile.querySelector('#partnerHeaderName'));
  const saved=active;if(!saved)return false;
  saved.page.hidden=false;document.body.classList.add('partner-profile-open');
  await saved.wishesReady;
  if(active!==saved||!saved.page.isConnected)return false;
  const rows=[...saved.page.querySelectorAll('.partner-wish-row')];
  let target=id?rows.find(row=>row.dataset.rudiItemId===String(id)):null;
  if(!id&&text){
   const matches=rows.filter(row=>row.querySelector('.partner-wish-text')?.textContent.trim()===text.trim());
   if(matches.length===1)target=matches[0];
  }
  target=target||saved.page.querySelector('.partner-profile-wishes');
  target?.scrollIntoView?.({behavior:'smooth',block:'center'});
  if(target){target.classList.add('rudi-deep-link-target');setTimeout(()=>target.classList.remove('rudi-deep-link-target'),2200)}
  return true;
 }
 window.RudiPartnerProfile={bind,close,openWish,invalidatePlans:invalidatePartnerPlans,refreshFinance:data=>{if(active)renderFinances(active.page,data,active.actor)},refresh:()=>active?.updateBalance()};
})();
