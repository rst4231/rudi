const assert = require('node:assert/strict');
const fs = require('node:fs');
const {test} = require('node:test');
const {performance} = require('node:perf_hooks');
const {JSDOM}=require('jsdom');
const source = fs.readFileSync('public/app.js', 'utf8');
const css = fs.readFileSync('public/app.css', 'utf8');
const piece=(start,end)=>{
  const a=source.indexOf(start),b=source.indexOf(end,a+1);
  assert.ok(a>=0&&b>a, start); return source.slice(a,b);
};
function album(now='2026-12-11T21:15:00Z'){
  const dom=new JSDOM('<section id="sharedAlbumSection"><div id="sharedAlbumGrid"></div><span id="sharedAlbumStatus"></span><span id="sharedAlbumCount"></span><button id="sharedAlbumOpen"></button></section>');
  let constructions=0, homeUpdates=0, time=Date.parse(now);
  class FixtureDate extends Date {constructor(...args){super(...(args.length?args:[time]));}}
  const formatter=new Proxy(Intl.DateTimeFormat,{construct(target,args){constructions++;return Reflect.construct(target,args)}});
  const context=new Function('document','Intl','Date','onHome',`
    const TZ='Europe/Moscow',DAY=86400000,homeDashboardState={};
    const currentAppTab='photos',applyAppTab=()=>{},renderHomeNew=onHome;
    const currentActor='fixture'; let sharedAlbumPhotos,sharedAlbumUrl,currentSharedAlbumPhotoIndex,currentPhotoMemoryReactionTarget;
    function sharedAlbumPhotoTime(photo){return Number(photo?.at)||0}
    function sharedAlbumPhotoButton(photo,index){const b=document.createElement('button');b.textContent=photo.id+':'+index;return b;}
    function renderSharedAlbumMemory(photos){return sharedAlbumMemoryPhoto(photos);}
    ${piece(source.includes('      const sharedAlbumFormatters=')?'      const sharedAlbumFormatters=':'      function sharedAlbumDateKey','      function sharedAlbumPhotoButton')}
    ${piece(source.includes('      const sharedAlbumGridState=')?'      const sharedAlbumGridState=':'      function renderSharedAlbum(payload)','      async function loadSharedAlbum')}
    return {renderSharedAlbum,sharedAlbumMemoryPhoto,sharedAlbumGroups};
  `)(dom.window.document,{DateTimeFormat:formatter},FixtureDate,()=>homeUpdates++);
  return {...context,dom,get constructions(){return constructions},get homeUpdates(){return homeUpdates},clock(ms){time+=ms;}};
}
const example=(i,at)=>({id:'m'+i,at:Date.parse(at),url:'/photos/'+i+'.png',fullUrl:'/photos/full-'+i+'.png',type:i%9===1?'video':'photo'});
const batch=Array.from({length:250},(_,i)=>example(i,new Date(Date.UTC(2026,0,1+i,20+(i%6))).toISOString()));

test('250 media: reusable Moscow formatters; unchanged payload retains DOM; day rollover regroups',()=>{
  const a=album(),payload={configured:true,totalCount:250,photos:batch.slice()};
  a.renderSharedAlbum(payload);
  assert.ok(a.constructions<=6,'expected no constructor per entry, actual '+a.constructions);
  const el=a.dom.window.document.querySelector('.shared-album-photo, #sharedAlbumGrid button');
  a.renderSharedAlbum({...payload,photos:batch.map(x=>({...x})),stale:true});
  assert.equal(a.dom.window.document.querySelector('#sharedAlbumGrid button'),el);
  assert.equal(a.homeUpdates,1);
  const midnight=album();
  midnight.renderSharedAlbum({configured:true,photos:[example(0,'2026-12-11T21:10:00Z'),example(1,'2026-12-11T20:50:00Z')]});
  assert.deepEqual([...midnight.dom.window.document.querySelectorAll('strong')].map(e=>e.textContent),['Сегодня','Вчера']);
  midnight.clock(86400000);
  midnight.renderSharedAlbum({configured:true,photos:[example(0,'2026-12-11T21:10:00Z'),example(1,'2026-12-11T20:50:00Z')]});
  assert.deepEqual([...midnight.dom.window.document.querySelectorAll('strong')].map(e=>e.textContent),['Вчера','Декабрь']);
});
test('route styles are opt-in only and repeated taps do not refer to an unrelated modal',()=>{
  assert.doesNotMatch(css,/animation:\s*(appTabIn|fastingPageIn)\b/);
  const setup=piece('      function setupAppTabs','      function blockStateStorageKey');
  assert.doesNotMatch(setup,/modal\.scrollTo/);
  const fallback=piece('      function runFallbackAppTransition','      function runAppViewTransition');
  assert.doesNotMatch(fallback,/},150\)/);
});
if(process.env.RUDI_PERF_BENCH==='1'){
  test('album synthetic instrumentation',()=>{
    const samples=[];
    for(let i=0;i<9;i++){
      const a=album();
      const p={configured:true,totalCount:250,photos:batch};
      const start=performance.now();a.renderSharedAlbum(p);const cold=performance.now()-start;
      const before=a.constructions,first=a.dom.window.document.querySelector('#sharedAlbumGrid button');
      const repeat=performance.now();a.renderSharedAlbum({...p,photos:batch.map(x=>({...x}))});
      samples.push({cold,repeat:performance.now()-repeat,firstFormatters:before,repeatFormatters:a.constructions-before,retained:first===a.dom.window.document.querySelector('#sharedAlbumGrid button')});
      a.dom.window.close();
    }
    const median=k=>samples.slice(2).map(s=>s[k]).sort((a,b)=>a-b)[3].toFixed(2);
    console.log(JSON.stringify({fixture:'jsdom, synthetic 250 media, 7 runs after 2 warm-ups',coldMedianMs:median('cold'),repeatMedianMs:median('repeat'),formattersPerFirst:samples.at(-1).firstFormatters,formattersPerRepeat:samples.at(-1).repeatFormatters,sameNodeOnRepeat:samples.at(-1).retained}));
  });
}

