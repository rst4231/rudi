/* RUDI meditation: one actor per session, server-backed timer and calm full-page UI */
(()=>{'use strict';
const API='/api/meditation',GOALS=[5,10,20,30,60],ACTORS=['Рустам','Диана'];
const $=id=>document.getElementById(id);
let actor='',state=null,partner=null,quote=null,page=null,clock=0,busy=false,goal=10,lastPartnerFetch=0,fetching=false,lastFinishAttempt=0,wakeLock=null,wakeLockPending=false;
let todayProgress={};
const SAD_MOODS=new Set(['sadness','anger','fatigue','boredom']);
const formatDailyTime=minutes=>{const n=Math.max(0,Math.round(Number(minutes)||0));return n>=60?Math.floor(n/60)+' ч'+(n%60?' '+n%60+' мин':''):n+' мин'};
const initData=()=>String(window.Telegram?.WebApp?.initData||'');
const actorFromPage=()=>String(document.body?.dataset?.rudiActor||'');
const key=s=>'rudi:meditation:'+actor+':'+s;
const pref=()=>{try{return localStorage.getItem(key('sound'))!=='off'}catch{return true}};
const moscowDateFormat=new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
const moscowDate=value=>moscowDateFormat.format(new Date(value));
const minuteFormat=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:1});
const minuteText=minutes=>minuteFormat.format(Number(minutes)||0)+' мин';
const text=(id,v)=>{const e=$(id),next=String(v??'');if(e&&e.textContent!==next)e.textContent=next};
async function request(operation,payload={}){
 const res=await fetch(API,{method:'POST',cache:'no-store',credentials:'same-origin',
  headers:{'content-type':'application/json'},body:JSON.stringify({initData:initData(),operation,...payload})});
 const data=await res.json().catch(()=>({}));
 if(!res.ok||!data.ok)throw Error(data.error||'Ошибка соединения');
 return data;
}
function ensurePage(){
 if(page)return page;
 page=document.createElement('section');page.id='meditationPage';page.className='rudi-meditation-page';
 page.hidden=true;page.setAttribute('role','region');page.setAttribute('aria-label','Медитация');
 page.innerHTML=`
  <header class="rudi-app-page-head personal-tool-page-head fasting-page-head meditation-head">
   <button id="meditationBack" class="fasting-back-button rudi-app-page-back" type="button" aria-label="Назад"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg></button>
   <div class="fasting-page-title"><h1>Медитация</h1></div>
  </header>
  <div class="meditation-scroll">
   <article class="meditation-intro"><span class="meditation-overline">Время для себя</span><h2>Вернись к дыханию</h2></article>
   <figure class="meditation-quote" id="meditationQuote"><span class="meditation-quote-mark" aria-hidden="true">“</span><blockquote id="meditationQuoteText">Тишина начинается с одного вдоха.</blockquote><figcaption id="meditationQuoteAuthor">Мысль дня</figcaption></figure>
   <section class="meditation-timer-panel" aria-label="Таймер">
    <div class="meditation-orbit" id="meditationOrbit"><div class="meditation-orbit-glow"></div><div class="meditation-orbit-core">
       <span id="meditationBreathHint">Вдох · выдох</span><strong id="meditationTime">10:00</strong><span id="meditationTimerHint">Выберите длительность</span></div></div>
    <div class="meditation-durations" id="meditationDurations" role="group" aria-label="Длительность медитации">
      ${GOALS.map(v=>'<button type="button" data-med-goal="'+v+'" aria-pressed="'+(v===10)+'">'+v+' мин</button>').join('')}
    </div>
    <button id="meditationStart" class="meditation-primary" type="button">Начать медитацию</button>
    <button id="meditationStop" class="meditation-secondary" type="button" hidden>Завершить и сохранить время</button>
    <label class="meditation-sound"><input type="checkbox" id="meditationSound" checked><span>Мягкий колокольчик в конце</span></label>
    <p id="meditationStatus" class="meditation-status" role="status" aria-live="polite"></p><p id="meditationOfflineSync" class="meditation-status" role="status" aria-live="polite" hidden></p>
   </section>
   <section class="meditation-stats" aria-label="Статистика">
    <div><span>Сеансов</span><strong id="meditationCount">0</strong></div><div><span>Минут</span><strong id="meditationTotal">0</strong></div>
    <div><span>Дней подряд</span><strong id="meditationStreak">0</strong></div>
   </section>
   <details id="meditationBenefitsCard" class="meditation-history-card meditation-benefits-card">
    <summary><span><strong>Зачем медитировать?</strong><small>5 фактов из научных исследований</small></span><span aria-hidden="true">⌄</span></summary>
    <ol class="meditation-benefits-list">
     <li><b>Тревожность.</b> Регулярная практика осознанности может уменьшать симптомы тревоги.</li>
     <li><b>Подавленное настроение.</b> В исследованиях отмечено умеренное снижение симптомов депрессии.</li>
     <li><b>Стресс.</b> Медитация может помогать воспринимать стресс спокойнее; сила эффекта зависит от программы.</li>
     <li><b>Сон.</b> Некоторые исследования связывают практику с улучшением качества сна и уменьшением бессонницы.</li>
     <li><b>Хроническая боль.</b> Осознанность иногда помогает справляться с болью, хотя результаты исследований неоднородны.</li>
    </ol>
    <p class="meditation-benefits-source">Источники: <a href="https://www.nccih.nih.gov/health/tips/8-things-to-know-about-meditation-and-mindfulness" target="_blank" rel="noopener noreferrer">NCCIH</a> и <a href="https://pubmed.ncbi.nlm.nih.gov/24395196/" target="_blank" rel="noopener noreferrer">JAMA Internal Medicine</a>. Эффекты индивидуальны, медитация не заменяет лечение.</p>
   </details>
   <details id="meditationHistoryCard" class="meditation-history-card">
    <summary><span><strong>История медитаций</strong><small>Фактическое время каждого сеанса</small></span><span aria-hidden="true">⌄</span></summary>
    <div id="meditationHistoryList" class="meditation-history-list"><p>Сеансов пока нет</p></div>
   </details>
  </div>`;
 document.body.appendChild(page);
 window.RudiMeditationAudio?.mount(page);
 $('meditationBack').addEventListener('click',close);
 // Edge swipe right exits the full-page meditation view on iPhone/PWA.
 let edgeSwipe=null;
 page.addEventListener('touchstart',event=>{
  if(page.hidden||event.touches.length!==1){edgeSwipe=null;return;}
  const finger=event.touches[0];
  edgeSwipe=finger.clientX<=110?{x:finger.clientX,y:finger.clientY}:null;
 },{passive:true});
 page.addEventListener('touchend',event=>{
  if(!edgeSwipe||page.hidden)return;
  const start=edgeSwipe;edgeSwipe=null;
  const finger=event.changedTouches[0];if(!finger)return;
  const dx=finger.clientX-start.x,dy=finger.clientY-start.y;
  if(dx>=65&&Math.abs(dx)>Math.abs(dy)*1.35){
   if(event.cancelable)event.preventDefault();
   close();
  }
 },{passive:false});
 page.addEventListener('touchcancel',()=>{edgeSwipe=null},{passive:true});
 $('meditationDurations').addEventListener('click',event=>{const b=event.target.closest('[data-med-goal]');if(!b||state?.active)return;goal=Number(b.dataset.medGoal);render()});
 $('meditationStart').addEventListener('click',()=>void start());
 $('meditationStop').addEventListener('click',()=>void stop(false));
 $('meditationSound').addEventListener('change',event=>{try{localStorage.setItem(key('sound'),event.target.checked?'on':'off')}catch{}});
 document.addEventListener('visibilitychange',()=>{void syncWakeLock();syncClock();if(!document.hidden&&page&&!page.hidden){renderClock();void autoFinish()}});
 // Restore screen wake lock when returning to the meditation page on mobile.
 window.addEventListener('pageshow',()=>{if(page&&!page.hidden){void syncWakeLock();syncClock();renderClock();void autoFinish()}});
 window.addEventListener('online',()=>{if(!page?.hidden)void load()});
 window.addEventListener('rudi-content-network-recovered',()=>{if(!page?.hidden)void load()});
 window.addEventListener('rudi-content-operation-synced',e=>{
  if(e.detail?.actor===actor&&e.detail?.area==='meditation'&&!page?.hidden){
   void window.rudiOfflineContent?.pending?.('wellness').then(rows=>{
    if(!rows.some(x=>x.data?.area==='meditation'))void load();
   });
  }
 });
 window.addEventListener('keydown',event=>{if(event.key==='Escape'&&!page.hidden)close()});
 return page;
}
async function syncWakeLock(){
 const needed=Boolean(state?.active)&&!document.hidden&&!page?.hidden;
 if(!needed){if(wakeLock){const lock=wakeLock;wakeLock=null;try{await lock.release()}catch{}}return;}
 if(wakeLock||wakeLockPending||!navigator.wakeLock?.request)return;
 wakeLockPending=true;
 try{const lock=await navigator.wakeLock.request('screen');
  if(!state?.active||document.hidden){await lock.release();return;}
  wakeLock=lock;lock.addEventListener('release',()=>{if(wakeLock===lock)wakeLock=null});
 }catch{}finally{wakeLockPending=false}
}
function syncClock(){
 const needed=Boolean(state?.active)&&Boolean(page&&!page.hidden)&&!document.hidden;
 if(needed&&!clock)clock=setInterval(()=>{renderClock();void autoFinish()},300);
 else if(!needed&&clock){clearInterval(clock);clock=0;}
}
function status(t){text('meditationStatus',t||'')}
function renderClock(){
 if(!page||page.hidden)return;
 const a=state?.active,started=a?Date.parse(a.startedAt):0;
 const elapsed=a?Math.max(0,(Date.now()-started)/1000):0;
 const duration=(a?a.goalMinutes:goal)*60;
 const remain=a?Math.max(0,Math.ceil(duration-elapsed)):duration;
 const mm=String(Math.floor(remain/60)).padStart(2,'0'),ss=String(remain%60).padStart(2,'0');
 text('meditationTime',mm+':'+ss);
 text('meditationBreathHint',a?'Дыши спокойно':'Вдох · выдох');
 text('meditationTimerHint',a?'Осталось до окончания':'Выбери своё время');
 $('meditationOrbit')?.classList.toggle('is-active',Boolean(a));
 window.RudiMeditationAudio?.tick(a);
}
function render(){
 if(!page)return;
 renderClock();syncClock();void syncWakeLock();
 for(const btn of page.querySelectorAll('[data-med-goal]')){
  btn.setAttribute('aria-pressed',Number(btn.dataset.medGoal)===(state?.active?.goalMinutes||goal)?'true':'false');
  btn.disabled=Boolean(state?.active)||busy;
 }
 $('meditationStart').hidden=Boolean(state?.active);
 $('meditationStop').hidden=!state?.active;
 $('meditationStart').disabled=busy;$('meditationStop').disabled=busy;
 $('meditationSound').checked=pref();
 const stats=state?.stats||{sessions:0,totalMinutes:0,streak:0};
 text('meditationCount',stats.sessions);text('meditationTotal',minuteText(stats.totalMinutes));text('meditationStreak',stats.streak);
 window.RudiMeditationAudio?.refreshProgram();
 const history=$('meditationHistoryList');history.replaceChildren();
 if(!state?.history?.length){const p=document.createElement('p');p.textContent='Здесь появятся ваши медитации';history.appendChild(p)}
 else for(const row of state.history.slice(0,100)){
  const line=document.createElement('div');line.className='meditation-history-row';
  const left=document.createElement('span'),right=document.createElement('strong');
  const date=document.createElement('b');date.textContent=moscowDate(row.endedAt);
  const tag=document.createElement('small');const pLabel=window.RudiMeditationAudio?.labelFor(row.id);tag.textContent=(pLabel?pLabel+' · ':'')+(row.completed?'Завершена':'Остановлена раньше');
  left.append(date,tag);right.textContent=minuteText(Number(row.durationSeconds||0)/60)+(Number(row.rewardPoints)>0?' · +'+String(row.rewardPoints).replace('.',',')+' ⭐':'');
  line.append(left,right);history.appendChild(line);
 }
 if(quote){
  text('meditationQuoteText',quote.text);
  text('meditationQuoteAuthor',quote.author);
 }
}
function meditationSnapshot(){return {actor,meditation:state,partner,quote}}
function showSnapshot(data){
 if(!data||data.actor!==actor)return false;
 state=data.meditation||{active:null,history:[],stats:{}};
 partner=data.partner||null;quote=data.quote||null;
 window.RudiMeditationAudio?.onState(state.active);
 todayProgress[actor]={todaySessions:state.stats?.todaySessions||0,todayMinutes:state.stats?.todayMinutes||0};
 if(partner?.actor)todayProgress[partner.actor]={todaySessions:partner.todaySessions||0,todayMinutes:partner.todayMinutes||0};
 render();updatePartner();return true;
}
function localStats(next){
 const history=next.history||[],today=new Date().toLocaleDateString('en-CA',{timeZone:'Europe/Moscow'});
 const todayRows=history.filter(x=>new Date(x.endedAt).toLocaleDateString('en-CA',{timeZone:'Europe/Moscow'})===today);
 const prev=next.stats||{};
 return {...prev,sessions:history.length,totalMinutes:Math.round(history.reduce((n,x)=>n+Number(x.durationSeconds||0),0)/6)/10,
  todaySessions:todayRows.length,todayMinutes:Math.round(todayRows.reduce((n,x)=>n+Number(x.durationSeconds||0),0)/6)/10};
}
async function load(){
 if(!actor||fetching)return;fetching=true;
 const who=actor,offline=window.rudiOfflineContent;
 try{
  const local=await offline?.cached?.('meditation').catch(()=>null);
  if(who!==actor)return;
  if(local)showSnapshot(local);
  else{state={active:null,history:[],stats:{sessions:0,totalMinutes:0,todaySessions:0,todayMinutes:0,streak:0}};render()}
  const pending=await offline?.pending?.('wellness')||[];
  if(pending.some(x=>x.data?.area==='meditation')){
   status('Ожидает синхронизации');
   if(!offline?.isOffline?.())void offline.flush();
   return;
  }
  if(offline?.isOffline?.()){status(local?'Офлайн · сохранённые сеансы':'Офлайн · начни первый сеанс');return}
  const data=await request('state');
  if(who!==actor)return;
  showSnapshot(data);
  await offline?.capture?.('meditation',meditationSnapshot()).catch(()=>{});
  status('');await autoFinish();
 }catch(_){status(state?'Офлайн · локальная копия':'Нет сохранённых сеансов')}
 finally{fetching=false}
}
function notifyComplete(){
 try{window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.('success')}catch{}
 try{navigator.vibrate?.([90,90,160])}catch{}
 if(!pref()||document.hidden)return;
 try{
  const AudioContext=window.AudioContext||window.webkitAudioContext;
  if(!AudioContext)return;
  const context=new AudioContext();
  const t=context.currentTime;
  for(const [offset,hz] of [[0,660],[.28,880]]){
   const osc=context.createOscillator(),gain=context.createGain();
   osc.type='sine';osc.frequency.value=hz;
   gain.gain.setValueAtTime(0.0001,t+offset);
   gain.gain.exponentialRampToValueAtTime(.11,t+offset+.035);
   gain.gain.exponentialRampToValueAtTime(.0001,t+offset+1.4);
   osc.connect(gain);gain.connect(context.destination);
   osc.start(t+offset);osc.stop(t+offset+1.45);
  }
  setTimeout(()=>context.close().catch(()=>{}),2600);
 }catch{}
}
async function start(){
 if(busy||state?.active)return;
 const offline=window.rudiOfflineContent;
 if(!offline?.actor?.())return status('Дождись входа в RUDI');
 window.RudiMeditationAudio?.prime();
 busy=true;status('Сохраняю на устройстве…');render();
 try{
  const id=window.crypto?.randomUUID?.()||('med-'+Date.now()),startedAt=new Date().toISOString();
  const next={...(state||{}),active:{id,startedAt,goalMinutes:goal}};
  await offline.commitWellness('meditation','start',{goalMinutes:goal,activeId:id,startedAt},
    'meditation',{...meditationSnapshot(),meditation:next});
  state=next;window.RudiMeditationAudio?.remember(id);window.RudiMeditationAudio?.onStarted(id);
  render();status('Ожидает синхронизации');
  if(!offline.isOffline())void offline.flush();
 }catch(error){window.RudiMeditationAudio?.onFinish();status('Не удалось сохранить на устройстве: '+error.message)}
 finally{busy=false;render()}
}
async function stop(auto){
 if(busy||!state?.active)return;
 const offline=window.rudiOfflineContent;
 if(auto)lastFinishAttempt=Date.now();
 const active=state.active,endedAt=new Date(Math.min(Date.now(),Date.parse(active.startedAt)+
  (auto?active.goalMinutes*60000:24*3600000))).toISOString();
 const seconds=Math.max(0,Math.floor((Date.parse(endedAt)-Date.parse(active.startedAt))/1000));
 const session=seconds>=60?{id:active.id,startedAt:active.startedAt,endedAt,goalMinutes:active.goalMinutes,
  durationSeconds:seconds,completed:seconds>=active.goalMinutes*60,rewardPoints:0}:null;
 const next={...state,active:null,history:session?[session,...(state.history||[])]:[...(state.history||[])]};
 next.stats=localStats(next);
 busy=true;status('Сохраняю на устройстве…');render();
 try{
  await offline.commitWellness('meditation','finish',{activeId:active.id,auto,endedAt},
    'meditation',{...meditationSnapshot(),meditation:next});
  state=next;window.RudiMeditationAudio?.onFinish();render();
  status('Ожидает синхронизации');
  todayProgress[actor]={todaySessions:state.stats?.todaySessions||0,todayMinutes:state.stats?.todayMinutes||0};
  document.dispatchEvent(new Event('rudi:calendar-recap-dirty'));
  updateNudges();if(session?.completed)notifyComplete();updatePartner();
  if(!offline.isOffline())void offline.flush();
 }catch(error){status('Не удалось сохранить сеанс на устройстве: '+error.message)}
 finally{busy=false;render()}
}
async function autoFinish(){
 if(busy||!state?.active)return;
 if(Date.now()-Date.parse(state.active.startedAt)>=state.active.goalMinutes*60000&&
  Date.now()-lastFinishAttempt>30000)await stop(true);
}
function open(){
 const current=actorFromPage();if(!ACTORS.includes(current))return;
 actor=current;ensurePage();
 window.RudiMeditationAudio?.onActor(actor);
 window.RudiMeditationAudio?.onState(null);
 page.hidden=false;document.body.classList.add('meditation-page-open');
 window.scrollTo({top:0,behavior:'instant'});
 state=null;quote=null;partner=null;status('Загружаю…');
 render();
 const loading=load();
 try{window.Telegram?.WebApp?.HapticFeedback?.selectionChanged?.()}catch{}
 return loading;
}
let quickStartBusy=false;
async function quickStart(){
 if(quickStartBusy)return;
 quickStartBusy=true;
 goal=10;
 try{
  await open();
  if(!page||page.hidden)return;
  if(!state){status('Не удалось проверить сеанс. Попробуй ещё раз.');return;}
  if(state.active){status('Медитация уже запущена');return;}
  await start();
 }finally{quickStartBusy=false;}
}
function close(){
 if(!page)return;page.hidden=true;syncClock();document.body.classList.remove('meditation-page-open');window.RudiMeditationAudio?.onClose();void syncWakeLock();updatePartner();
}
function updatePartner(){
 if(!actor||!partner)return;
 const id=partner.actor==='Рустам'?'homeRustamDetails':'homeDianaDetails';
 const detail=$(id);if(!detail)return;
 let card=detail.querySelector('#meditationPartnerSummary');
 if(!card){card=document.createElement('div');card.id='meditationPartnerSummary';card.className='meditation-partner-summary';const expense=detail.querySelector('#homePartnerLastExpense');const supplements=detail.querySelector('.profile-supplement-intakes');const anchor=expense||supplements;if(anchor)anchor.insertAdjacentElement('afterend',card);else detail.appendChild(card)}
 const count=Number(partner.todaySessions||0),minutes=Number(partner.todayMinutes||0);
 const meditated=count>0&&minutes>0;
 card.dataset.meditatedToday=String(meditated);
 card.hidden=!meditated;
 card.textContent='🧘 '+formatDailyTime(minutes);
 updateNudges();
}
async function refreshPartner(){
 const current=actorFromPage();if(!ACTORS.includes(current))return;
 if(actor!==current){actor=current;state=null;partner=null;lastPartnerFetch=0}
 if(Date.now()-lastPartnerFetch<90*1000)return;
 lastPartnerFetch=Date.now();
 try{
  const data=await request('overview');
  partner={actor:actor==='Рустам'?'Диана':'Рустам',...(data.summary?.[actor==='Рустам'?'Диана':'Рустам']||{})};
  todayProgress=data.summary||{};
  updatePartner();updateNudges();
 }catch{}
}
function updateNudges(){
 // Never show a partner's mood reminder on the signed-in user's home.
 const current=actorFromPage();
 for(const who of ACTORS){
  if(who!==current)$(who==='Рустам'?'meditationMoodNudgeRustam':'meditationMoodNudgeDiana')?.remove();
 }
 const id=current==='Диана'?'meditationMoodNudgeDiana':'meditationMoodNudgeRustam';
 let notice=$(id);
 if(document.body.dataset.appTab!=='home'||!ACTORS.includes(current)){
  if(notice)notice.hidden=true;
  return;
 }
 const tile=$(current==='Рустам'?'homeRustamTile':'homeDianaTile');
 if(!tile?.parentElement){if(notice)notice.hidden=true;return;}
 const mood=String($('moodCurrentButton')?.dataset.mood||'');
 const progress=todayProgress[current];
 const show=Boolean(progress)&&SAD_MOODS.has(mood)&&Number(progress.todaySessions||0)===0;
 if(!show){if(notice)notice.hidden=true;return;}
 if(!notice){notice=document.createElement('div');notice.id=id;notice.className='meditation-mood-nudge';}
 // The global tab router changes [data-app-tab-section]. Keep this hint independent
 // so it cannot be re-shown by the router when mood or meditation changes.
 notice.textContent='🧘 Сегодня настроение не самое лучшее. Попробуй уделить 5–10 минут медитации — это может помочь успокоиться.';
 notice.hidden=false;
 if(notice.parentElement!==tile.parentElement||notice.nextElementSibling!==tile)tile.parentElement.insertBefore(notice,tile);
}
function reconcile(){
 const current=actorFromPage();
 if(!ACTORS.includes(current))return;
 if(current!==actor){actor=current;lastPartnerFetch=0;state=null;partner=null}
 const fasting=$('fastingProfileButton');
 if(fasting&&fasting.parentElement&&!$('meditationProfileButton')){
  const button=document.createElement('button');
  button.id='meditationProfileButton';button.className='fasting-profile-button partner-mood-value meditation-profile-button';
  button.type='button';button.title='Медитация';button.setAttribute('aria-label','Открыть таймер медитации');
  button.innerHTML='<span class="mood-emoji" aria-hidden="true">🧘</span>';
  fasting.insertAdjacentElement('afterend',button);
  let holdTimer=0,press=null,suppressClickUntil=0;
  const clearHold=()=>{clearTimeout(holdTimer);holdTimer=0;press=null;};
  const beginHold=(id,x,y)=>{
   clearHold();press={id,x,y};
   holdTimer=setTimeout(()=>{
    if(!press)return;
    suppressClickUntil=Date.now()+1600;clearHold();
    void quickStart();
    try{window.Telegram?.WebApp?.HapticFeedback?.impactOccurred?.('medium')}catch{}
   },550);
  };
  // Native callouts can cancel pointer events on iPhone. Use touch events there.
  button.addEventListener('touchstart',event=>{
   if(event.touches.length!==1)return;
   const t=event.touches[0];beginHold(t.identifier,t.clientX,t.clientY);
  },{passive:true});
  button.addEventListener('touchmove',event=>{
   const t=event.touches[0];
   if(press&&t&&t.identifier===press.id&&Math.hypot(t.clientX-press.x,t.clientY-press.y)>12)clearHold();
  },{passive:true});
  button.addEventListener('touchend',clearHold,{passive:true});
  button.addEventListener('touchcancel',clearHold,{passive:true});
  button.addEventListener('pointerdown',event=>{
   if(event.pointerType==='touch'||(event.pointerType==='mouse'&&event.button!==0)||event.isPrimary===false)return;
   beginHold(event.pointerId,event.clientX,event.clientY);
  });
  button.addEventListener('pointermove',event=>{
   if(event.pointerType!=='touch'&&press&&event.pointerId===press.id&&Math.hypot(event.clientX-press.x,event.clientY-press.y)>12)clearHold();
  });
  button.addEventListener('pointerup',event=>{if(event.pointerType!=='touch')clearHold()});
  button.addEventListener('pointercancel',event=>{if(event.pointerType!=='touch')clearHold()});
  button.addEventListener('contextmenu',event=>event.preventDefault());
  button.addEventListener('click',event=>{
   if(Date.now()<suppressClickUntil){event.preventDefault();event.stopImmediatePropagation();return;}
   void open();
  });
 }
 if(document.body.dataset.appTab==='home'){updatePartner();updateNudges();void refreshPartner()}
}
window.RudiMeditation={open,close,reconcile,updateNudges};
window.addEventListener('rudi:mood-updated',updateNudges);
window.addEventListener('rudi:profile-ready',()=>{reconcile();void refreshPartner()});
window.addEventListener('rudi:app-tab-change',event=>{
 updateNudges();
 if(event.detail?.tab==='home'){reconcile();void refreshPartner()}
});
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>{reconcile();setInterval(reconcile,12000)},{once:true});
else{reconcile();setInterval(reconcile,12000)}
})();
