'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const app=fs.readFileSync('public/app.js','utf8');
const effects=fs.readFileSync('public/rudi-effects.js','utf8');
const forecast=fs.readFileSync('public/weather-forecast.js','utf8');
const effectsCss=fs.readFileSync('public/rudi-effects.css','utf8');
const appCss=fs.readFileSync('public/app.css','utf8');
function clock(start=Date.parse('2026-12-03T08:00:00Z')){
 let now=start,next=0;const timers=[];
 const set=(fn,ms=0)=>{const entry={id:++next,fn,at:now+Number(ms),cleared:false};timers.push(entry);return entry.id};
 const clear=id=>{const t=timers.find(x=>x.id===id);if(t)t.cleared=true};
 const advance=ms=>{const end=now+ms;while(true){const t=timers.filter(x=>!x.cleared&&x.at<=end).sort((a,b)=>a.at-b.at||a.id-b.id)[0];if(!t)break;now=t.at;t.cleared=true;t.fn()}now=end};
 class DateMock extends Date{constructor(...a){super(...(a.length?a:[now]))}static now(){return now}}
 return {set,clear,advance,timers,DateMock};
}
function element(){
 const classes=new Set(),styles=new Map();
 return {classes,styles,isConnected:true,hidden:false,offsetWidth:320,
  classList:{add(...items){items.forEach(x=>classes.add(x))},remove(...items){items.forEach(x=>classes.delete(x))}},
  style:{setProperty(k,v){styles.set(k,v)},removeProperty(k){styles.delete(k)}}};
}
function nav(native=true){
 const timers=clock(),transitions=[],calls=[],sections={home:element(),products:element(),schedule:element(),finances:element(),fasting:element()};
 const doc={body:{dataset:{appTab:'home'},classList:{contains:()=>true}},documentElement:{dataset:{}},activeElement:null,
  querySelectorAll(selector){
   if(selector.startsWith('.rudi-view-enter'))return Object.values(sections).filter(el=>el.classes.has('rudi-view-enter')||el.classes.has('rudi-internal-view-enter'));
   return Object.entries(sections).filter(([tab,el])=>selector.includes('"'+tab+'"')&&!el.hidden).map(([,el])=>el);
  },querySelector(selector){return this.querySelectorAll(selector)[0]}};
 for(const [tab,el] of Object.entries(sections))el.hidden=tab!=='home';
 if(native)doc.startViewTransition=callback=>{
  let resolve,reject;const finished=new Promise((a,b)=>{resolve=a;reject=b});const t={callback,resolve,reject,finished,skipped:false,skipTransition(){this.skipped=true}};transitions.push(t);return t;
 };
 const source=app.slice(app.indexOf('      function canUseAppViewTransition()'),app.indexOf('      window.RUDI_NAVIGATE_TO_TAB='));
 const source2=source.replace('applyAppTab(tab,{scroll});','applyAppTab(tab,{scroll});currentAppTab=tab;');
 const actual=new Function('document','navigator','window','setTimeout','clearTimeout','requestAnimationFrame','restorePrimaryTabBar','rudiMotionReduced','PRIMARY_NAV_TABS','INTERNAL_ANIMATED_TABS','applyAppTab','updateAppRoute','runTabSideEffects','persistAppTabScroll','animateRudiView','cancelRudiMotion',
  "let appTransitionRevision=0,appViewTransitionActive=false,currentAppTab='home',appTabScroll={};"+source2+
  ";return {go:navigateToAppTab,state:()=>({tab:currentAppTab,active:appViewTransitionActive})};")(doc,{userAgent:'Test Desktop'},{scrollY:0,matchMedia:()=>({matches:false})},timers.set,timers.clear,fn=>fn(),()=>{},()=>false,new Set(['home','products','schedule']),new Set(['finances','fasting']),
  tab=>{doc.body.dataset.appTab=tab;for(const [key,el] of Object.entries(sections))el.hidden=key!==tab;},
  tab=>calls.push(tab),()=>{},()=>{},el=>el.classList.add('rudi-internal-view-enter'),(el,cls)=>el.classList.remove(cls));
 return {...actual,doc,sections,timers,transitions,calls};
}
test('native navigation: old deferred update and completion cannot override the latest route',async()=>{
 const h=nav();h.go('finances');h.go('schedule');
 assert.equal(h.state().tab,'schedule');assert.equal(h.transitions[0].skipped,true);
 h.go('fasting');
 h.transitions[0].callback();h.transitions[0].resolve();await Promise.resolve();
 assert.equal(h.state().tab,'schedule');assert.equal(h.state().active,true);
 assert.equal(h.doc.documentElement.dataset.rudiRouteTransition,'page');
 h.transitions[1].callback();h.transitions[1].resolve();await Promise.resolve();
 assert.equal(h.state().tab,'fasting');assert.equal(h.state().active,false);
 assert.equal(h.doc.documentElement.dataset.rudiRouteTransition,undefined);
 assert.deepEqual(h.calls,['schedule','fasting']);
});
test('native navigation: tapping the current tab cancels an outstanding navigation',async()=>{
 const h=nav();h.go('finances');h.go('home');
 h.transitions[0].callback();h.transitions[0].reject(new Error('skipped'));await Promise.resolve();
 assert.equal(h.state().tab,'home');assert.equal(h.state().active,false);assert.deepEqual(h.calls,['home']);
});
test('fallback navigation: obsolete cleanup cannot hide a new route',()=>{
 const h=nav(false);
 h.go('finances');assert.equal(h.state().tab,'finances');
 assert.equal(h.sections.finances.classes.has('rudi-internal-view-enter'),true);
 h.go('schedule');h.timers.advance(1000);
 assert.equal(h.state().tab,'schedule');assert.equal(h.state().active,false);
 for(const el of Object.values(h.sections))assert.equal(el.classes.size,0);
});
test('primary tab navigation: no timers or deferred native callback',()=>{
 const h=nav();h.go('products');
 assert.equal(h.state().tab,'products');assert.equal(h.state().active,false);
 assert.equal(h.timers.timers.length,0);assert.equal(h.transitions.length,0);
});
function motion(){
 const timer=clock(),rafs=[];const source=app.slice(app.indexOf('      const rudiMotionTimers='),app.indexOf('      const APP_TABS='));
 const helpers=new Function('setTimeout','clearTimeout','requestAnimationFrame','rudiMotionReduced','INTERNAL_ANIMATED_TABS','currentAppTab','document','window','appViewTransitionActive',source+';return {restartRudiMotion,animateRudiCollection,animateRudiView};')(timer.set,timer.clear,fn=>rafs.push(fn),()=>false,new Set(['finances']),'finances',{hidden:false,documentElement:{dataset:{}}},{RudiMotion:{recentIntent:()=>true,busy:()=>false}},false);
 return {timer,rafs,...helpers};
}
test('restarting one element or view cancels only its own previous cleanup',()=>{
 const h=motion(),el=element();h.restartRudiMotion(el,'pulse',420);h.timer.advance(200);h.restartRudiMotion(el,'pulse',420);h.restartRudiMotion(el,'second',700);
 h.timer.advance(220);assert.equal(el.classes.has('pulse'),true);h.timer.advance(200);assert.equal(el.classes.has('pulse'),false);assert.equal(el.classes.has('second'),true);
 h.animateRudiView(el);h.timer.advance(180);h.animateRudiView(el);h.timer.advance(120);assert.equal(el.classes.has('rudi-internal-view-enter'),true);h.timer.advance(140);assert.equal(el.classes.has('rudi-internal-view-enter'),false);
});
test('collection animation cancels stale frames, preserves the new stagger and skips detached rows',()=>{
 const h=motion(),first=element(),second=element();let reads=0;
 const root={isConnected:true,closest:()=>null,querySelectorAll:()=>[first,second],contains:()=>true,get offsetWidth(){reads++;return 300}};
 h.animateRudiCollection(root);h.animateRudiCollection(root);h.rafs.shift()();assert.equal(reads,0);
 h.rafs.shift()();assert.equal(reads,0);assert.equal(second.styles.get('--rudi-motion-delay'),'22ms');
 h.timer.advance(300);first.isConnected=false;h.animateRudiCollection(root);h.rafs.shift()();h.timer.advance(282);
 assert.equal(first.classes.has('rudi-list-enter'),false);assert.equal(second.classes.has('rudi-list-enter'),true);assert.equal(second.styles.get('--rudi-motion-delay'),'0ms');
 h.timer.advance(278);assert.equal(second.classes.size,0);assert.equal(second.styles.has('--rudi-motion-delay'),false);
});
function weather({reduced=false,mobile=true,at,storageBlocked=false}={}){
 const timer=clock(at),events={},docEvents={},storage=new Map();let calls=0,latest={fetchedAt:timer.DateMock.now()-34*60000,location:{resolved:true},current:{weather_code:71}};
 function node(){return {id:'',className:'',children:[],dataset:{},isConnected:true,style:{setProperty(){}},setAttribute(){},addEventListener(k,fn){this[k]=fn},focus(){},append(...nodes){for(const n of nodes){n.parent=this;this.children.push(n)}},appendChild(n){this.append(n);return n},remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);this.isConnected=false}}}
 const body=node();body.dataset.appTab='home';body.dataset.rudiActor='Рустам';
 const find=(root,id)=>root.id===id?root:root.children.map(n=>find(n,id)).find(Boolean)||null;
 const doc={body,hidden:false,createElement:node,getElementById:id=>find(body,id),addEventListener(k,fn){docEvents[k]=fn}};
 const mql={matches:reduced,addEventListener(k,fn){this.change=fn}};
 const win={matchMedia:q=>q.includes('max-width')?{matches:mobile}:mql,addEventListener(k,fn){events[k]=fn},RUDI_WEATHER:{get:async()=>{calls++;return latest}}};
 const ls={getItem:k=>{if(storageBlocked)throw Error('blocked');return storage.get(k)??null},setItem(k,v){if(storageBlocked)throw Error('blocked');storage.set(k,v)}};
 new Function('window','document','localStorage','Date','setInterval','setTimeout','clearTimeout','fetch',effects)(win,doc,ls,timer.DateMock,()=>1,timer.set,timer.clear,async()=>({ok:true,json:async()=>({})}));
 const api=win.RUDI_EFFECTS;return {api,doc,timer,events,docEvents,mql,setData:data=>latest=data,get calls(){return calls}};
}
async function turn(){for(let i=0;i<12;i++)await Promise.resolve()}
test('weather effect expires without a new fetch; mobile density is lower and forecast has one effect layer',async()=>{
 const h=weather();h.api.init({actor:'Рустам',birthdays:[{name:'Лулу',month:5,day:5}]});await turn();
 assert.equal(h.doc.getElementById('rudi-effect-snow').children.length,18);
 h.doc.body.dataset.appTab='weather';h.events['rudi:app-tab-change']();assert.equal(h.doc.getElementById('rudi-effect-snow'),null);
 h.doc.body.dataset.appTab='home';h.events['rudi:app-tab-change']();assert.ok(h.doc.getElementById('rudi-effect-snow'));
 h.timer.advance(60000);assert.equal(h.doc.getElementById('rudi-effect-snow'),null);assert.equal(h.calls,1);
 h.api.tick();assert.equal(h.doc.getElementById('rudi-effect-snow'),null);
 assert.match(effectsCss,/body\[data-app-tab="weather"\] \.rudi-effect-snow\{display:none!important\}/);
});
test('weather respects live reduced-motion changes and hidden documents',async()=>{
 const h=weather({mobile:false});h.api.init({actor:'Рустам'});await turn();assert.equal(h.doc.getElementById('rudi-effect-snow').children.length,24);
 h.mql.matches=true;h.mql.change();assert.equal(h.doc.getElementById('rudi-effect-snow'),null);
 h.mql.matches=false;h.mql.change();assert.ok(h.doc.getElementById('rudi-effect-snow'));
 h.doc.hidden=true;h.docEvents.visibilitychange();assert.equal(h.doc.getElementById('rudi-effect-snow'),null);
});
test('birthday greeting stays visible with reduced motion but has no animated particles, including blocked storage',async()=>{
 const h=weather({reduced:true,at:Date.parse('2027-03-03T09:00:00Z'),storageBlocked:true});
 h.api.init({actor:'Рустам'});await turn();
 const modal=h.doc.getElementById('rudiBirthdayGreeting');assert.ok(modal);
 assert.equal(modal.children[0].children.length,0);assert.equal(h.doc.getElementById('rudi-effect-balloons'),null);
 modal.children[1].children.at(-1).click();assert.equal(h.doc.getElementById('rudiBirthdayGreeting'),null);
 h.api.tick();assert.equal(h.doc.getElementById('rudiBirthdayGreeting'),null);
 assert.match(effectsCss,/\.rudi-effect,\.rudi-birthday-decorations\{display:none!important\}/);
});
test('local forecast precipitation stops after expiry or leaving the page, without extra fetches',()=>{
 const timer=clock(),modal={dataset:{weather:'rain'}},doc={body:{dataset:{rudiActor:'Рустам'}},hidden:false};
 const body=forecast.slice(forecast.indexOf('function syncForecastAnimation()'),forecast.indexOf('function render(){'));
 const api=new Function('modal','document','Date','setTimeout','clearTimeout','window','localStorage',
 "let appearanceTimer=0,active=true,payload={fetchedAt:Date.now()-34*60000};const FORECAST_EFFECT_MAX_AGE=35*60*1000;"+body+";return {sync:syncForecastAnimation,leave(){active=false;syncForecastAnimation()},fresh(){active=true;payload={fetchedAt:Date.now()};syncForecastAnimation()}};")
 (modal,doc,timer.DateMock,timer.set,timer.clear,{matchMedia:()=>({matches:false})},{getItem:()=>null});
 api.sync();assert.equal(modal.dataset.weatherAnimation,'on');timer.advance(60000);assert.equal(modal.dataset.weatherAnimation,'off');
 api.fresh();assert.equal(modal.dataset.weatherAnimation,'on');api.leave();assert.equal(modal.dataset.weatherAnimation,'off');
 assert.match(appCss,/animation:rudiCommonGradient 9s ease-in-out 1/);assert.match(appCss,/animation:rudiCommonSheen 7s ease-in-out 1/);
});
