/* RUDI v4.250: both owners' photo/name/status align to their card-row centre. */
/* RUDI home arrangement: preserve original controls and profile energy logic. */
(()=>{'use strict';
 const $=id=>document.getElementById(id);
 let pending=false,outlineObserver=null,outlineResizeObserver=null;
 // Draw rounded outlines in the real button dimensions (not a stretched 100x100 SVG).
 function roundedOutline(width,height){
   const inset=1.5,r=Math.max(1,Math.min(12.5,width/2-inset,height/2-inset));
   const w=width-inset,h=height-inset;
   return 'M '+width/2+' '+inset+
     ' H '+(w-r)+' A '+r+' '+r+' 0 0 1 '+w+' '+(inset+r)+
     ' V '+(h-r)+' A '+r+' '+r+' 0 0 1 '+(w-r)+' '+h+
     ' H '+(inset+r)+' A '+r+' '+r+' 0 0 1 '+inset+' '+(h-r)+
     ' V '+(inset+r)+' A '+r+' '+r+' 0 0 1 '+(inset+r)+' '+inset+
     ' H '+width/2;
 }
 function updateCbtProgress(){const button=$('rudiHomeCbtButton');if(!button)return;const percent=Math.max(0,Math.min(100,Number(window.RudiCbt?.progress?.())||0)),reminder=!!window.RudiCbt?.reminder?.();button.style.setProperty('--rudi-cbt-percent',percent+'%');const halo=button.querySelector?.('.rudi-cbt-progress-halo');if(halo)halo.hidden=percent===0;button.classList?.toggle('has-cbt-reminder',reminder);button.setAttribute('aria-label','КПТ · пройдено '+Math.round(percent)+'%'+(reminder?' · сегодня нет записи':''));button.title='КПТ · '+Math.round(percent)+'%'+(reminder?' · сегодня нет записи':'');}
 function restoreTrackerOutlines(rail){
   for(const id of ['fastingProfileButton','supplementProfileButton']){
     const button=rail.querySelector('#'+id);
     const svg=button?.querySelector('svg.rudi-fasting-progress-outline,svg.rudi-supplement-progress-outline');
     if(!svg)continue;
     const rect=button.getBoundingClientRect();
     const width=Math.round(rect.width*10)/10,height=Math.round(rect.height*10)/10;
     if(!(width>12&&height>12))continue;
     const size=width+'x'+height;
     if(svg.dataset.rudiOutlineGeometry===size)continue;
     const paths=svg.querySelectorAll('path');
     for(const path of paths){
       if(!path.dataset.rudiOriginalLength){
         const previousLength=path.getTotalLength?.();
         if(previousLength>0)path.dataset.rudiOriginalLength=String(previousLength);
       }
       path.setAttribute('d',roundedOutline(width,height));
       if(path.dataset.rudiOriginalLength)path.setAttribute('pathLength',path.dataset.rudiOriginalLength);
     }
     svg.setAttribute('viewBox','0 0 '+width+' '+height);
     svg.setAttribute('preserveAspectRatio','none');
     svg.dataset.rudiOutlineGeometry=size;
   }
 }
 // Keep the live phase and marker unchanged. Put the caption in its own
 // reserved lane above the curve; its x coordinate follows the marker.
 function updateEnergyPointCaption(energy){
   const phase=energy?.querySelector('.profile-energy-label .profile-energy-phase');
   const dot=energy?.querySelector('.profile-energy-plot .profile-energy-now');
   if(!phase||!dot)return;
   let label=energy.querySelector(':scope > .rudi-energy-point-caption')||
     dot.querySelector('.rudi-energy-point-caption');
   if(!label){
     label=document.createElement('span');
     label.className='rudi-energy-point-caption';
     label.setAttribute('aria-hidden','true');
   }
   if(label.parentElement!==energy)energy.appendChild(label);
   const text=phase.textContent?.trim()||'';
   if(label.textContent!==text)label.textContent=text;
   if(label.hidden===!!text)label.hidden=!text;
   if(!text)return;
   const bounds=energy.getBoundingClientRect();
   const marker=dot.getBoundingClientRect();
   const caption=label.getBoundingClientRect();
   if(!bounds.width||!marker.width||!caption.width)return;
   // Clamp both edges within the strip without changing the real dot location.
   const half=Math.min(caption.width,bounds.width-6)/2;
   const min=half+3,max=Math.max(min,bounds.width-half-3);
   const x=Math.min(max,Math.max(min,marker.left+marker.width/2-bounds.left));
   const next=x.toFixed(1)+'px';
   if(label.style.left!==next)label.style.left=next;
 }
 const energyPointObservers=new WeakMap();
 function watchEnergyPointCaption(energy){
   if(!energy)return;
   let watcher=energyPointObservers.get(energy);
   if(!watcher&&typeof MutationObserver==='function'){
     const dotObserver=new MutationObserver(()=>updateEnergyPointCaption(energy));
     watcher={marker:null,dotObserver,sync:null};
     watcher.sync=()=>{
       const current=energy.querySelector('.profile-energy-plot .profile-energy-now');
       if(current!==watcher.marker){
         dotObserver.disconnect();
         watcher.marker=current;
         if(current)dotObserver.observe(current,{attributes:true,attributeFilter:['style']});
       }
       updateEnergyPointCaption(energy);
     };
     energyPointObservers.set(energy,watcher);
     new MutationObserver(watcher.sync)
       .observe(energy,{childList:true,characterData:true,subtree:true});
   }
   if(watcher)watcher.sync();
   else updateEnergyPointCaption(energy);
 }
 // The profile is assembled by the runtime after page load. Layout must be
 // enforced on those live DOM nodes, not only through the cascading stylesheets.
 const profileAxisFrames=new WeakMap(),profileAxisObservers=new WeakMap();
 function setImportant(node,styles){
   if(!node)return;
   for(const [key,value] of Object.entries(styles)){
     if(node.style.getPropertyValue(key)!==value||node.style.getPropertyPriority(key)!=='important')
       node.style.setProperty(key,value,'important');
   }
 }
 function alignLiveProfileAxis(profileHead,energy){
   const pendingFrame=profileAxisFrames.get(profileHead);
   if(pendingFrame)cancelAnimationFrame(pendingFrame);
   profileAxisFrames.set(profileHead,requestAnimationFrame(()=>{
     profileAxisFrames.delete(profileHead);
     if(!profileHead.isConnected||!energy.isConnected)return;
     const avatar=profileHead.querySelector('.score-avatar-wrap');
     const row=profileHead.closest('.rudi-home-self-line');
     if(!avatar||!row)return;
     // Never compound previous corrections on refresh or orientation change.
     profileHead.style.setProperty('transform','none','important');
     const a=avatar.getBoundingClientRect(),r=row.getBoundingClientRect();
     if(!a.height||!r.height)return;
     // The owner identity moves together; the phase-caption plot is not the centre.
     const distance=(r.top+r.height/2)-(a.top+a.height/2);
     const adjustment=Math.max(-24,Math.min(24,distance));
     if(Math.abs(adjustment)>0.75)
       profileHead.style.setProperty('transform','translateY('+adjustment.toFixed(2)+'px)','important');
   }));
 }

 function layoutLiveSelf(self,main,profileHead,energy){
   // Both account roles must share exactly one profile layout. The former
   // Diana-only two-row layout shifted her avatar into the energy timeline.
   return layoutLiveRustamV4229(self,main,profileHead,energy);
 }
 function layoutLiveRustamV4229(self,main,profileHead,energy){
   self.dataset.rudiSelfLayout='inline';
   setImportant(self,{'display':'flex','flex-direction':'column','justify-content':'center','align-items':'stretch','gap':'0',
     'min-height':'82px','padding-top':'6px','padding-bottom':'3px'});
   const narrow=window.innerWidth<=375;
   setImportant(main,{'display':'grid','grid-template-columns':narrow?'minmax(0,53%) minmax(0,1fr)':'minmax(0,50%) minmax(0,1fr)',
     'grid-template-rows':'72px','grid-auto-rows':'72px','align-items':'center',
     'align-content':'center','height':'72px','min-height':'72px','max-height':'72px','width':'100%','gap':'10px',
     'margin':'0','padding':'0'});
   setImportant(profileHead,{'grid-column':'1','grid-row':'1','display':'flex','align-items':'center',
     'justify-content':'flex-start','align-self':'center','height':'72px','min-height':'72px',
     'margin':'0','padding':'0'});
   setImportant(energy,{'grid-column':'2','grid-row':'1','align-self':'center','height':'54px','margin':'0'});
   const identity=profileHead.querySelector('.identity');
   setImportant(identity,{'display':'grid','align-items':'center','align-self':'center','margin':'0',
     'padding':'0','min-height':'44px'});
   const avatar=profileHead.querySelector('.score-avatar-wrap');
   setImportant(avatar,{'align-self':'center','margin':'0'});
   const person=identity?.querySelector('.person');
   setImportant(person,{'display':'flex','flex-direction':'column','justify-content':'center',
     'align-self':'center','margin':'0','padding':'0'});
   if(!profileAxisObservers.has(main)&&typeof ResizeObserver==='function'){
     const observer=new ResizeObserver(()=>alignLiveProfileAxis(profileHead,energy));
     profileAxisObservers.set(main,observer);
     observer.observe(main);
     if(identity)observer.observe(identity);
     observer.observe(energy);
   }
   alignLiveProfileAxis(profileHead,energy);
 }
 // Relocate the same native mood buttons, preserving their listeners and live state.
 function placeMoodBadgesByName(){
   for(const id of ['homeRustamTile','homeDianaTile']){
     const tile=$(id);
     const row=tile?.querySelector('.profile-person-head .profile-name-row');
     const badge=tile?.querySelector('#moodCurrentButton,#partnerMoodValue');
     if(row&&badge&&badge.parentElement!==row)row.appendChild(badge);
   }
 }
 // Override inline display:flex!important on relocated Home profile cards.
 // Save the original display and hidden state to restore on Home.
 function suppressLateHomeTiles(){
   const tab=document.body?.dataset?.appTab;
   const home=!tab||tab==='home';
   for(const tile of document.querySelectorAll('[data-app-tab-section="home"]')){
     const guarded=['homeRustamTile','homeDianaTile','rudiHomeShortcuts'].includes(tile.id);
     if(home){
       if(guarded&&tile.dataset?.rudiTabGuard==='1'){
         const d=tile.dataset;
         if(d.rudiPreviousDisplay)
           tile.style.setProperty('display',d.rudiPreviousDisplay,d.rudiPreviousPriority||'');
         else tile.style.removeProperty('display');
         tile.hidden=d.rudiLastHomeHidden==='1';
         delete d.rudiTabGuard;
         delete d.rudiPreviousDisplay;
         delete d.rudiPreviousPriority;
       }
       // Navigation can set hidden before the guard runs. Home-only shortcuts
       // and the current user's own profile must always reappear on Home.
       const currentProfile=guarded&&tile.id!=='rudiHomeShortcuts'&&
         tile.contains?.(document.getElementById('displayName'));
       if(tile.id==='rudiHomeShortcuts'||currentProfile){
         tile.hidden=false;
         if(tile.style?.getPropertyValue('display')==='none')tile.style.removeProperty('display');
       }
       if(guarded&&tile.dataset)tile.dataset.rudiLastHomeHidden=tile.hidden?'1':'0';
       continue;
     }
     if(guarded&&tile.dataset&&tile.style){
       const d=tile.dataset;
       if(d.rudiTabGuard!=='1'){
         if(d.rudiLastHomeHidden===undefined)
           d.rudiLastHomeHidden=tile.contains?.(document.getElementById('displayName'))?'0':tile.hidden?'1':'0';
         d.rudiTabGuard='1';
         d.rudiPreviousDisplay=tile.style.getPropertyValue('display');
         d.rudiPreviousPriority=tile.style.getPropertyPriority('display');
       }
       tile.style.setProperty('display','none','important');
     }
     if(!tile.hidden)tile.hidden=true;
   }
   return !home;
 }

 // Diana's work status is supplied by the existing schedule runtime.
 // Keep its real hours; remove only the duplicated "Работаю" prefix.
 function dianaStatusWithoutVerb(value){
   const text=String(value||'').trim();
   if(['Отдыхаю','Проверяю график…','Рабочий день'].includes(text))return '';
   return /^Работаю(?:\s|[·•:]|$)/u.test(text)
     ?text.slice('Работаю'.length).replace(/^[\s·•:—–-]+/u,'').trim()
     :text;
 }
 function bindDianaShiftHours(){
   const node=$('homeDianaTile')?.querySelector('.profile-work-status');
   if(!node)return;
   const sync=()=>{
     const value=String(node.textContent||'').trim();
     const next=dianaStatusWithoutVerb(value);
     node.hidden=!next;
     if(next===value)return;
     node.textContent=next;
   };
   sync();
   if(node.dataset.rudiShiftTimeOnly==='1')return;
   node.dataset.rudiShiftTimeOnly='1';
   if(typeof MutationObserver==='function')
     new MutationObserver(sync).observe(node,{childList:true,characterData:true,subtree:true});
 }
 function arrange(){
   pending=false;
   if(suppressLateHomeTiles())return;
   const dashboard=$('homeDashboard'),self=$('homeRustamTile')?.contains($('displayName'))
     ?$('homeRustamTile'):$('homeDianaTile')?.contains($('displayName'))?$('homeDianaTile'):null;
   if(!dashboard||!self||!self.parentElement)return;
   const head=dashboard.querySelector('.home-dashboard-head');
   const moon=$('homeDashboardMoon'),sun=$('homeDashboardSun');
   if(head&&moon&&sun){
     let line=$('rudiHomeAstronomy');
     if(!line){line=document.createElement('div');line.id='rudiHomeAstronomy';line.className='rudi-home-astronomy';}
     const intro=head.querySelector('.home-hero-intro')||head;
     if(line.parentElement!==intro)intro.appendChild(line);
     if(moon.parentElement!==line)line.append(moon);
     if(sun.parentElement!==line)line.append(sun);
   }
   let rail=$('rudiHomeShortcuts');
   if(!rail){
     rail=document.createElement('nav');rail.id='rudiHomeShortcuts';
     rail.className='rudi-home-shortcuts';
     rail.dataset.appTabSection='home';
     rail.setAttribute('aria-label','Быстрые действия');
     const inner=document.createElement('div');inner.className='rudi-home-shortcuts-inner';
     rail.append(inner);
     const notes=document.createElement('button');notes.id='rudiHomeNotesButton';
     notes.className='rudi-home-games';notes.type='button';
     notes.setAttribute('aria-label','Заметки');notes.title='Заметки';
     notes.innerHTML='<span aria-hidden="true">📝</span>';
     notes.addEventListener('click',()=>window.RudiNotesCenter?.open?.());
     inner.append(notes);
     const cbt=document.createElement('button');cbt.id='rudiHomeCbtButton';
     cbt.className='rudi-home-games cbt-home-shortcut';cbt.type='button';
     cbt.setAttribute('aria-label','КПТ');cbt.title='Когнитивно-поведенческая терапия';
     cbt.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 6c-2-5-7-3-6 1-4 0-4 6-1 7-2 4 3 7 5 4V6m2 0c2-5 7-3 6 1 4 0 4 6 1 7 2 4-3 7-5 4V6M5 10l3 1m11-1-3 1"/></svg><span class="rudi-cbt-progress-halo" aria-hidden="true"></span>';
     cbt.addEventListener('click',()=>window.RudiCbt?.open());inner.append(cbt);
     window.RudiGameExtras?.renderBadges?.();
   }
   const buttons=self.querySelector('.mood-self-buttons')||$('fastingProfileButton')?.closest('.mood-self-buttons')
       ||rail.querySelector('.mood-self-buttons');
   const inner=rail.querySelector('.rudi-home-shortcuts-inner');
   if(buttons&&buttons.parentElement!==inner)inner.insertBefore(buttons,$('rudiHomeNotesButton'));
   window.RudiGames?.syncHomeBlock?.();
   restoreTrackerOutlines(rail);
   updateCbtProgress();
   if(!outlineObserver&&typeof MutationObserver==='function'){
     outlineObserver=new MutationObserver(()=>restoreTrackerOutlines(rail));
     outlineObserver.observe(rail,{childList:true,subtree:true});
   }
   if(!outlineResizeObserver&&typeof ResizeObserver==='function'){
     outlineResizeObserver=new ResizeObserver(()=>restoreTrackerOutlines(rail));
     for(const id of ['fastingProfileButton','supplementProfileButton']){
       const button=rail.querySelector('#'+id);
       if(button)outlineResizeObserver.observe(button);
     }
   }
   // Keep shortcuts with the greeting when saved order, reset or drag moves tiles.
   if(rail.parentElement!==dashboard.parentElement||rail.previousElementSibling!==dashboard)
     dashboard.parentElement.insertBefore(rail,dashboard.nextSibling);
   // Ensure the shortcut rail is restored after any internal route switch.
   rail.hidden=false;
   if(rail.style.getPropertyValue('display')==='none')rail.style.removeProperty('display');
   rail.dataset.rudiLastHomeHidden='0';
   let main=self.querySelector('.rudi-home-self-line');
   const profileHead=self.querySelector('.profile-person-head');
   const energy=self.querySelector('.profile-energy-strip');
   if(profileHead&&energy){
     if(!main){
       main=document.createElement('div');
       main.className='rudi-home-self-line';
       self.insertBefore(main,self.firstChild);
     }
     if(profileHead.parentElement!==main||energy.parentElement!==main)
       main.append(profileHead,energy);
     layoutLiveSelf(self,main,profileHead,energy);
   }
   // Give the partner the same identity/graph columns as the current account.
   for(const card of [$('homeRustamTile'),$('homeDianaTile')]){
     if(!card||card===self)continue;
     const partnerHead=card.querySelector('.profile-person-head'),partnerEnergy=card.querySelector('.profile-energy-strip');
     if(!partnerHead||!partnerEnergy)continue;
     let row=card.querySelector('.rudi-home-self-line');
     if(!row){row=document.createElement('div');row.className='rudi-home-self-line';card.insertBefore(row,card.firstChild)}
     if(partnerHead.parentElement!==row||partnerEnergy.parentElement!==row)row.append(partnerHead,partnerEnergy);
     layoutLiveSelf(card,row,partnerHead,partnerEnergy);
   }
   for(const card of [self,$('homeRustamTile'),$('homeDianaTile')]){
     setImportant(card,{'padding-left':'12px','padding-right':'12px','width':'100%','max-width':'100%','box-sizing':'border-box'});
     const graph=card?.querySelector('.profile-energy-strip');
     setImportant(graph,{'width':'100%','box-sizing':'border-box','padding-left':'8px','padding-right':'0','margin':'0'});
     setImportant(graph?.querySelector('.profile-energy-plot'),{'width':'100%','box-sizing':'border-box','margin':'0','padding':'0'});
   }
   // Observe BOTH profiles in either account: Rustam is the partner on Diana's
   // phone and Diana is the partner on Rustam's phone.
   for(const id of ['homeRustamTile','homeDianaTile']){
     const strip=$(id)?.querySelector('.profile-energy-strip');
     if(!strip)continue;
     watchEnergyPointCaption(strip);

   }
   // Both cards need the same name-side sticker geometry.
   placeMoodBadgesByName();
   bindDianaShiftHours();
 }
 function schedule(){
   if(pending)return;pending=true;
   requestAnimationFrame(arrange);
 }
 window.addEventListener('resize',schedule,{passive:true});
 if(document.fonts?.ready)document.fonts.ready.then(schedule).catch(()=>{});
 window.addEventListener('rudi:profile-ready',schedule);
 document.addEventListener('rudi:home-tiles-ready',schedule);
 document.addEventListener('rudi:home-order-change',schedule);
 window.addEventListener('rudi:app-tab-change',schedule);
 if(typeof MutationObserver==='function'){
   new MutationObserver(schedule).observe(document.body,{attributes:true,attributeFilter:['data-app-tab']});
   const root=document.querySelector('.shell');
   if(root)new MutationObserver(changes=>{
     if(!document.body.dataset.appTab||document.body.dataset.appTab==='home')return;
     if(changes.some(change=>Array.from(change.addedNodes).some(node=>
       node.nodeType===1&&(node.matches?.('[data-app-tab-section="home"]')||
       node.querySelector?.('[data-app-tab-section="home"]')))))schedule();
   }).observe(root,{childList:true,subtree:true});
 }

 // The Home “Ближайшее” heading opens the existing Feed tab, not Schedule.
 // Capture before app.js's legacy direct click handler; no app bundle edits.
 document.addEventListener('click',event=>{
   const nearest=event.target?.closest?.('#homeNearestOpen');
   if(!nearest)return;
   const feed=document.querySelector('.app-tab-button[data-app-tab="feed"]');
   if(!feed)return;
   event.preventDefault();
   event.stopImmediatePropagation();
   feed.click();
 },true);
 window.addEventListener('rudi-cbt-progress',updateCbtProgress);
 window.addEventListener('rudi:auth-ready',updateCbtProgress);
 window.addEventListener('storage',e=>{if(e.key?.startsWith('rudi:cbt:v1:'))updateCbtProgress()});
 window.addEventListener('focus',updateCbtProgress);setInterval(updateCbtProgress,60000);
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',schedule,{once:true});
 else schedule();
})();