test('calendar drag snaps, updates once a frame, commits latest slot and cancels pending frame',async()=>{
  const dom=new JSDOM('<div id="viewport"><button id="block"><small>09:00</small></button></div>');
  const d=dom.window.document,viewport=d.getElementById('viewport'),block=d.getElementById('block'),stamp=block.firstElementChild;
  block.style.top='542px';
  const frames=new Map(),moves=[];
  let hold,id=0;
  const attach=new Function('document','setTimeout','clearTimeout','requestAnimationFrame','cancelAnimationFrame','requestCalendarTickTickTaskMove',`
    const calendarScope='shared',currentActor='Рустам',CALENDAR_AGENDA_HOUR_HEIGHT=60,tg=null;
    const refreshAfterTickTickTaskChange=async()=>{};
    ${piece('      function calendarAttachTaskTimeDrag','      // Calendar entries')}
    return calendarAttachTaskTimeDrag;`)(d,cb=>{hold=cb;return 1},()=>{hold=null},cb=>{frames.set(++id,cb);return id},frame=>frames.delete(frame),async(...args)=>{moves.push(args);return {ok:true}});
  // Clickable task card is a div in the application.
  const realBlock=d.createElement('div');block.replaceWith(realBlock);realBlock.append(stamp);realBlock.style.top=block.style.top;
  const at=(name,y)=>{const e=new dom.window.Event(name,{cancelable:true,bubbles:true});Object.assign(e,{isPrimary:true,pointerType:'touch',pointerId:1,clientX:0,clientY:y});realBlock.dispatchEvent(e);};
  attach(realBlock,stamp,{task:{id:'shared-1',canEdit:true},start:540,end:600},'2026-12-11',viewport,true);
  at('pointerdown',0);hold();
  at('pointermove',8);at('pointermove',10);at('pointermove',14);
  assert.equal(frames.size,1);
  assert.equal(stamp.textContent,'09:00');
  const flush=()=>{const work=[...frames.values()];frames.clear();work.forEach(fn=>fn())};
  flush();
  assert.equal(realBlock.style.top,'542px');
  assert.equal(realBlock.style.transform,'translateY(15px)');
  assert.equal(stamp.textContent,'09:15');
  at('pointermove',31);
  at('pointerup',31);
  assert.equal(moves[0][2],'09:30');
  assert.equal(frames.size,0);
  await Promise.resolve();await Promise.resolve();
  assert.equal(realBlock.style.transform,'');
  at('pointerdown',0);hold();at('pointermove',22);at('pointercancel',22);
  assert.equal(frames.size,0);
  assert.equal(moves.length,1);
  assert.equal(stamp.textContent,'09:00');
  dom.window.close();
});

