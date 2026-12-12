'use strict';
// Run from either checkout with existing Playwright dependencies:
// node scripts/profile-rudi-client.cjs BASELINE_DIRECTORY CANDIDATE_DIRECTORY
// Virtual, intercepted origins, all APIs mocked, no real data or external requests.
const fs=require('node:fs/promises');
const path=require('node:path');
const {chromium,webkit,devices}=require('playwright');
const assert=require('node:assert/strict');
const types={'.html':'text/html;charset=utf-8','.js':'application/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml','.mp4':'video/mp4'};
const telegram='window.Telegram={WebApp:{initData:"fixture",initDataUnsafe:{user:{id:123}},platform:"ios",ready(){},expand(){}}};';
const scopes=['Рустам','Диана'];
const pictures=Array.from({length:250},(_,i)=>({id:'m'+i,date:new Date(Date.UTC(2026,0,i+1,19+i%6)).toISOString(),url:'data:image/svg+xml,%3Csvg%20width=%2216%22%20height=%2216%22%20xmlns=%22http://www.w3.org/2000/svg%22/%3E',type:i%9===1?'video':'image'}));
const stat=xs=>({median:Number(xs.slice().sort((a,b)=>a-b)[Math.floor(xs.length/2)].toFixed(2)),min:Number(Math.min(...xs).toFixed(2)),max:Number(Math.max(...xs).toFixed(2))});
async function attach(context,repo,actor){
 const root=path.join(path.resolve(repo),'public'),requests=new Map();
 await context.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.hostname==='telegram.org'&&url.pathname.startsWith('/js/telegram-web-app.js'))return route.fulfill({contentType:'application/javascript',body:telegram});
  if(url.hostname!=='rudi.test')return route.abort();
  if(url.pathname.startsWith('/api/')){
    requests.set(url.pathname,(requests.get(url.pathname)||0)+1);
    const data={ok:true,actor};
    if(url.pathname==='/api/shared-album')Object.assign(data,{configured:true,totalCount:250,photos:pictures});
    return route.fulfill({json:data});
  }
  const file=path.resolve(root,'.'+(url.pathname==='/'?'/index.html':url.pathname));
  if(!file.startsWith(root+path.sep))return route.abort();
  try{
   return await route.fulfill({body:await fs.readFile(file),contentType:types[path.extname(file)]||'application/octet-stream'});
  }catch{return route.fulfill({status:404,body:''})}
 });
 return requests;
}
async function metrics(cdp){
 if(!cdp)return {};
 const rows=await cdp.send('Performance.getMetrics');
 return Object.fromEntries(rows.metrics.map(row=>[row.name,row.value]));
}
async function one(browser,engine,repo,actor){
 const profile=devices['iPhone 13'];
 const context=await browser.newContext({...profile,userAgent:profile.userAgent+' Telegram',locale:'ru-RU',timezoneId:'Europe/Moscow',colorScheme:actor==='Диана'?'light':'dark',serviceWorkers:'block'});
 try{
  const req=await attach(context,repo,actor);
  const page=await context.newPage();
  const cdp=engine==='chromium'?await context.newCDPSession(page):null;
  if(cdp)await cdp.send('Performance.enable');
  let errorCount=0;page.on('pageerror',()=>errorCount++);
  await page.addInitScript(()=>{
   window.__rudiPerf={shift:0,longTasks:0,lcp:null};
   const add=(type,onEntry)=>{
    try{if(PerformanceObserver.supportedEntryTypes.includes(type))new PerformanceObserver(list=>list.getEntries().forEach(onEntry)).observe({type,buffered:true})}catch{}
   };
   add('layout-shift',e=>{if(!e.hadRecentInput)window.__rudiPerf.shift+=e.value});
   add('longtask',()=>{window.__rudiPerf.longTasks++});
   add('largest-contentful-paint',e=>{window.__rudiPerf.lcp=e.startTime});
  });
  const start=Date.now();
  await page.goto('http://rudi.test/',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>document.body.classList.contains('auth-ok')&&document.querySelector('#appTabBar'));
  const appReadyMs=Date.now()-start;
  await page.waitForTimeout(500);
  const startup=await page.evaluate(()=>{
   const resources=performance.getEntriesByType('resource').filter(e=>e.name.startsWith(location.origin));
   return {...__rudiPerf,scriptResources:resources.filter(e=>/\.js(\?|$)/.test(e.name)).length,cssResources:resources.filter(e=>/\.css(\?|$)/.test(e.name)).length};
  });
  const startMetric=await metrics(cdp);
  const startupNetwork=[...req.values()].reduce((a,b)=>a+b,0);
  const before=req.get('/api/shared-album')||0;
  // Real click handlers, allow mocked reads to settle before the next switch.
  await page.locator('#appTabBar [data-app-tab="photos"]').click();
  await page.waitForSelector('#sharedAlbumGrid button', {state:'attached'});
  await page.waitForTimeout(250);
  const albumRequests=(req.get('/api/shared-album')||0)-before;
  const firstItem=await page.locator('#sharedAlbumGrid button').count();
  assert.equal(firstItem,250);
  const summaryMetric=await metrics(cdp);
  return {appReadyMs,...startup,albumRequests,startupNetwork,errorCount,usedHeapMiB:startMetric.JSHeapUsedSize?startMetric.JSHeapUsedSize/1048576:null,albumWindowTaskMs:summaryMetric.TaskDuration?(summaryMetric.TaskDuration-startMetric.TaskDuration)*1000:null,albumWindowLayout:summaryMetric.LayoutCount===undefined?null:summaryMetric.LayoutCount-startMetric.LayoutCount};
 }finally{await context.close()}
}
async function main(){
 const [base,candidate]=process.argv.slice(2);
 if(!base||!candidate)throw Error('Provide baseline and candidate checkouts');
 for(const [engine,browserType] of [['chromium',chromium],['webkit',webkit]]){
  let browser;
  try{
   browser=await browserType.launch(engine==='chromium'&&process.env.RUDI_BROWSER_EXECUTABLE?{executablePath:process.env.RUDI_BROWSER_EXECUTABLE}:{});
   const pairs=[[],[]];
   for(let i=0;i<6;i++)for(const j of i%2?[1,0]:[0,1])pairs[j].push(await one(browser,engine,[base,candidate][j],scopes[i%2]));
   const report=pairs.map(rows=>Object.fromEntries(Object.keys(rows[0]).map(key=>[key,rows.every(r=>Number.isFinite(r[key]))?stat(rows.map(r=>r[key])):null])));
   console.log(JSON.stringify({engine,version:browser.version(),fixture:'Playwright intercepted localhost-equivalent, 6 cold contexts per build; mobile emulation; synthetic API/media; CSS theme alternates',before:report[0],after:report[1],samples:pairs}));
  }catch(error){console.error(engine+': '+String(error));process.exitCode=1}
  finally{await browser?.close()}
 }
}
void main();
