const fs=require('node:fs');
const {test,expect}=require('@playwright/test');
const app=fs.readFileSync('public/app.js','utf8');
const read=(start,end)=>app.slice(app.indexOf(start),app.indexOf(end,app.indexOf(start)+1));
const motion=read('      const rudiMotionTimers=','      const APP_TABS=');
const route=read('      function canUseAppViewTransition','      function navigateToAppTab');
const tabbar=read('      function setupAppTabs','      function blockStateStorageKey');

for(const desktop of [false,true])test('no delayed or repeated page animation ('+(desktop?'desktop fallback':'mobile fallback')+')',async({page})=>{
  const errors=[];page.on('pageerror',err=>errors.push(err.message));
  await page.route('**/perf-fixture',route=>route.fulfill({contentType:'text/html',body:`<link rel="stylesheet" href="/app.css"><link rel="stylesheet" href="/presence.css"><body class="auth-ok" data-app-tab="home"><nav id="appTabBar"><button data-app-tab="home">Home</button><button data-app-tab="products">Products</button></nav><section id="home" data-app-tab-section="home">Home</section><section id="products" data-app-tab-section="products" hidden>Products</section><section class="fasting-page" id="fasting" data-app-tab-section="fasting" hidden>Fasting</section></body>`}));
  await page.goto('/perf-fixture');
  await page.evaluate(({route,motion,tabbar,desktop})=>{
    if(desktop)Object.defineProperty(navigator,'userAgent',{value:'Rudi test desktop'});
    Object.defineProperty(document,'startViewTransition',{value:undefined});
    new Function(`
      let appTransitionRevision=0,appViewTransitionActive=false,currentAppTab='home',appTabScroll={},scoreModalActor;
      let routeHistoryDepth=0,requestedItemId; const setupRudiTemporalControls=()=>{},setupFinancePage=()=>{},setupFinanceShortcuts=()=>{},ensureAppHistoryState=()=>{},installAppEdgeSwipeBack=()=>{},preloadAppTab=()=>{};
      const PRIMARY_NAV_TABS=new Set(['home','products']);
      const INTERNAL_ANIMATED_TABS=new Set(['fasting']);
      const tg=null,rudiMotionReduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
      const restorePrimaryTabBar=()=>{},persistAppTabScroll=()=>{},runTabSideEffects=()=>{},updateAppRoute=()=>{},loadFinances=async()=>{};
      const focusDeepLinkedItem=()=>{},closeCalendarConnections=()=>{},requestedInitialTab=()=>'home',routeFromLocation=()=>({tab:'home'}),loadWorkCalendar=()=>{};
      window.RudiMotion={scrollTabToTop(tab){window.scrollCalls=(window.scrollCalls||[]).concat(tab)}};
      function applyAppTab(tab){
        const changed=tab!==currentAppTab; currentAppTab=tab; document.body.dataset.appTab=tab;
        document.querySelectorAll('[data-app-tab-section]').forEach(el=>{el.hidden=el.dataset.appTabSection!==tab});
        if(changed&&!appViewTransitionActive&&!(tab==='home'||tab==='products'))animateRudiView(document.getElementById(tab));
      }
      ${motion}${route}${tabbar}
      window.go=tab=>runAppViewTransition(()=>applyAppTab(tab),{from:currentAppTab,to:tab});
      function navigateToAppTab(tab){window.go(tab)}
      setupAppTabs();
    `)();
    window.animationStarts=[];
    document.addEventListener('animationstart',event=>window.animationStarts.push([event.target.id,event.animationName]));
  },{route,motion,tabbar,desktop});
  await page.waitForTimeout(280);
  const primary=await page.evaluate(()=>{window.animationStarts=[];const at=performance.now();go('products');return {tab:document.body.dataset.appTab,synchronousTime:performance.now()-at};});
  expect(primary.tab).toBe('products');
  await page.waitForTimeout(280);
  expect(await page.evaluate(()=>animationStarts.filter(x=>x[0]==='products'))).toEqual([]);

  const subpage=await page.evaluate(()=>{const at=performance.now();go('fasting');return {tab:document.body.dataset.appTab,synchronousTime:performance.now()-at};});
  expect(subpage.tab).toBe('fasting');
  await page.waitForTimeout(820);
  expect(await page.evaluate(()=>animationStarts.filter(x=>x[0]==='fasting'))).toEqual([['fasting','rudi-opaque-route-enter']]);
  await page.evaluate(()=>{go('home');go('fasting');go('home');});
  await page.waitForTimeout(350);
  expect(await page.locator('body').getAttribute('data-app-tab')).toEqual('home');
  await page.getByRole('button',{name:'Home'}).click();
  await page.getByRole('button',{name:'Home'}).dblclick();
  expect(await page.evaluate(()=>scrollCalls)).toEqual(['home','home','home']);
  expect(errors).toEqual([]);
  console.log('Synchronous route update ms (fixture):', {primary:primary.synchronousTime,subpage:subpage.synchronousTime});
});

test('active-tab scroll helper returns the real scroller to zero without reduced-motion delay',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.route('**/perf-scroll-fixture',route=>route.fulfill({contentType:'text/html',body:`<!doctype html><main data-app-tab-section="home" style="height:2500px">Home</main><script src="/rudi-interactions.js"></script>`}));
  await page.goto('/perf-scroll-fixture');
  const offsets=await page.evaluate(()=>{
    document.scrollingElement.scrollTop=720;
    const before=document.scrollingElement.scrollTop;
    RudiMotion.scrollTabToTop('home');
    return [before,document.scrollingElement.scrollTop];
  });
  expect(offsets).toEqual([720,0]);
});
