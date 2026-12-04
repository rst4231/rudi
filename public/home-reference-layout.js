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
function campaignActive(now){return now>=Date.parse('2026-12-04T21:14:00+03:00')&&now<Date.parse('2026-12-07T21:14:00+03:00')}
function mountRecap(){
 const id='rudiYearRecap2026',end=Date.parse('2026-12-07T21:14:00+03:00');
 let actor='',root=null,metrics=null,pending=false,open=false,index=0,epoch=0,timer=0,finance=null,archive=null,mood=null;
 const who=()=>document.body.dataset.rudiActor||'';
 const valid=()=>['Рустам','Диана'].includes(who())&&document.body.classList.contains('auth-ok')&&campaignActive(Date.now());
 const el=(tag,cls,value)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(value!==undefined)n.textContent=value;return n};
 function clear(){epoch++;root?.remove();root=null;actor='';metrics=null;finance=archive=mood=null;pending=open=false;index=0}
 function sync(){
  if(!valid()){if(root)clear();return}
  const host=document.getElementById('homeTileHost');if(!host)return;
  if(actor!==who()){clear();actor=who()}
  if(!root){root=el('section','rudi-year-recap');root.id=id;root.dataset.appTabSection='home';root.setAttribute('aria-label','Персональные итоги 2026');paint()}
  if(host.firstElementChild!==root)host.prepend(root);
  root.hidden=Boolean(document.body.dataset.appTab&&document.body.dataset.appTab!=='home');
  if(!timer)timer=setTimeout(()=>{timer=0;sync()},Math.max(1,end-Date.now()));
 }
 async function request(url,operation,extra={}){
  const initData=String(window.Telegram?.WebApp?.initData||'');
  let backupToken='';try{backupToken=String(window.RUDI_STATE_BACKUP?.getToken?.()||'')}catch(_){}
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000);
  try{const r=await fetch(url,{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'content-type':'application/json'},body:JSON.stringify({operation,initData,...extra,...(url==='/api/mood'?{backupToken}:{})}),signal:controller.signal});const d=await r.json();if(!r.ok||!d.ok)throw Error('unavailable');return d}finally{clearTimeout(timeout)}
 }
 async function load(){
  if(pending||!valid())return;pending=true;paint();
  const ticket=epoch,owner=actor;
  const results=await Promise.allSettled([finance?Promise.resolve(finance):request('/api/finances','list'),owner==='Рустам'?(archive?Promise.resolve(archive):request('/api/finances','ck-overview')):Promise.resolve(null),mood?Promise.resolve(mood):request('/api/mood','history',{windowDays:90})]);
  if(ticket!==epoch||owner!==who()||!valid())return;
  finance=results[0].status==='fulfilled'?results[0].value:null;
  archive=results[1].status==='fulfilled'?results[1].value:null;
  mood=results[2].status==='fulfilled'?results[2].value:null;
  metrics=recapMetrics(finance,owner==='Рустам'&&!archive?false:archive,mood,Date.now());
  pending=false;index=0;paint();
 }
 function paint(){
  if(!root)return;
  const top=el('button','rudi-recap-header');top.type='button';top.setAttribute('aria-expanded',String(open));top.setAttribute('aria-controls','rudiYearRecapContent');
  const copy=el('span','rudi-recap-copy');copy.append(el('small','','RUDI · ИТОГИ ГОДА'),el('strong','','Твой 2026'),el('span','',open?'Твоя история в цифрах':'Вспомни, каким был этот год'));
  top.append(copy,el('span','rudi-recap-orb',open?'⌃':'↗'));
  top.onclick=()=>{open=!open;paint();root?.querySelector('.rudi-recap-header')?.focus({preventScroll:true});if(open&&!metrics&&!pending)void load()};
  root.replaceChildren(top);if(!open)return;
  const content=el('div','rudi-recap-content');content.id='rudiYearRecapContent';
  if(pending){const status=el('p','','Собираю твои итоги…');status.setAttribute('role','status');content.append(status)}
  else if(metrics?.length){
   const item=metrics[index],slide=el('div','rudi-recap-slide');slide.setAttribute('aria-live','polite');slide.append(el('span','rudi-recap-icon',item.icon),el('small','',item.title),el('strong','',item.value),el('p','',item.detail));
   const nav=el('div','rudi-recap-nav'),prev=el('button','','‹'),next=el('button','','›');prev.type=next.type='button';prev.disabled=index===0;next.disabled=index===metrics.length-1;prev.setAttribute('aria-label','Предыдущий итог');next.setAttribute('aria-label','Следующий итог');prev.onclick=()=>{index--;paint();root.querySelector('.rudi-recap-nav button:first-child')?.focus({preventScroll:true})};next.onclick=()=>{index++;paint();root.querySelector('.rudi-recap-nav button:last-child')?.focus({preventScroll:true})};nav.append(prev,el('span','',(index+1)+' / '+metrics.length),next);content.append(slide,nav);
  }else if(metrics)content.append(el('p','','Пока недостаточно сохранённых данных для итогов.'));
  if(metrics&&(!finance||!mood||(actor==='Рустам'&&!archive))){const retry=el('button','rudi-recap-retry','Обновить недоступные данные');retry.type='button';retry.onclick=()=>void load();content.append(retry)}
  root.append(content);
 }
 const schedule=()=>sync();
 for(const event of ['rudi:auth-ready','rudi:profile-ready','rudi:app-tab-change','pageshow'])window.addEventListener(event,schedule);
 document.addEventListener('rudi:home-order-change',schedule);document.addEventListener('rudi:home-tiles-ready',schedule);document.addEventListener('visibilitychange',schedule);
 new MutationObserver(schedule).observe(document.body,{attributes:true,attributeFilter:['class','data-rudi-actor','data-app-tab']});sync();
}
mountRecap();
})();
