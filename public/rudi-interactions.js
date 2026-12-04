// Lightweight, delegated gestures and iOS resume stabilization. No extra network calls.
(function(){
 'use strict';
 let previousTab='',previousAt=0,resumeTimer=0;
 const DOUBLE_TAP_MS=400;
 // Short, event-driven motion. Never wait for animations to finish navigation.
 const running=new WeakMap();
 let lastIntent=-Infinity,lastScroll=-Infinity,lastTouch=-Infinity;
 const now=()=>performance.now();
 const markIntent=()=>{lastIntent=now()};
 const markScroll=()=>{lastScroll=now()};
 const markTouch=()=>{lastTouch=now()};
 document.addEventListener('click',markIntent,true);
 document.addEventListener('keydown',markIntent,true);
 document.addEventListener('scroll',markScroll,{capture:true,passive:true});
 document.addEventListener('touchmove',markTouch,{passive:true});
 const busy=()=>now()-Math.max(lastScroll,lastTouch)<220;
 const recentIntent=()=>now()-lastIntent<700;
 function motion(node,kind='content'){
   if(!node?.isConnected||document.hidden||document.documentElement.dataset.rudiResuming==='1'||window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches||typeof node.animate!=='function')return;
   const frames=kind==='page'?[{opacity:.55,transform:'translate3d(14px,0,0)'},{opacity:1,transform:'translate3d(0,0,0)'}]:kind==='back'?[{opacity:.8,transform:'translate3d(-6px,0,0)'},{opacity:1,transform:'translate3d(0,0,0)'}]:kind==='progress'?[{transform:'scaleX(0)'},{transform:'scaleX(1)'}]:[{opacity:.65,transform:'translate3d(0,4px,0)'},{opacity:1,transform:'translate3d(0,0,0)'}];
   try{running.get(node)?.cancel();const animation=node.animate(frames,{duration:kind==='page'?260:kind==='progress'?320:180,easing:'cubic-bezier(.2,.8,.2,1)'});running.set(node,animation);animation.onfinish=animation.oncancel=()=>{if(running.get(node)===animation)running.delete(node)}}catch(_){}
 }
 window.RudiMotion={play:motion,busy,recentIntent};
 // Observe only the agenda's actual loading state; background rerenders must not replay motion.
 function setupAgendaMotion(){
   const panel=document.getElementById('ticktickPanel'),title=document.getElementById('ticktickTitle'),list=document.getElementById('ticktickTodayList');
   if(!panel||!title||!list)return;
   let wasLoading=false;
   const sync=()=>{
     const loading=!title.hidden&&/^Загружаю дела/.test(title.textContent.trim());
     if(loading)panel.dataset.rudiAgendaLoading='1';
     else delete panel.dataset.rudiAgendaLoading;
     if(wasLoading&&!loading&&document.body.classList.contains('auth-ok')&&document.body.dataset.appTab==='home'){
       const target=list.hidden?title:list;
       motion(target);
     }
     wasLoading=loading;
   };
   const observer=new MutationObserver(sync);
   observer.observe(title,{childList:true,characterData:true,subtree:true,attributes:true,attributeFilter:['hidden']});
   observer.observe(list,{attributes:true,attributeFilter:['hidden']});
   sync();
 }
 setupAgendaMotion();

 // A native disclosure opens only in response to a real user action.
 document.addEventListener('toggle',event=>{
   const details=event.target;
   if(details?.tagName==='DETAILS'&&details.open&&details.matches('.partner-cycle-more,.car-repair-archive,.car-expense-month,.lulu-care-block'))motion(details.querySelector(':scope > :not(summary)'));
 },true);
 function scrollTabToTop(tab){
   const section=document.querySelector('[data-app-tab-section="'+tab+'"]:not([hidden])');
   const behavior=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'auto':'smooth';
   const candidates=[...new Set([document.scrollingElement,document.querySelector('.shell'),section])];
   let scrolled=false;
   for(const node of candidates){
     if(!node||!node.isConnected||node.scrollTop<=2)continue;
     if(node!==document.scrollingElement){
       const style=window.getComputedStyle(node);
       if(!/auto|scroll|overlay/.test(style.overflowY))continue;
       if(node.scrollHeight<=node.clientHeight+2)continue;
     }
     node.scrollTo({top:0,behavior});scrolled=true;
   }
   if(!scrolled)window.scrollTo({top:0,behavior});
 }
 document.addEventListener('click',event=>{
   const tabButton=event.target.closest?.('#appTabBar .app-tab-button[data-app-tab]');
   if(!tabButton||event.detail===0)return;
   const tab=tabButton.dataset.appTab||'';
   const now=Date.now();
   const doubleTap=tab===previousTab&&(now-previousAt)<=DOUBLE_TAP_MS;
   previousTab=tab;previousAt=now;
   if(!doubleTap||document.body.dataset.appTab!==tab)return;
   event.preventDefault();event.stopImmediatePropagation();
   scrollTabToTop(tab);
 },true);
 function stabilize(){
   document.documentElement.dataset.rudiResuming='1';
   clearTimeout(resumeTimer);
   resumeTimer=setTimeout(()=>{delete document.documentElement.dataset.rudiResuming},480);
 }
 document.addEventListener('visibilitychange',()=>{
   if(document.visibilityState==='visible')stabilize();
   else{previousTab='';previousAt=0}
 });
 window.addEventListener('pageshow',event=>{
   if(event.persisted)stabilize();
 });
})();