test('smart home preserves unaffected cards, focus, expansion and offline control',()=>{
  const dom=new JSDOM('<section id="smartHomeRooms"></section>');
  const d=dom.window.document;
  const src=fs.readFileSync('public/smart-home.js','utf8');
  const methods=src.slice(src.indexOf('  function reuseUnchangedDevices'),src.indexOf('  // Calendar-based seasons'));
  let created=0,offline=false;
  const api=new Function('document','controlsOffline','log',`
    const offlineControlMessage='',state={actor:'Рустам',expandedVacuumIds:new Set()};
    const renderSummary=()=>{},syncSmartHomeBatteryBadge=()=>{},setStatus=()=>{};
    const roomGroups=data=>[['Комната',data.devices]];
    const lowBatteryDevices=({devices})=>devices.filter(device=>device.low);
    const deviceCard=device=>{
      log();
      const node=document.createElement('button');node.id=device.id;
      node.textContent=device.name;node.disabled=controlsOffline();
      node.dataset.expanded=String(state.expandedVacuumIds.has(device.id));
      return node;
    };
    ${methods}
    return {renderDevices,reuseUnchangedDevices,state};
  `)(d,()=>offline,()=>created++);
  const start={devices:[{id:'one',name:'А',speed:2},{id:'two',name:'Б',value:false}]};
  api.state.expandedVacuumIds.add('one');
  api.renderDevices(start);assert.equal(created,2);
  const old=d.getElementById('one');old.focus();
  const next=api.reuseUnchangedDevices(start,{devices:[{...start.devices[0]},{...start.devices[1],value:true}]});
  api.renderDevices(next);assert.equal(created,3);
  assert.equal(d.getElementById('one'),old);
  assert.equal(d.activeElement,old);
  assert.equal(old.dataset.expanded,'true');
  offline=true;
  api.renderDevices(next);
  assert.equal(d.getElementById('one').disabled,true);
  assert.equal(d.getElementById('one').dataset.expanded,'true');
  dom.window.close();
});

test('PWA setup ignores unrelated DOM changes and batches dynamic mounts to one frame',async()=>{
  const dom=new JSDOM('<main><span id="timer">0</span></main>');
  const win=dom.window,d=win.document;
  const src=fs.readFileSync('public/pwa-extras.js','utf8');
  const observed=src.slice(src.indexOf('  const dynamicMounts='),src.indexOf("  window.addEventListener('rudi:ui-preferences-applied'"));
  const frames=[];
  let installs=0,actorRefreshes=0;
  new Function('document','window','MutationObserver','requestAnimationFrame','installDynamicExtras','installHealthSettings',observed)(
    d,win,win.MutationObserver,cb=>{frames.push(cb);return frames.length},()=>installs++,()=>actorRefreshes++);
  d.querySelector('#timer').textContent='1';
  d.querySelector('main').append(d.createElement('article'));
  await Promise.resolve();
  assert.equal(frames.length,0);
  d.querySelector('main').insertAdjacentHTML('beforeend','<section><button data-saves-toggle="recipe"></button></section>');
  d.querySelector('main').insertAdjacentHTML('beforeend','<div id="recipeDetails"></div>');
  await Promise.resolve();
  assert.equal(frames.length,1);
  frames.shift()();
  assert.equal(installs,1);
  d.body.dataset.rudiActor='Диана';
  await Promise.resolve();
  assert.equal(actorRefreshes,1);
  assert.equal(frames.length,1);
  frames.shift()();
  win.dispatchEvent(new win.CustomEvent('rudi:app-tab-change',{detail:{tab:'products'}}));
  assert.equal(frames.length,1);
  dom.window.close();
});

test('one in-flight album fetch per actor, stale response rejected before painting',async()=>{
  const status={hidden:true,textContent:''};
  const calls=[],renders=[];
  let actor='Рустам';
  const fetcher=new Function('document','fetch','renderSharedAlbum','loadActivityJournal','setTimeout',`
    let currentActor='Рустам';
    const telegramInitData=()=> 'fixture',currentStateBackupToken='fixture';
    ${piece('      const sharedAlbumFlights=','      function setupSharedAlbum')}
    return {loadSharedAlbum,actor(who){currentActor=who}};
  `)({getElementById:()=>status},(...args)=>new Promise(resolve=>calls.push({args,resolve})),value=>renders.push(value),()=>{},()=>{});
  const a=fetcher.loadSharedAlbum(),b=fetcher.loadSharedAlbum();
  assert.equal(calls.length,1);
  actor='Диана';fetcher.actor(actor);
  const c=fetcher.loadSharedAlbum();
  assert.equal(calls.length,2);
  calls[0].resolve({ok:true,json:async()=>({fixture:'old'})});
  calls[1].resolve({ok:true,json:async()=>({fixture:'new'})});
  await Promise.all([a,b,c]);
  assert.deepEqual(renders,[{fixture:'new'}]);
  const d=fetcher.loadSharedAlbum();
  assert.equal(calls.length,3);
  calls[2].resolve({ok:true,json:async()=>({fixture:'retry'})});
  await d;
});