;(()=>{'use strict';
function campaignWindow(now){const windows=[['2026-12-04T21:14:00+03:00','2026-12-07T21:14:00+03:00'],['2026-12-30T00:00:00+03:00','2027-01-01T00:00:00+03:00']];return windows.map(([s,e])=>({start:Date.parse(s),end:Date.parse(e)})).find(w=>now>=w.start&&now<w.end)||null}
function campaignActive(now){return !!campaignWindow(now)}
function nextBoundary(now){return ['2026-12-04T21:14:00+03:00','2026-12-07T21:14:00+03:00','2026-12-30T00:00:00+03:00','2026-12-31T00:00:00+03:00','2027-01-01T00:00:00+03:00'].map(Date.parse).find(t=>t>now)||0}
function mountRecap(){
 const id='rudiYearRecap2026';
 let actor='',root=null,metrics=null,pending=false,open=false,index=0,epoch=0,timer=0,timerAt=0,day='',partial=false;
 const who=()=>document.body.dataset.rudiActor||'';
 const seenMemory=new Set();
 const seenKey=()=> 'rudi:recap:2026:opened:'+actor;
 function seen(){try{return seenMemory.has(actor)||localStorage.getItem(seenKey())==='1'}catch(_){return seenMemory.has(actor)}}
 function markSeen(){seenMemory.add(actor);try{localStorage.setItem(seenKey(),'1')}catch(_){}}
 const valid=()=>['Рустам','Диана'].includes(who())&&document.body.classList.contains('auth-ok')&&campaignActive(Date.now());
 const el=(tag,cls,value)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(value!==undefined)n.textContent=value;return n};
 function clear(){epoch++;root?.remove();root=null;actor='';day='';metrics=null;partial=false;pending=open=false;index=0}
 function sync(){
  const now=Date.now(),next=nextBoundary(now);
  if(next!==timerAt){clearTimeout(timer);timerAt=next;timer=next?setTimeout(()=>{timer=0;timerAt=0;sync()},Math.min(2147483647,Math.max(1,next-now))):0}
  if(!valid()){if(root)clear();return}
  const host=document.getElementById('homeTileHost');if(!host)return;
  if(actor!==who()){clear();actor=who()}
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now));
  if(day&&day!==today){epoch++;metrics=null;pending=false;partial=false;index=0;open=false;if(root)paint()}
  day=today;
  if(!root){root=el('section','rudi-year-recap');root.id=id;root.dataset.appTabSection='home';root.setAttribute('aria-label','Персональные итоги 2026');paint()}
  const offHome=Boolean(document.body.dataset.appTab&&document.body.dataset.appTab!=='home');
  if(offHome&&open){open=false;paint()}
  if(seen()&&!open){
    const question=document.getElementById('dailyQuestionTile');
    if(question?.parentElement===host){
      const next = question.nextElementSibling;
      const anchor = next?.id === 'rudiWinterTree' ? next : question;
      if(anchor.nextElementSibling!==root)anchor.after(root);
    }
    else if(host.lastElementChild!==root)host.append(root);
  }else if(!seen()&&host.firstElementChild!==root)host.prepend(root);
  else if(root.parentElement!==host)host.append(root);
  root.hidden=offHome;

 }
 async function load(){
  if(pending||!valid())return;pending=true;paint();
  const ticket=epoch,owner=actor,controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),90000);
  try{
   const r=await fetch('/api/index?route=year-recap',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'content-type':'application/json'},body:JSON.stringify({initData:String(window.Telegram?.WebApp?.initData||''),expectedActor:owner}),signal:controller.signal});
   const data=await r.json();if(!r.ok||!data.ok||data.actor!==owner)throw Error('recap-unavailable');
   if(ticket!==epoch||owner!==who()||!valid())return;
   metrics=Array.isArray(data.metrics)?data.metrics:[];partial=!!data.partial;
   try{const t=JSON.parse(localStorage.getItem('rudi-game-v4242:'+owner+':thinking-record')||'null');if(t?.plays>0)metrics.push({group:'Игры',icon:'◈',title:'Тренировок мышления',value:String(t.plays),detail:'На этом устройстве за всё время · лучший результат: '+Number(t.best||0)+' / 10'});const m=window.RudiGames?.stats?.();if(m?.memory>0)metrics.push({group:'Игры',icon:'◈',title:'Рекорд тренировки памяти',value:String(m.memory),detail:'На этом устройстве за всё время'})}catch(_){}
   const groups=[...new Set(metrics.map(x=>x.group))];if(metrics.length)metrics.unshift({group:'Обзор',icon:'✦',title:'Твой год в RUDI',value:String(groups.length)+' разделов',detail:metrics.length+' показателей · на '+new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'long',year:'numeric'}).format(new Date())});
   index=0;
  }catch(_){if(ticket===epoch&&owner===who()){partial=true;if(!metrics)metrics=[]}}
  finally{clearTimeout(timeout);if(ticket===epoch&&owner===who()){pending=false;paint()}}
 }
 function paint(){
  if(!root)return;
  const top=el('button','rudi-recap-header');top.type='button';top.setAttribute('aria-expanded',String(open));top.setAttribute('aria-controls','rudiYearRecapContent');
  const copy=el('span','rudi-recap-copy');copy.append(el('small','','RUDI · ИТОГИ ГОДА'),el('strong','','Твой 2026'),el('span','',open?'Твоя история в цифрах':'Вспомни, каким был этот год'));
  top.append(copy,el('span','rudi-recap-orb',open?'⌃':'↗'));
  top.onclick=()=>{open=!open;if(open)markSeen();paint();if(!open)sync();root?.querySelector('.rudi-recap-header')?.focus({preventScroll:true});if(open&&!metrics&&!pending)void load()};
  root.replaceChildren(top);if(!open)return;
  const content=el('div','rudi-recap-content');content.id='rudiYearRecapContent';
  if(pending){const status=el('p','','Собираю твои итоги…');status.setAttribute('role','status');content.append(status)}
  else if(metrics?.length){
   const item=metrics[index],slide=el('div','rudi-recap-slide');const groups=[...new Set(metrics.map(x=>x.group))];const select=el('select','rudi-recap-sections');select.setAttribute('aria-label','Раздел итогов');for(const group of groups){const option=el('option','',group);option.value=group;option.selected=group===item.group;select.append(option)}select.onchange=()=>{index=metrics.findIndex(x=>x.group===select.value);paint();root.querySelector('.rudi-recap-sections')?.focus({preventScroll:true})};content.append(select);slide.setAttribute('aria-live','polite');slide.append(el('span','rudi-recap-icon',item.icon),el('small','',item.title),el('strong','',item.value),el('p','',item.detail));
   const nav=el('div','rudi-recap-nav'),prev=el('button','','‹'),next=el('button','','›');prev.type=next.type='button';prev.disabled=index===0;next.disabled=index===metrics.length-1;prev.setAttribute('aria-label','Предыдущий итог');next.setAttribute('aria-label','Следующий итог');prev.onclick=()=>{index--;paint();root.querySelector('.rudi-recap-nav button:first-child')?.focus({preventScroll:true})};next.onclick=()=>{index++;paint();root.querySelector('.rudi-recap-nav button:last-child')?.focus({preventScroll:true})};nav.append(prev,el('span','',(index+1)+' / '+metrics.length),next);content.append(slide,nav);
  }else if(metrics)content.append(el('p','','Пока нет доступных итогов. Если данные не загрузились, попробуй обновить.'));
  if(metrics&&partial){const retry=el('button','rudi-recap-retry','Обновить недоступные данные');retry.type='button';retry.onclick=()=>void load();content.append(retry)}
  root.append(content);
 }
 const schedule=()=>sync();
 for(const event of ['rudi:auth-ready','rudi:profile-ready','rudi:app-tab-change','pageshow'])window.addEventListener(event,schedule);
 document.addEventListener('rudi:home-order-change',schedule);document.addEventListener('rudi:home-tiles-ready',schedule);document.addEventListener('visibilitychange',schedule);
 new MutationObserver(schedule).observe(document.body,{attributes:true,attributeFilter:['class','data-rudi-actor','data-app-tab']});sync();
}
mountRecap();
})();


