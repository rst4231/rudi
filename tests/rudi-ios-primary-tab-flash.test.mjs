import test from 'node:test';
import fs from 'node:fs';
function exercise(app,{userAgent,from,to,viewTransitionActive=false}){
 const start=app.indexOf('      function applyAppTab'),end=app.indexOf("      window.addEventListener('rudi:app-tab-change',event=>{\n        if(event.detail?.tab==='home')",start);
 if(start<0||end<0)throw Error('Live tab implementation not found');
 const code=app.slice(start,end),trace=[];
 const mk=tab=>({dataset:{appTabSection:tab},hidden:tab!==from,classList:{toggle(){}}});
 const sections=['home','schedule','products','photos','settings','finances'].map(mk);
 const bar={classList:{toggle(_,hide){trace.push(['barHidden',hide]);}},setAttribute(){}};
 const doc={body:{dataset:{}},getElementById:id=>id==='appTabBar'?bar:null,querySelector:()=>null,
 querySelectorAll:q=>q==='[data-app-tab-section]'?sections:q==='[data-app-tab]'?[]:sections.filter(s=>q.includes('section="'+s.dataset.appTabSection+'"')&&!s.hidden)};
 const win={dispatchEvent(){},scrollTo(opts){trace.push(['scroll',opts.top])}};
 new Function('document','navigator','window','CustomEvent','trace','from','to','viewTransitionActive',
 'let currentAppTab=from, appViewTransitionActive=viewTransitionActive, homeLayoutEditing=false; const APP_TABS=["home","schedule","products","photos","settings","finances"];const PRIMARY_NAV_TABS=new Set(["home","schedule","products","photos"]);const appTabScroll={home:37,schedule:81,products:39,photos:54};function applyMarketTickerVisibility(){};function setActivityNotificationsOpen(){};function setSettingsOpen(){};function animateRudiView(el){trace.push(["enter",el.dataset.appTabSection])};'+code+';applyAppTab(to,{scroll:true});'
 )(doc,{userAgent},win,function(){},trace,from,to,viewTransitionActive);
 return {trace,visible:sections.filter(s=>!s.hidden).map(s=>s.dataset.appTabSection)};
}
const iPhoneUA='Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X)', androidUA='Mozilla/5.0 (Linux; Android 15)';
function check(app){
 const enter=t=>t.trace.find(v=>v[0]==='enter')?.[1];
 const equal=(a,b,t)=>{if(JSON.stringify(a)!==JSON.stringify(b))throw Error(t+': '+JSON.stringify(a));};
 for (const [from,to,offset] of [['schedule','home',37],['home','products',39],['products','photos',54],['photos','schedule',81]]){
  const r=exercise(app,{userAgent:iPhoneUA,from,to});equal(enter(r),undefined,'iOS primary should be instant');equal(r.visible,[to],'exactly one section visible');equal(r.trace.find(v=>v[0]==='barHidden'),['barHidden',false],'bottom nav remains visible');equal(r.trace.find(v=>v[0]==='scroll'),['scroll',offset],'restore destination scroll');
 }
 equal(enter(exercise(app,{userAgent:iPhoneUA,from:'home',to:'settings'})),'settings','iOS internal enter unchanged');
 equal(enter(exercise(app,{userAgent:androidUA,from:'schedule',to:'home'})),'home','Android incoming animation unchanged');
 equal(enter(exercise(app,{userAgent:androidUA,from:'schedule',to:'home',viewTransitionActive:true})),undefined,'native transition remains exclusive');
}

test('iOS primary routes skip fading but keep other effects and visibility',()=>{
 check(fs.readFileSync(process.env.RUDI_APP_JS||'public/app.js','utf8'));
});
