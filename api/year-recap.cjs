'use strict';
function recapMetrics(fin,archive,mood,now){
 const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'});
 const key=x=>{const d=new Date(x);return Number.isFinite(d.getTime())?fmt.format(d):''};
 const today=key(now),year='2026',inYear=d=>typeof d==='string'&&d.startsWith(year+'-')&&d<=today;
 const num=x=>Number.isFinite(Number(x))?Number(x):0;
 const cats=new Map(),add=(id,n)=>cats.set(id,num(cats.get(id))+n);
 const names=new Map([...(fin?.categories||[]),...(fin?.archivedCategories||[])].map(x=>[x.id,x.name]));
 const result=[];const money=x=>Math.round(x).toLocaleString('ru-RU')+' ₽';
 if(fin&&archive!==false){
  let spent=0,count=0,unknown=0,big=0;
  for(const x of fin.personalExpenses||[]){if(x.manualAdjustment||!inYear(key(x.occurredAt||x.createdAt)))continue;let n=num(x.rubAmount??x.amount);spent+=n;count++;big=Math.max(big,n);add(x.categoryId,n)}
  for(const [d,x] of Object.entries(archive?.days||{})){if(!inYear(d))continue;spent+=num(x.total);count+=num(x.count);unknown+=num(x.unknownRub);for(const [id,v] of Object.entries(x.categories||{}))add(id,num(v.total))}
  if(count){result.push({icon:'₽',title:'Твои расходы',value:money(spent),detail:'С 1 января по '+today.split('-').reverse().join('.')+(unknown?' · без '+unknown+' операций без курса':'')});result.push({icon:'↗',title:'Записано расходов',value:count.toLocaleString('ru-RU'),detail:'Количество расходных операций'});const top=[...cats].filter(([id,n])=>names.get(id)&&n>0).sort((a,b)=>b[1]-a[1])[0];if(top)result.push({icon:'✦',title:'Главная категория расходов',value:names.get(top[0]),detail:money(top[1])})}
 }
 const rows=(Array.isArray(mood?.history)?mood.history:[]).filter(x=>inYear(x.date));
 if(rows.length){const counts=new Map(),labels={joy:'Радость',love:'Любовь',neutral:'Спокойное / нейтральное',fatigue:'Усталость',sadness:'Грусть',boredom:'Скука',anger:'Гнев',anxiety:'Тревога'};let marks=0;for(const x of rows){const m=x.averageMood||x.mood;if(labels[m])counts.set(m,(counts.get(m)||0)+1);marks+=Math.max(1,num(x.sampleCount??x.samples?.length))}
  const period=rows.map(x=>x.date).sort(),detail='Доступная история: '+period[0].split('-').reverse().join('.')+' – '+period[period.length-1].split('-').reverse().join('.');
  result.push({icon:'♡',title:'Отметки настроения',value:marks.toLocaleString('ru-RU'),detail});const best=[...counts].sort((a,b)=>b[1]-a[1])[0];if(best)result.push({icon:'☀',title:'Чаще всего отмечалось',value:labels[best[0]],detail:detail+' · по дням'});
 }
 return result;
}
function allMetrics(d,actor,now){
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now));
 const key=v=>{if(typeof v!=='string'||!v)return '';if(/^\d{4}-\d{2}-\d{2}$/.test(v))return v;const dt=new Date(v);return Number.isFinite(dt.getTime())?new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(dt):''};
 const year=v=>{const x=key(v);return x.startsWith('2026-')&&x<=today};
 const num=v=>Number.isFinite(Number(v))?Number(v):0,arr=v=>Array.isArray(v)?v:[],sum=(rows,f)=>rows.reduce((s,x)=>s+num(f(x)),0),fmt=v=>Number(v).toLocaleString('ru-RU',{maximumFractionDigits:1}),rub=v=>fmt(Math.round(v))+' ₽';
 const cards=[];const add=(group,icon,title,value,detail)=>cards.push({group,icon,title,value:String(value),detail:String(detail||'По сохранённым данным 2026 года')});
 const period=rows=>{const days=rows.filter(Boolean).sort();return days.length?'Записи: '+days[0].split('-').reverse().join('.')+' – '+days.at(-1).split('-').reverse().join('.'):'Нет датированных записей'};
 const count=(group,icon,title,rows,detail)=>add(group,icon,title,fmt(rows.length),detail);
 const hours=m=>fmt(m/60)+' ч';
 const fin=d.fin;
 const original=recapMetrics(fin,actor==='Рустам'&&!d.archive?false:d.archive,d.mood?{history:d.mood}:null,now);
 for(const item of original)cards.push({...item,group:item.icon==='♡'||item.icon==='☀'?'Настроение':'Финансы'});
 if(fin){
  const incomes=arr(fin.walletIncomes).filter(x=>year(x.occurredAt||x.createdAt));
  const transfers=arr(fin.walletTransfers).filter(x=>year(x.occurredAt||x.createdAt));
  add('Финансы','↙','Записанные доходы',rub(sum(incomes,x=>x.rubAmount)),fmt(incomes.length)+' записей о доходах');
  count('Финансы','↔','Переводы между кошельками',transfers,'Не считаются доходами или расходами');
  const months=arr(fin.months).filter(x=>/^2026-\d{2}$/.test(x.month)&&x.month<=today.slice(0,7));
  if(months.length)add('Финансы','⌂','Доля общих расходов',rub(sum(months,x=>actor==='Рустам'?x.rustam:x.diana)),fmt(months.length)+' месяцев в разделе общих расходов');
  const cap=arr(fin.capitalHistory).filter(x=>year(x.date)).sort((a,b)=>a.date.localeCompare(b.date));
  if(cap.length){const first=cap[0],last=cap.at(-1);add('Капитал','◈','Капитал по последнему снимку',rub(last.totalRub),cap.length>1?'Изменение между сохранёнными снимками: '+rub(num(last.totalRub)-num(first.totalRub))+' · '+period(cap.map(x=>x.date)):'Один сохранённый снимок · '+last.date)}
  const expenses=arr(fin.personalExpenses).filter(x=>!x.manualAdjustment&&year(x.occurredAt||x.createdAt));
  const largest=expenses.sort((a,b)=>num(b.rubAmount??b.amount)-num(a.rubAmount??a.amount))[0];
  if(largest)add('Финансы','✦','Крупнейшая запись в личном журнале',rub(largest.rubAmount??largest.amount),'Без исторического архива CoinKeeper; '+key(largest.occurredAt||largest.createdAt));
  const days=new Map();for(const x of expenses){const m=key(x.occurredAt||x.createdAt).slice(0,7);days.set(m,num(days.get(m))+num(x.rubAmount??x.amount))}
  for(const [date,x] of Object.entries(d.archive?.days||{})){if(year(date)){const m=date.slice(0,7);days.set(m,num(days.get(m))+num(x.total))}}
  const peak=[...days].sort((a,b)=>b[1]-a[1])[0];if(peak&&(actor!=='Рустам'||d.archive))add('Финансы','▥','Самый затратный месяц',new Intl.DateTimeFormat('ru-RU',{month:'long'}).format(new Date(peak[0]+'-15T12:00:00Z')),rub(peak[1]));
  count('Финансы','▣','Активные кошельки',arr(fin.wallets),'Текущее состояние, не годовой прирост');
 }
 if(d.mood){const rows=arr(d.mood).filter(x=>year(x.date)),positive=rows.filter(x=>['joy','love'].includes(x.averageMood||x.mood));if(rows.length){count('Настроение','☀','Дни с радостью и любовью',positive,fmt(positive.length/rows.length*100)+'% дней с отметками · '+period(rows.map(x=>x.date)));const reasons=new Map();const labels={work:'Работа',food:'Еда',relationship:'Отношения',money:'Деньги',health:'Здоровье',sport:'Спорт',fatigue:'Усталость',sleep:'Сон',fasting:'Голодание',other:'Другое'};for(const x of rows)for(const s of arr(x.samples))if(labels[s.reason])reasons.set(s.reason,num(reasons.get(s.reason))+1);const top=[...reasons].sort((a,b)=>b[1]-a[1])[0];if(top)add('Настроение','♡','Чаще отмечаемый фактор',labels[top[0]],fmt(top[1])+' отметок с этим фактором')}}
 if(d.habits){const c=Object.entries(d.habits.completions||{}).filter(([date])=>year(date)),f=Object.entries(d.habits.failures||{}).filter(([date])=>year(date));const done=sum(c,x=>arr(x[1]).length),missed=sum(f,x=>arr(x[1]).length),byId=new Map();for(const [,ids] of c)for(const id of arr(ids))byId.set(id,num(byId.get(id))+1);add('Привычки','✓','Выполнено привычек',fmt(done),fmt(c.length)+' дней с выполнениями · '+period(c.map(x=>x[0])));if(done+missed)add('Привычки','%','Доля выполненных отметок',fmt(done/(done+missed)*100)+'%',fmt(missed)+' невыполненных отметок; не учитывает дни без записи');const best=[...byId].sort((a,b)=>b[1]-a[1])[0],habit=arr(d.habits.habits).find(x=>x.id===best?.[0]);if(habit)add('Привычки','★','Самая регулярная привычка',habit.name,fmt(best[1])+' выполнений')}
 if(d.supplements){const items=arr(d.supplements.items),intakes=items.flatMap(x=>arr(x.intakes)).filter(x=>year(x.date)),skips=items.flatMap(x=>arr(x.skips)).filter(x=>year(x.date));count('БАДы','＋','Приёмов БАДов и витаминов',intakes,period(intakes.map(x=>x.date)));count('БАДы','◷','Отметок пропуска',skips,'По сохранённой истории');const ranked=items.map(x=>[x.name,arr(x.intakes).filter(y=>year(y.date)).length]).sort((a,b)=>b[1]-a[1]);if(ranked[0]?.[1])add('БАДы','✦','Чаще всего принималось',ranked[0][0],fmt(ranked[0][1])+' отметок')}
 if(d.fasting){const h=arr(d.fasting.history).filter(x=>year(x.endedAt));count('Голодание','◷','Завершённых голоданий',h,'Последние до 200 записей · '+period(h.map(x=>key(x.endedAt))));if(h.length){add('Голодание','◴','Всего часов голодания',hours(sum(h,x=>x.durationMinutes)),'По завершённым сессиям');add('Голодание','★','Самое длительное голодание',hours(Math.max(...h.map(x=>num(x.durationMinutes)))),fmt(h.filter(x=>x.goalReached).length)+' сессий с достигнутой целью')}}
 if(d.meditation){const h=arr(d.meditation.history).filter(x=>year(x.endedAt));count('Медитация','◉','Сеансов медитации',h,period(h.map(x=>key(x.endedAt))));if(h.length)add('Медитация','◷','Время медитации',fmt(sum(h,x=>x.durationSeconds)/60)+' мин','Самый длинный сеанс: '+fmt(Math.max(...h.map(x=>num(x.durationSeconds)))/60)+' мин')}
 if(d.health){const w=arr(d.health.weights).filter(x=>year(x.at)).sort((a,b)=>a.at.localeCompare(b.at));if(w.length)add('Здоровье','◈','Последний записанный вес',fmt(w.at(-1).kg)+' кг',w.length>1?'Изменение между записями: '+fmt(num(w.at(-1).kg)-num(w[0].kg))+' кг · '+period(w.map(x=>key(x.at))):'Одна запись за год');const check=Object.entries(d.health.checkins||{}).filter(([date])=>year(date));count('Здоровье','♡','Дней с отметками самочувствия',check,period(check.map(x=>x[0])));for(const [field,title] of [['stress','Средняя отметка стресса'],['energy','Средняя отметка энергии'],['mood','Средняя оценка настроения']]){const rows=check.filter(([,x])=>typeof x[field]==='number'&&Number.isFinite(x[field]));if(rows.length)add('Здоровье','◉',title,fmt(sum(rows,x=>x[1][field])/rows.length),fmt(rows.length)+' оценок; самооценка, не диагноз')}const s=arr(d.health.symptoms).filter(x=>year(x.startedAt));if(s.length)count('Здоровье','＋','Записей о симптомах',s,'По личному журналу, без медицинских выводов')}
 if(actor==='Диана'&&d.cycle){const h=arr(d.cycle.historyStarts).filter(year);count('Цикл','◉','Отмеченных начал цикла',h,'Только личная история · '+period(h));if(h.length>1){const dates=h.slice().sort(),days=(Date.parse(dates.at(-1))-Date.parse(dates[0]))/86400000/(h.length-1);add('Цикл','◷','Средний интервал между отметками',fmt(days)+' дн.','По записанным началам, не прогноз')}}
 if(d.cbt){const runs=arr(d.cbt.runs),entries=runs.flatMap(r=>Object.values(r.days||{}).flatMap(row=>arr(row.entries).length?row.entries:[row])).filter(e=>year(e.answerUpdatedAt||e.savedAt||e.updatedAt||e.startedAt)&&e.answers&&Object.values(e.answers).some(v=>typeof v==='string'?v.trim():Array.isArray(v)?v.length:v===true||typeof v==='number'));count('КПТ','✎','Записей в дневнике КПТ',entries,'Только сохранённые записи; не оценка эффекта терапии')}
 if(d.tasks){const rows=arr(d.tasks).filter(x=>year(x.completedAt));count('Календарь','✓','Завершено личных дел',rows,'Архив личных дел хранится около двух месяцев · '+period(rows.map(x=>key(x.completedAt))))}
 if(d.sharedTasks){const rows=arr(d.sharedTasks).filter(x=>x.actor===actor&&!x.reopened&&year(x.at));count('Календарь','✓','Завершено совместных дел',rows,'Лично отмеченные завершения из доступного архива')}
 if(d.score){const h=arr(d.score.history).filter(x=>x.actor===actor&&year(x.dateKey||x.createdAt));add('Звёзды','★','Заработано звёзд за всё время',fmt(num(d.score.lifetimeEarned?.[actor])/10),'Накопительный счётчик без разбивки по годам');add('Звёзды','★','Звёзд сейчас',fmt(num(d.score.balances?.[actor])/10),'Текущий баланс');add('Звёзды','✦','Получено за доступный период',fmt(sum(h.filter(x=>x.kind==='earn'),x=>x.units)/10),'История звёзд хранится 30 дней · '+period(h.map(x=>key(x.dateKey||x.createdAt))))}
 if(d.products){const h=arr(d.products.history).filter(x=>x.boughtBy===actor&&year(x.boughtAt));count('Покупки','▣','Куплено позиций из списка',h,period(h.map(x=>key(x.boughtAt))));const cats=new Map();for(const x of h)if(x.category)cats.set(x.category,num(cats.get(x.category))+1);const best=[...cats].sort((a,b)=>b[1]-a[1])[0];if(best)add('Покупки','✦','Чаще покупалась категория',best[0],fmt(best[1])+' позиций')}
 if(d.wishes){const w=arr(d.wishes.items).filter(x=>x.owner===actor&&year(x.createdAt));count('Желания','♡','Желаний добавлено и сохранено',w,'Из сохранившихся желаний 2026 года');count('Желания','✓','Из них исполнено',w.filter(x=>x.done),'Текущая отметка исполнения')}
 if(d.saves){const rows=arr(d.saves.items).filter(x=>x.actor===actor&&year(x.createdAt));count('Сохранённое','▣','Сохранённых материалов',rows,'Из материалов, оставшихся в коллекции')}
 if(d.savedIdeas){const rows=arr(d.savedIdeas.items).filter(x=>x.savedBy===actor&&year(x.createdAt));count('Сохранённое','♡','Рецептов и идей для свиданий',rows,'Сохранившиеся записи 2026 года')}
 if(d.notes){add('Заметки','✎','Личных заметок в списке',fmt(d.notes.count),'Текущий список; дата создания старых заметок не сохранялась')}
 if(d.sharedNotes){const rows=arr(d.sharedNotes.notes).filter(x=>x.author===actor);count('Заметки','✎','Общих заметок твоего авторства',rows,'Сохранившиеся общие заметки, без удалённых')}
 if(d.questions){const rows=arr(d.questions).filter(x=>year(x.answers?.[actor]?.answeredAt));count('Отношения','♡','Ответов на вопросы дня и недели',rows,'По доступным сохранённым ответам');count('Отношения','♡','Вопросов, на которые ответили оба',rows.filter(x=>year(x.answers?.[actor==='Рустам'?'Диана':'Рустам']?.answeredAt)),'Совместный показатель')}
 if(d.lulu){const w=arr(d.lulu.walksMonth).filter(x=>x.actor===actor&&year(x.walkedAt));count('Лулу','♡','Прогулок с Лулу',w,'Только текущий месяц: прошлые месяцы не сохраняются')}
 if(d.care){const rows=arr(d.care.records).filter(x=>x.actor===actor&&year(x.data?.date||x.data?.start));count('Лулу','＋','Записей по уходу за Лулу',rows,'По сохранённым датированным процедурам и записям')}
 if(actor==='Рустам'&&d.car){const c=d.car,h=arr(c.mileageHistory).filter(x=>year(x.at)).sort((a,b)=>a.at.localeCompare(b.at));if(c.uniMileage&&Number.isFinite(c.uniMileage.yearKm))add('Машина','↗','Пробег за год по синхронизации',fmt(c.uniMileage.yearKm)+' км','По данным подключённого устройства');else if(h.length>1&&h.at(-1).mileage>=h[0].mileage)add('Машина','↗','Пробег между записями',fmt(h.at(-1).mileage-h[0].mileage)+' км',period(h.map(x=>key(x.at))));if(c.mileage!=null)add('Машина','◈','Последний общий пробег',fmt(c.mileage)+' км','Показание одометра');const r=arr(c.repairArchive).filter(x=>year(x.repairedAt));count('Машина','⚙','Записей о ремонте',r,'По доступному архиву ремонтов');if(r.some(x=>x.repairCost!=null))add('Машина','₽','Записанная стоимость ремонтов',rub(sum(r,x=>x.repairCost)),'Только ремонты с указанной стоимостью')}
 if(d.duel?.round)add('Игры','×','Раунды крестиков-ноликов',fmt(d.duel.round),'Счётчик сохранённой комнаты, не годовая статистика');
 if(d.battle?.round)add('Игры','◈','Раунды морского боя',fmt(d.battle.round),'Счётчик сохранённой комнаты, не годовая статистика');
 if(d.album&&Number.isFinite(d.album.totalCount))add('Отношения','▧','Фото в общем альбоме',fmt(d.album.totalCount),'Последнее сохранённое состояние альбома');
 return cards;
}
function campaignWindow(now){const windows=[['2026-12-04T21:14:00+03:00','2026-12-07T21:14:00+03:00'],['2026-12-30T00:00:00+03:00','2027-01-01T00:00:00+03:00']];return windows.map(([s,e])=>({start:Date.parse(s),end:Date.parse(e)})).find(w=>now>=w.start&&now<w.end)||null}
function campaignActive(now){return !!campaignWindow(now)}
async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store');res.setHeader('Vary','Cookie');
 if(req.method!=='POST')return res.status(405).json({ok:false,error:'method-not-allowed'});
 const auth=require('./rudi-request-auth.cjs');let actor;
 try{actor=auth.authorizeRequest(req,req.body?.initData).actor}catch(e){return res.status(auth.statusForError(e)).json({ok:false,error:'auth-required'})}
 if(!['Рустам','Диана'].includes(actor)||req.body?.expectedActor!==actor)return res.status(403).json({ok:false,error:'actor-mismatch'});
 const now=Date.now();if(!campaignActive(now))return res.status(410).json({ok:false,error:'recap-expired'});
 const client=require('./rudi-state-client.cjs').createRudiStateClient(),read=require('./rudi-auth-db.cjs').readAppState,cache=namespace=>require('./strict-runtime-cache.cjs').createStrictRuntimeCache({namespace});
 const readers={
 fin:async()=>{const f=require('./finance-store.cjs');return f.viewState(await f.readFinanceState(),actor)},
 mood:()=>require('./daily-mood-store.cjs').readMoodHistory(actor),
 habits:()=>require('./habit-tracker-store.cjs').readHabits(actor),
 supplements:()=>require('./supplements-store.cjs').readSupplements(actor),
 fasting:async()=>{const f=require('./fasting-store.cjs');return f.normalizeState(await cache(f.NAMESPACE).get(actor==='Диана'?'diana':'rustam'))},
 meditation:()=>require('./meditation-store.cjs').read(actor),
 health:()=>require('./personal-center-store.cjs').read(actor),
 cbt:()=>read(actor,'cbt-program-v1'),
 tasks:()=>require('./completed-task-history.cjs').readCompletedTasks(actor),
 sharedTasks:async()=>{const ns=require('./shared-native-tasks.cjs').DONE_NS;const months=Array.from({length:12},(_,i)=>'2026-'+String(i+1).padStart(2,'0')).filter(m=>m<=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit'}).format(new Date(now)));const all=[];for(let i=0;i<months.length;i+=3){const rows=await Promise.all(months.slice(i,i+3).map(m=>client.list(ns+m)));all.push(...rows.flat().map(x=>x.value))}return all},
 score:async()=>{const s=require('./score-store.cjs');return s.normalizeState(await cache(s.NAMESPACE).get(s.STATE_KEY),{now})},
 products:()=>require('./product-list-store.cjs').readProductListRaw(),
 wishes:()=>require('./wishlist-store.cjs').readWishlist(),
 saves:()=>require('./smart-saves-store.cjs').readSmartSaves(),
 savedIdeas:()=>require('./saved-items-store.cjs').readSavedItems(),
 notes:async()=>{const [index,home]=await Promise.all([read(actor,'home-notes-index-v1'),read(actor,'home-note-v1')]);return {count:new Set((index?.ids||[]).filter(id=>id!=='home')).size+Number(!!(home&&!home.deleted&&(home.text||home.title||home.images?.length)))}},
 sharedNotes:async()=>(await client.getRecord('rudi-shared-notes-v1','index'))?.value||{notes:[]},
 questions:async()=>{const s=require('./daily-question-store.cjs');return (await cache(s.NAMESPACE).list()).map(x=>x.value).filter(x=>x?.date&&x?.answers)},
 lulu:async()=>{const s=require('./lulu-store.cjs');return s.normalizeLuluState(await cache(s.NAMESPACE).get(s.STATE_KEY),now)},
 care:()=>require('./lulu-care-store.cjs').readLuluCare(),
 duel:()=>cache('rudi-duel-tictactoe-v1').get('pair'),
 battle:()=>cache('rudi-sea-battle-v1').get('pair'),
 album:()=>cache('rudi-shared-album-v1').get('album-latest')
 };
 if(actor==='Рустам'){readers.archive=()=>require('./coinkeeper-history.cjs').overview(actor);readers.car=()=>require('./car-store.cjs').readCarState()}else readers.cycle=()=>require('./cycle-store.cjs').readCycleState();
 const d={},unavailable=[];const queue=Object.entries(readers);let cursor=0;
 await Promise.all(Array.from({length:5},async()=>{while(cursor<queue.length){const [k,fn]=queue[cursor++];try{d[k]=await fn()}catch(_){unavailable.push(k)}}}));
 const metrics=allMetrics(d,actor,now);return res.status(200).json({ok:true,actor,metrics,partial:unavailable.length>0,unavailableCount:unavailable.length});
}
module.exports=handler;module.exports.allMetrics=allMetrics;