/* Alice onboarding: native page and a local, per-account five-day introduction. */
;(()=>{'use strict';
 const duration=5*86400000,seen=new Map();
 let banner=null,page=null,owner='',timer=0,timerAt=0;
 const valid=a=>a==='Рустам'||a==='Диана';
 function firstSeen(actor,now){
   if(seen.has(actor))return seen.get(actor);
   const key='rudi:alice-guide:v1:first-seen:'+actor;
   let first=0;try{first=Number(localStorage.getItem(key))||0}catch(_){}
   if(!(first>0&&first<=now)){first=now;try{localStorage.setItem(key,String(first))}catch(_){}}
   seen.set(actor,first);return first;
 }
 const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n};
 function section(title,description,examples){
   const card=el('section','rudi-alice-guide-card');
   card.append(el('h2','',title),el('p','',description));
   for(const [command,response,action] of examples){
     const example=el('div','rudi-alice-guide-example');
     example.append(el('small','','Ты говоришь'),el('strong','',command),el('small','','Алиса отвечает'),el('p','',response),el('small','','Что произойдет'),el('p','',action));
     card.append(example);
   }
   return card;
 }
 function makePage(actor){
   const female=actor==='Диана',other=female?'Рустам':'Диана';
   const mine=female?'Дианы':'Рустама',partner=female?'Рустама':'Дианы';
   const walk=female?'Я погуляла с Лулу':'Я погулял с Лулу';
   const task=female?'Я приготовила покушать':'Я вынес мусор',taskTitle=female?'Приготовить кушать':'Вынести мусор';
   const view=el('section','rudi-alice-guide-page');
   view.id='rudiAliceGuidePage';view.dataset.appTabSection='alice-guide';view.hidden=true;view.setAttribute('aria-label','Инструкция по Алисе');
   const header=el('header','rudi-alice-guide-header');
   const back=el('button','rudi-alice-guide-back','‹ Назад');back.type='button';back.onclick=()=>window.RUDI_GO_BACK?.('home');
   header.append(back,el('h1','','Команды Алисы'));
   const intro=el('div','rudi-alice-guide-intro');
   intro.append(el('span','rudi-alice-guide-kicker','ГОЛОСОВОЙ ПОМОЩНИК'),el('h2','',actor+', знакомься с Алисой в RUDI'),el('p','','Теперь можно отмечать дела и узнавать информацию голосом, не открывая нужный раздел приложения. Примеры ответов ниже условные: Алиса использует твои актуальные данные.'));
   view.append(header,intro,
   section('1. Как запустить RUDI','Обратись к Алисе на колонке или в приложении, где доступен навык.',[
     ['Алиса, запусти Руди','Откроется навык RUDI.','После запуска говори команды из этой инструкции обычным голосом. Не нужно каждый раз повторять «запусти Руди», пока навык открыт. Руди спросит: «Привет! Кто со мной говорит?» Ответь «'+actor+'». Руди спросит: «Что хочешь сделать или узнать?» Он запомнит тебя на текущий разговор. Имя повторять не нужно. Если понадобится уточнить саму команду, Алиса задаст вопрос.']
   ]),
   section('2. Покупки','Добавляй и удаляй продукты в общем списке.',[
     ['Добавь молоко','Подтверждает добавление молока.','Молоко появится в совместном списке покупок.'],
     ['Что нужно купить?','Перечисляет продукты из списка покупок.','Ничего не меняется.'],
     ['Удали хлеб из списка','«Удалить хлеб из покупок? Скажи да или нет».','Удаляет точную позицию только после подтверждения.'],
     ['Нет, не молоко, а кефир','«Заменить молоко на кефир? Скажи да или нет».','Исправляет продукт из последней голосовой записи, если его не изменили в приложении.'],
     ['Очисти список покупок','Переспросит, действительно ли очистить весь список.','Удалит покупки только после подтверждения.']
   ]),
   section('3. Прогулки с Лулу','Отметить прогулку можно без телефона. Руди помнит, кто говорит, и уточняет, что Лулу сделала.',[
     [walk+' / Отметь прогулку с Лулу','Руди спросит: «Лулу писала или какала?» Ответь «писала», «какала» или «писала и какала».','Прогулка сохраняется от твоего имени, результат туалета записывается в журнал. Форму стула уточнять не нужно.'],
     ['Когда Лулу последний раз гуляла?','Называет день, время и человека, который гулял.','Читает журнал, ничего не добавляет.'],
     ['Кто сегодня гулял с Лулу?','Называет, кто гулял сегодня и сколько раз.','Читает сегодняшние записи.']
   ]),
   section('4. Совместные задачи','Сообщай о выполненных домашних делах обычными словами, не обязательно повторять название задачи дословно.',[
     [task,'Если нашлась подходящая задача, Руди скажет, что отметил «'+taskTitle+'» выполненной, и назовет ответственного. Если совпадений несколько, уточнит.','Закрывает соответствующую незавершенную задачу совместного календаря. Личные и будущие задачи автоматически не закрывает.']
   ]),
   section('5. Работа и выходные','У Рустама график 5/2, у Дианы свой график. Вопрос о месте работы отличается от вопроса о рабочем дне.',[
     [actor+' завтра работает?','Сообщает, рабочий день или выходной.','Проверяет график '+mine+', ничего не меняет.'],
     [other+' завтра работает?','Сообщает статус по графику '+partner+'.','Читает график партнера.'],
     ['Когда '+actor+' отдыхает?','Называет ближайшие выходные.','Проверяет твой график.'],
     ['Когда '+other+' отдыхает?','Называет ближайшие выходные партнера.','Проверяет график партнера.'],
     ['Когда мы с '+(female?'Рустамом':'Дианой')+' оба отдыхаем?','Назовет ближайший общий выходной или сообщит, что в доступном графике его нет.','Сопоставляет выходные Рустама с рабочим календарем Дианы, ищет до конца следующего месяца.'],
     ['Где завтра работает Рустам?','«Дома», «В коворкинге» или сообщает, что рабочее место не выбрано.','Читает выбранное рабочее место; сам график 5/2 от этого не зависит.'],
     ['А послезавтра? / А через неделю?','Уточняет график на другой день для того же человека.','Продолжает предыдущий разговор о графике.']
   ]),
   section('6. Самочувствие и вес','Личные записи сохраняются только после определения человека.',[
     ['Какое у '+partner+' настроение?','Озвучит последнюю отметку партнера за сегодня или скажет, что ее еще нет.','Читает журнал настроения, не добавляет запись.'],
     ['Какое у меня настроение?','Назовет твою последнюю отметку за сегодня.','Можно продолжить: «А у '+partner+'?».'],
     ['Отметь хорошее настроение','Руди подтвердит отметку для тебя. Если назовешь партнера, отметит ему или ей.','Сохраняет хорошее настроение в журнале '+mine+'.'],
     ['Когда я последний раз '+(female?'взвешивалась':'взвешивался')+'?','Назовет день, время и вес последней записи.','Читает твой журнал веса.'],
     ['Запиши мой вес','Спросит вес в килограммах. Назови число, например «70,5».','Добавляет указанное значение в историю веса '+mine+'.']
   ]),
   section('7. Звезды','Узнавай баланс и результат соревнования за месяц.',[
     ['Сколько у меня звезд?','Назовет количество твоих звезд.','Читает текущий баланс, не тратит звезды.'],
     ['Кто сегодня больше заработал звезд?','Назовет заработанные сегодня звезды каждого, лидера или ничью.','Читает начисления за сегодня, без подарков и отмененных начислений.'],
     ['Кто заработал больше за месяц?','Сравнивает заработанные звезды Рустама и Дианы и называет лидера.','Читает показатели текущего месяца.']
   ]),
   section('8. Голодание','Алиса работает с тем же таймером, что и приложение.',[
     ['Начни голодание','Подтвердит начало на 14 часов, если таймер еще не запущен.','Запускает твой таймер на 14 часов.'],
     ['Сколько осталось голодать?','Назовет оставшиеся часы и минуты или скажет, что цель достигнута.','Читает таймер.'],
     ['Заверши голодание','Подтвердит завершение, если таймер активен.','Останавливает твой таймер.']
   ]),
   section('9. Витамины и БАДы','Можно отмечать прием или узнавать, какие еще не отмечены.',[
     ['Отметь магний','Отметит прием для тебя. Если приемов несколько, назови номер.','Сохраняет отметку приема в твоем журнале БАДов.'],
     ['Какие витамины осталось сегодня принять?','Перечислит оставшиеся приемы по твоему расписанию.','Читает журнал, новых отметок не ставит.']
   ]),
   section('10. Общие заметки','Диктуй то, что нужно сохранить для вас двоих.',[
     ['Добавь в общие заметки','На вопрос «Что записать в общую заметку?» продиктуй текст.','Создаст отдельную общую заметку от твоего имени.'],
     ['Прочитай общие заметки','Озвучит краткое содержание до пяти последних заметок.','Читает заметки. Полный текст доступен в RUDI.']
   ]),
   section('11. Отмена','Если '+(female?'оговорилась':'оговорился')+', используй отмену.',[
     ['Отмени последнее действие','Сообщит, что последняя поддерживаемая запись отменена, или объяснит, почему не может отменить.','Хранит до пяти последних голосовых действий в текущем диалоге.'],
     ['Отмени еще / Отмени два последних действия','Для двух и более попросит подтвердить.','Отменяет в обратном порядке, пока запись доступна и не изменилась. Послания, голодание и крупную очистку голосом не отменяет.'],
     ['Отмена','«Отменил».','Прерывает текущее уточнение без новой записи.']
   ]));
   view.append(section('12. Разговор без повторения имени','При запуске Руди спросит имя и запомнит его на текущий разговор. Собеседника можно сменить в любой момент без перезапуска навыка.',[
     ['Я '+actor,'«Привет, '+actor+'! Запомнил тебя на этот разговор».','Следующие личные команды выполняются для тебя без повторного уточнения имени.'],
     ['Теперь я '+other+' / Теперь говорит '+other+' / Переключись на '+(female?'Рустама':'Диану')+' / Это '+other,'Руди назовет нового собеседника и спросит, что сделать или узнать.','Следующие команды относятся к новому профилю; ожидающие подтверждения и цепочка команд отменяются. При диктовке используй «Переключись на ...».'],
     ['С кем ты сейчас разговариваешь?','Назовет текущего собеседника.','Не меняет профиль и не вызывает ИИ.'],
     ['А я? / А она? / Повтори / А сколько осталось?','Продолжит предыдущий поддерживаемый личный вопрос, в том числе о голодании и БАДах.','Не добавляет записи. Контекст сбрасывается при смене собеседника.'],
     ['Сколько у меня звезд? Затем: А у '+partner+'?','Сначала узнает твой баланс, затем по отдельному вопросу «А у '+partner+'?» ответит про партнера.','Имя собеседника не меняется.'],
     ['Отметь магний, добавь молоко и скажи, когда Лулу последний раз гуляла','По очереди сообщит результаты. Если нужно уточнение, сначала дождется ответа.','Выполнит до четырех распознанных команд подряд. «Отмена» прерывает оставшуюся цепочку.']
   ]));
   view.append(section('13. Послания партнеру','Послание появится в существующем блоке на главной странице партнера. Новое послание заменяет предыдущее.',[
     ['Оставь послание '+(female?'Рустаму':'Диане'),'«Какое послание оставить '+(female?'Рустаму':'Диане')+'?» Продиктуй текст. Руди прочитает его и спросит, отправить ли.','Ответь «да», чтобы сохранить послание от твоего имени и уведомить партнера. «Нет» отменяет отправку.']
   ]),section('14. Разные формулировки и защита','Руди сначала использует точные команды и синонимы, затем сохраненные формулировки, потом ИИ. Подтвержденные однозначные формулировки отдельных действий запоминаются на 180 дней отдельно для каждого профиля. Перед записью по ИИ-подсказке всегда потребуется подтверждение.',[
     ['Внеси в список покупок хлеб / Вычеркни хлеб','Распознает добавление или удаление. Для удаления попросит подтверждение.','Можно говорить обычными словами, но неизвестные команды не превращаются в продукты автоматически.'],
     ['Зафиксируй прием магния','Распознает отметку приема.','Использует журнал БАДов и уточняет номер приема при необходимости.'],
     ['Когда мы сможем провести целый день вместе? / Что мне надо купить в магазине?','Назовет общий выходной или прочитает покупки.','Распознает разные формулировки вопроса.'],
     ['Я ошибся, верни как было','Предложит отменить последнее поддерживаемое действие.','Ответь «да» один раз. Если предыдущая попытка ничего не изменила, старые записи не тронет.'],
     ['Хочу завтра погулять с Лулу / Я еще не выпил магний','Сообщит, что ничего не отметил.','Планы, отрицания и вопросы вне функций Руди не создают записей.'],
     ['Что ты умеешь? / Чем ты можешь помочь?','Руди озвучит свои доступные голосовые функции.','Ответ встроен в приложение, не расходует лимит ИИ и не меняет записи.'],
     ['Отметь препарат по названию','При неточном совпадении переспросит название из активного списка.','Ответь да или нет. Подтвержденный однозначный вариант названия запоминается для твоего профиля. При неоднозначности Руди снова уточнит.'],
     ['Да / Нет','Подтверждает или отменяет ожидающую операцию.','Не выполняет подтверждение без предыдущего запроса.']
   ]));
   const footer=el('p','rudi-alice-guide-footer','Инструкция всегда доступна в настройках RUDI → О приложении → Команды Алисы, а также в Telegram-боте.');
   view.append(footer);return view;
 }
 function sync(){
   const body=document.body,actor=body?.dataset.rudiActor||'',tab=body?.dataset.appTab||'home';
   const settingsButton=document.getElementById('settingsAliceGuide');
   if(settingsButton&&!settingsButton.dataset.aliceBound){settingsButton.dataset.aliceBound='1';settingsButton.addEventListener('click',()=>window.RUDI_NAVIGATE_TO_TAB?.('alice-guide',{scroll:true}));}
   const auth=body?.classList.contains('auth-ok')&&valid(actor);
   const host=document.getElementById('homeTileHost'),shell=document.querySelector('.shell');
   if(!auth){if(banner)banner.hidden=true;if(page)page.hidden=true;clearTimeout(timer);timer=0;timerAt=0;return;}
   if(owner!==actor){banner?.remove();page?.remove();banner=page=null;owner=actor;clearTimeout(timer);timer=0;timerAt=0;}
   if(shell&&!page){page=makePage(actor);shell.append(page);}
   if(page)page.hidden=tab!=='alice-guide';
   if(tab!=='home'||!host){if(banner)banner.hidden=true;clearTimeout(timer);timer=0;timerAt=0;return;}
   const now=Date.now(),end=firstSeen(actor,now)+duration;
   if(now>=end){banner?.remove();banner=null;clearTimeout(timer);timer=0;timerAt=0;return;}
   if(!banner){
     banner=el('button','rudi-alice-guide-banner');banner.id='rudiAliceGuideBanner';banner.type='button';banner.dataset.appTabSection='home';banner.setAttribute('aria-label','Открыть инструкцию по Алисе');
     banner.append(el('span','rudi-alice-guide-mic','🎙'),el('span','rudi-alice-guide-label','Алиса в RUDI · Как пользоваться'),el('span','rudi-alice-guide-arrow','›'));
     banner.onclick=()=>window.RUDI_NAVIGATE_TO_TAB?.('alice-guide',{scroll:true});
   }
   if(banner.parentElement!==host.parentElement||banner.nextElementSibling!==host)host.parentElement.insertBefore(banner,host);
   banner.hidden=false;
   if(timerAt!==end){clearTimeout(timer);timerAt=end;timer=setTimeout(()=>{timer=0;timerAt=0;sync()},Math.max(1,end-now));}
 }
 let queued=false;
 function schedule(){if(queued)return;queued=true;requestAnimationFrame(()=>{queued=false;sync()});}
 for(const name of ['rudi:auth-ready','rudi:profile-ready','rudi:app-tab-change','pageshow'])window.addEventListener(name,schedule);
 for(const name of ['rudi:home-tiles-ready','rudi:home-order-change','visibilitychange'])document.addEventListener(name,schedule);
 if(typeof MutationObserver==='function')new MutationObserver(schedule).observe(document.body,{attributes:true,attributeFilter:['class','data-rudi-actor','data-app-tab']});
 schedule();
})();


// RUDI seasonal home decorations: fixed holiday window, Moscow time.
(()=>{'use strict';
 const start=Date.parse('2026-12-09T00:00:00+03:00');
 const end=Date.parse('2027-01-08T00:00:00+03:00');
 let timer;
 function sync(){
   clearTimeout(timer);
   const now=Date.now();
   const active=now>=start&&now<end;
   if(active)document.body.dataset.rudiNewYear='1';
   else delete document.body.dataset.rudiNewYear;
   const next=now<start?start:active?end:null;
   if(next!==null)timer=setTimeout(sync,Math.min(next-now,2147483647));
 }
 window.addEventListener('pageshow',sync);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync()});
 sync();
})();
