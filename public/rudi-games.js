/* RUDI v4.212: offline personal cognitive and finance trainers. No real money. */
(()=>{'use strict';
const $=id=>document.getElementById(id);
const safe=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const actor=()=>document.body?.dataset?.rudiActor==='Диана'?'Диана':'Рустам';
const storageKey=()=> 'rudi-games-v1:'+actor();
let duelRoom=null,duelTimer=null,duelBusy=false,duelMessage='',duelPresence=null,duelSession='',duelLastHeartbeat=0;
let page=null,mode='home',memoryTimer=null,level=1,sequence='';
function stats(){try{const v=JSON.parse(localStorage.getItem(storageKey())||'{}');return {memory:Number(v.memory)||0}}catch{return {memory:0}}}
function save(patch){const data={...stats(),...patch};try{localStorage.setItem(storageKey(),JSON.stringify(data))}catch{}return data}
function haptic(){try{window.Telegram?.WebApp?.HapticFeedback?.selectionChanged?.()}catch{}}
function header(title,subtitle=''){
 $('rudiGamesTitle').textContent=title;
 $('rudiGamesSubtitle').textContent=subtitle;
}
function section(html){$('rudiGamesContent').innerHTML=html}
function menu(){
 stopDuel();window.RudiGameExtras?.stop?.();mode='home';
 clearTimeout(memoryTimer);memoryTimer=null;
 header('Игры и тренажёры','Твоя игровая комната');
 const s=stats();
 section('<div class="rudi-game-hero"><span class="rudi-games-overline">АРКАДНАЯ ЗОНА · RUDI</span><h2>Выбирай игру ✨</h2></div>'+
  '<div class="rudi-games-stats"><div><small>Память</small><strong>'+s.memory+' ур.</strong></div><div><small>Игроки</small><strong>Р × Д</strong></div><div><small>Игры</small><strong>3</strong></div></div>'+
  '<div class="rudi-games-list">'+
  '<button data-rudi-game="memory" class="rudi-game-card"><span class="rudi-game-glyph">◎</span><span class="rudi-game-card-copy"><b>Тренировка памяти</b><small>Запомни последовательность чисел.</small></span><span class="rudi-game-arrow">›</span></button>'+
  '<button data-rudi-game="thinking" class="rudi-game-card"><span class="rudi-game-glyph">◈</span><span class="rudi-game-card-copy"><b>Тренировка мышления</b><small>Задачи на логику, закономерности и внимательность.</small></span><span class="rudi-game-arrow">›</span></button>'+
  '<button data-rudi-game="battleship" class="rudi-game-card is-duel"><span class="rudi-game-glyph">⚓</span><span class="rudi-game-card-copy"><b>Морской бой · онлайн</b><small>Поле 10×10. Расставь свой флот.</small></span><span class="rudi-game-arrow">›</span></button></div>');
 window.RudiGameExtras?.decorateMenu?.();
}
function memoryShow(){
 mode='memory';
 header('Память','Уровень '+level);
 sequence=Array.from({length:3+level},()=>String(Math.floor(Math.random()*10))).join('');
 section('<div class="rudi-game-work"><small>Уровень '+level+'</small><p>Запомни число. Через несколько секунд оно исчезнет.</p><div id="rudiMemoryNumber" class="rudi-memory-number">'+sequence+'</div>'+
 '<label id="rudiMemoryInputWrap" class="rudi-memory-label" hidden>Какое число было?<input id="rudiMemoryAnswer" type="text" inputmode="none" pattern="[0-9]*" autocomplete="off" maxlength="'+sequence.length+'"></label>'+
 '<div id="rudiMemoryKeypad" class="rudi-memory-keypad" hidden aria-label="Цифровая клавиатура">'+
 [1,2,3,4,5,6,7,8,9,'⌫',0,'Готово'].map(d=>'<button type="button" class="rudi-memory-key" data-memory-key="'+d+'">'+d+'</button>').join('')+'</div>'+
 '<button id="rudiMemoryCheck" class="rudi-game-primary" disabled>Проверить</button><div id="rudiGameMessage" role="status" aria-live="polite"></div></div>');
 const input=$('rudiMemoryAnswer'),button=$('rudiMemoryCheck'),keypad=$('rudiMemoryKeypad');
 const sync=()=>{input.value=input.value.replace(/\D/g,'').slice(0,sequence.length);button.disabled=input.value.length!==sequence.length};
 input.addEventListener('input',sync);
 keypad.addEventListener('click',event=>{
   const key=event.target.closest?.('[data-memory-key]')?.dataset.memoryKey;
   if(!key||input.disabled)return;
   if(key==='Готово'){if(!button.disabled)button.click();else input.blur();return}
   if(key==='⌫')input.value=input.value.slice(0,-1);
   else if(input.value.length<sequence.length)input.value+=key;
   sync();haptic();
 });
 button.addEventListener('click',memoryCheck);
 memoryTimer=setTimeout(()=>{
   if(mode!=='memory'||!page||page.hidden)return;
   $('rudiMemoryNumber').textContent='••••';
   $('rudiMemoryInputWrap').hidden=false;
   keypad.hidden=false;
   // iOS does not reliably show its native keyboard from a delayed focus.
   // Keep the on-screen keypad accessible on every device.
   input.focus({preventScroll:true});
 },Math.min(3800,1500+level*350));
}
function memoryCheck(){
 const guess=String($('rudiMemoryAnswer')?.value||'');
 if(guess===sequence){
   save({memory:Math.max(stats().memory,level)});
   level++;
   $('rudiGameMessage').textContent='Верно! Следующий уровень сложнее.';
   $('rudiMemoryCheck').textContent='Следующий уровень';$('rudiMemoryCheck').disabled=false;
 }else{
   $('rudiGameMessage').textContent='Ответ: '+sequence+'. Хорошая попытка!';
   $('rudiMemoryCheck').textContent='Попробовать снова';$('rudiMemoryCheck').disabled=false;
 }
 $('rudiMemoryAnswer').disabled=true;
 $('rudiMemoryKeypad').hidden=true;
 // Replace the original handler so the next click never resubmits the answer.
 const old=$('rudiMemoryCheck'),fresh=old.cloneNode(true);old.replaceWith(fresh);
 fresh.addEventListener('click',guess===sequence?memoryShow:()=>{level=1;memoryShow()});
}
/* Online duel: active while open, limited polling to protect D1 quotas. */
function stopDuel(){
 if(duelTimer){clearTimeout(duelTimer);duelTimer=null}
 if(duelSession){
  const session=duelSession;duelSession='';duelLastHeartbeat=0;
  void duelRequest('leave',{sessionId:session}).catch(()=>{});
 }
 duelBusy=false;
}
async function duelRequest(operation='get',extra={}){
 const response=await fetch('/api/duel-game',{method:'POST',credentials:'same-origin',cache:'no-store',
  headers:{'content-type':'application/json'},
  body:JSON.stringify({initData:String(window.Telegram?.WebApp?.initData||''),operation,...extra})});
 const result=await response.json().catch(()=>null);
 if(!response.ok||!result?.ok){
  const e=new Error(response.status===401?'Требуется повторный вход':response.status===409?'Игра обновилась, повтори действие':'Не удалось соединиться с игрой');
  e.server=result;e.status=response.status;throw e;
 }
 return result;
}
function duelRender(){
 if(mode!=='duel'||!page||page.hidden)return;
 const actorName=actor(),room=duelRoom,other=actorName==='Рустам'?'Диана':'Рустам';
 header('Крестики-нолики','Рустам × против Дианы ○');
 if(!room){section('<div class="rudi-game-work"><p class="rudi-duel-message">Загружаем общее поле…</p></div>');return}
 const turn=room.turn===actorName,playing=room.status==='playing';
 const message=room.status==='ended'?(room.endedBy===actorName?'Ты завершил'+(actorName==='Диана'?'а':'')+' игру.':room.endedBy+' завершил'+(room.endedBy==='Диана'?'а':'')+' игру.'):
  room.status==='won'?(room.winner===actorName?'Ты победил'+(actorName==='Диана'?'а':'')+'!':room.winner+' победил'+(room.winner==='Диана'?'а':'')):
  room.status==='draw'?'Ничья. Хорошая игра!':
  playing?(turn?'Твой ход':'Ходит '+room.turn):'Игра ещё не началась';
 const status=name=>duelPresence===null?'Проверяем…':duelPresence[name]?'В игре':'Не в игре';
 const cls=name=>duelPresence===null?'is-checking':duelPresence[name]?'is-online':'is-offline';
 const presenceHtml='<div class="rudi-duel-presence" aria-label="Сейчас в игре">'+
  [actorName,other].map(name=>'<span class="rudi-duel-player '+cls(name)+'"><i aria-hidden="true"></i><b>'+safe(name)+'</b><small>'+status(name)+'</small></span>').join('')+'</div>';
 const cells=room.board.map((v,i)=>'<button type="button" data-duel-index="'+i+'" aria-label="Клетка '+(i+1)+(v?', '+(v==='X'?'крестик':'нолик'):'')+'" '+(!playing||!turn||!!v?'disabled':'')+' class="rudi-duel-cell '+(v==='X'?'is-x':v==='O'?'is-o':'')+'">'+(v==='X'?'×':v==='O'?'○':'')+'</button>').join('');
 section('<div class="rudi-game-work rudi-duel-work">'+presenceHtml+
  '<div class="rudi-duel-score"><span>Рустам <b>×</b></span><span>Раунд '+room.round+'</span><span><b>○</b> Диана</span></div>'+
  '<p class="rudi-duel-turn" role="status">'+safe(message)+'</p><div class="rudi-duel-board" role="group" aria-label="Поле 3 на 3">'+cells+'</div>'+
  (playing?'<button type="button" data-duel-action="end" class="rudi-duel-finish">Завершить игру</button>':
    '<button type="button" data-duel-action="start" class="rudi-game-primary">'+(room.round?'Новая партия':'Начать игру')+'</button>')+
  '<p class="rudi-game-hint">'+(duelMessage?safe(duelMessage):'Поле автоматически синхронизируется.')+'</p></div>');
}
function queueDuelPoll(delay=15000){
 if(duelTimer)clearTimeout(duelTimer);
 if(mode!=='duel'||page?.hidden||document.hidden)return;
 duelTimer=setTimeout(()=>{duelTimer=null;void duelPoll()},delay);
}
async function duelPoll(){
 if(mode!=='duel'||page?.hidden||document.hidden)return;
 if(duelBusy){queueDuelPoll();return}
 duelBusy=true;
 try{
  if(!duelSession)duelSession=window.crypto?.randomUUID?.()||('game'+Date.now()+'_'+Math.random().toString(36).slice(2));
  const session=duelSession,heartbeat=duelLastHeartbeat===0||Date.now()-duelLastHeartbeat>=22000;
  const result=await duelRequest('get',heartbeat?{sessionId:session,active:true}:{});
  if(mode!=='duel'||page?.hidden||document.hidden||duelSession!==session)return;
  if(heartbeat)duelLastHeartbeat=Date.now();
  const changed=duelRoom?.version!==result.room?.version||!!duelMessage||
   JSON.stringify(duelPresence)!==JSON.stringify(result.presence||null);
  duelRoom=result.room;duelPresence=result.presence||null;duelMessage='';window.RudiGameExtras?.onExistingDuel?.(duelRoom);if(changed)duelRender();
 }catch(error){if(mode==='duel'){duelMessage=!navigator.onLine?'Ожидаем интернет':error.message;duelRender()}}
 finally{duelBusy=false;queueDuelPoll()}
}
async function duelAction(action,index){
 if(duelBusy||mode!=='duel')return;
 duelBusy=true;duelMessage='';
 try{
  const extra=(action==='move'||action==='end')?{...(action==='move'?{index}:{}),version:duelRoom?.version}:{};
  const result=await duelRequest(action,extra);
  duelRoom=result.room;window.RudiGameExtras?.onExistingDuel?.(duelRoom);duelRender();haptic();
 }catch(error){
  if(error.server?.room)duelRoom=error.server.room;
  duelMessage=error.message;duelRender();
 }finally{duelBusy=false;queueDuelPoll()}
}
function duelStart(){
 stopDuel();mode='duel';duelRoom=null;duelPresence=null;duelMessage='';
 duelSession=window.crypto?.randomUUID?.()||('game'+Date.now()+'_'+Math.random().toString(36).slice(2));
 duelLastHeartbeat=0;duelRender();void duelPoll();
}
let directLaunch=false,homeScroll=0;
function open(game='') {
 const active=document.body?.dataset?.rudiActor;
 if(!active)return;
 if(!page)ensurePage();
 if(page.hidden)homeScroll=window.scrollY||0;
 directLaunch=['memory','thinking','battleship'].includes(game);
 page.hidden=false;document.body.classList.add('rudi-games-open');
 if(directLaunch){clearTimeout(memoryTimer);memoryTimer=null;stopDuel();window.RudiGameExtras?.stop?.();if(game==='memory'){level=1;memoryShow()}else window.RudiGameExtras?.openGame?.(game)}else menu();
 haptic();
}
function close(){
 stopDuel();window.RudiGameExtras?.stop?.();if(!page)return;page.hidden=true;document.body.classList.remove('rudi-games-open');
 clearTimeout(memoryTimer);memoryTimer=null;mode='home';directLaunch=false;
 window.scrollTo({top:homeScroll,behavior:'instant'});
}
function ensurePage(){
 page=document.createElement('section');page.id='rudiGamesPage';page.className='rudi-games-page';page.hidden=true;
 page.setAttribute('aria-label','Игры и тренажёры');
 page.innerHTML='<header class="rudi-app-page-head rudi-games-head"><button id="rudiGamesBack" class="rudi-app-page-back" type="button" aria-label="Назад"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg></button><div><h1 id="rudiGamesTitle">Игры и тренажёры</h1><small id="rudiGamesSubtitle"></small></div></header><div id="rudiGamesContent" class="rudi-games-content"></div>';
 document.body.appendChild(page);
 $('rudiGamesBack').addEventListener('click',()=>{if(directLaunch||mode==='home')close();else menu()});
 page.addEventListener('click',e=>{
   const game=e.target.closest('[data-rudi-game]')?.dataset?.rudiGame;
   if(game==='memory'){level=1;memoryShow();return}
    if(game==='duel'||game==='word')return;
   if(['battleship','thinking'].includes(game)){window.RudiGameExtras?.openGame?.(game);return}
   const cell=e.target.closest('[data-duel-index]');if(cell){void duelAction('move',Number(cell.dataset.duelIndex));return}
   const duel=e.target.closest('[data-duel-action]');if(duel){void duelAction(duel.dataset.duelAction);return}
   if(window.RudiGameExtras?.onClick?.(e))return;
 });
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&page&&!page.hidden){if(directLaunch||mode==='home')close();else menu()}});
 let edge=null;
 page.addEventListener('touchstart',e=>{const t=e.touches[0];edge=t&&t.clientX<55?{x:t.clientX,y:t.clientY}:null},{passive:true});
 page.addEventListener('touchend',e=>{
  const t=e.changedTouches[0];if(!edge||!t)return;const dx=t.clientX-edge.x,dy=t.clientY-edge.y;edge=null;
  if(dx>90&&Math.abs(dy)<65){if(directLaunch||mode==='home')close();else menu()}
 },{passive:true});
}
const homeArcadeIcons={
  controller:'<path d="M37 24H83C96 24 103 34 106 47L112 68C116 82 101 89 92 79L80 66H40L28 79C19 89 4 82 8 68L14 47C17 34 24 24 37 24Z" fill="#26234F" stroke="#F7F1FF" stroke-width="4" stroke-linejoin="round"/><path d="M38 37V55M29 46H47" stroke="#C9B6FF" stroke-width="6" stroke-linecap="round"/><circle cx="82" cy="36" r="3.6" fill="#FFE090"/><circle cx="92" cy="46" r="3.6" fill="#FF89C2"/><circle cx="82" cy="56" r="3.6" fill="#BDA9FF"/><circle cx="72" cy="46" r="3.6" fill="#84DBEF"/><path d="M54 55H66" stroke="#DED0F8" stroke-width="3" stroke-linecap="round"/>',
  memory:'<path d="M27 27l35-10 14 56-35 9z" fill="#521FA1" stroke="#DBCAFF" stroke-width="3" stroke-linejoin="round"/><rect x="48" y="21" width="43" height="62" rx="8" fill="#FFF6FC"/><path d="M69 34l11 15-11 15-11-15z" fill="#9852E7"/><path d="M54 72h9m11-44h9" stroke="#D39AF0" stroke-width="3" stroke-linecap="round"/><path d="M21 19v12m-6-6h12m75 41v14m-7-7h14" stroke="#FFF1FA" stroke-width="3" stroke-linecap="round"/>',
  thinking:'<path d="M36 21l26 7v25l-26-7z" fill="#F6AA4C"/><path d="M36 21l23-9 26 7-23 9z" fill="#FFE79D"/><path d="M62 28l23-9v26l-23 8z" fill="#FFE0A3"/><path d="M22 56l26 7v25l-26-7z" fill="#7443BB"/><path d="M22 56l23-9 26 7-23 9z" fill="#DFB0FE"/><path d="M48 63l23-9v25l-23 9z" fill="#AA71E9"/><path d="M69 56l16 5v21l-16-5z" fill="#B9476B"/><path d="M69 56l15-6 16 5-15 6z" fill="#FFBCD7"/><path d="M85 61l15-6v21l-15 6z" fill="#F37CAC"/><path d="M25 20v12m-6-6h12m70-4v12m-6-6h12" stroke="#FFF4CE" stroke-width="3" stroke-linecap="round"/>',
  battle:'<path d="M20 74c10-8 17-8 27 0s17 8 27 0 17-8 27 0m-81 9c10-8 17-8 27 0s17 8 27 0 17-8 27 0" fill="none" stroke="#67E2EF" stroke-width="3" stroke-linecap="round"/><path d="M23 56h73l-11 14H35z" fill="#F0FBFF"/><path d="M41 56V45h30v11m-20-11V34h12v11m-6-11V20m0 1h16l-5 5 5 5H57" fill="#A2D7FF" stroke="#A2D7FF" stroke-width="3" stroke-linejoin="round"/><path d="M40 62h7m8 0h7m8 0h7" stroke="#275386" stroke-width="3" stroke-linecap="round"/><path d="M83 47h11m-6-5v10" stroke="#E1FAFF" stroke-width="2.5" stroke-linecap="round"/>'
};
function homeArcadeIcon(name){
 return '<svg viewBox="0 0 120 96" aria-hidden="true" focusable="false">'+homeArcadeIcons[name]+'</svg>';
}
function syncHomeBlock(){
 const note=$('dynamicHomeNoteTile')||$('homeNoteTile');
 if(!note?.parentElement)return;
 let card=$('rudiHomeGamesBlock');
 if(!card){
  card=document.createElement('section');card.id='rudiHomeGamesBlock';card.className='rudi-home-game-block';
  card.dataset.appTabSection='home';card.setAttribute('aria-label','Игры');
  card.innerHTML='<header class="rudi-arcade-head"><h2>Игры</h2><div class="rudi-arcade-controller">'+homeArcadeIcon('controller')+'</div></header>'+
   '<div class="rudi-home-game-grid"><button type="button" data-home-game="memory"><span class="rudi-game-icon memory">'+homeArcadeIcon('memory')+'</span><strong>Память</strong></button>'+
   '<button type="button" data-home-game="thinking"><span class="rudi-game-icon thinking">'+homeArcadeIcon('thinking')+'</span><strong>Мышление</strong></button>'+
   '<button type="button" id="rudiHomeBattleButton" data-home-game="battleship"><span class="rudi-game-icon battle">'+homeArcadeIcon('battle')+'</span><strong>Морской бой</strong></button></div>';
  card.addEventListener('click',event=>{const game=event.target.closest?.('[data-home-game]')?.dataset.homeGame;if(game)open(game)});
 }
 if(card.previousElementSibling!==note||card.parentElement!==note.parentElement)note.after(card);
 const visible=['Рустам','Диана'].includes(actor())&&document.body.classList.contains('auth-ok')&&(!document.body.dataset.appTab||document.body.dataset.appTab==='home');
 if(card.hidden===visible)card.hidden=!visible;
 window.RudiGameExtras?.renderBadges?.();
}
function ensureShortcut(){
 $('rudiGamesHomeButton')?.remove();
 $('rudiGamesQuickButton')?.remove();
 syncHomeBlock();
}
document.addEventListener('rudi:home-order-change',syncHomeBlock);
window.addEventListener('rudi:app-tab-change',syncHomeBlock);
window.addEventListener('rudi:auth-ready',syncHomeBlock);
document.addEventListener('rudi:home-tiles-ready',()=>{ensureShortcut();openDuelDeepLink()});
function openDuelDeepLink(){
 if(new URLSearchParams(window.location.search).get('game')!=='duel')return;
 const next=new URL(window.location.href);next.searchParams.delete('game');
 window.history.replaceState(window.history.state,'',next.pathname+next.search+next.hash);
}
window.addEventListener('popstate',openDuelDeepLink);
window.addEventListener('rudi:profile-ready',openDuelDeepLink);
document.addEventListener('visibilitychange',()=>{
 if(mode!=='duel')return;
 if(document.hidden){stopDuel();duelPresence=null}
 else{duelPresence=null;duelLastHeartbeat=0;duelSession='';queueDuelPoll(150)}
});
window.addEventListener('pagehide',()=>{if(mode==='duel')stopDuel()});
window.addEventListener('online',()=>{if(mode==='duel')queueDuelPoll(150)});
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>{ensureShortcut();openDuelDeepLink()},{once:true});
else{ensureShortcut();openDuelDeepLink()}
window.RudiGames={open,close,menu,header,section,actor,safe,stats,save,syncHomeBlock,
 getPage:()=>page,getMode:()=>mode,setMode:value=>{mode=value}};
})();
