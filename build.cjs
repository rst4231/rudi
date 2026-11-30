const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { PNG } = require('pngjs');

const WEB_ASSETS = ['habit-history.js', 'supplement-course.js', 'task-completion-policy.js', 'home-hero-v2104.css', 'mood-history-v2101.css', 'mood-reason-v2105.css', 'finance-cards.css', 'crypto-signals.css', 'crypto-algorithms.css', 'recommendations.css', 'finance-wallet-currency.js', 'finance-obligation-dates.js', 'recommendations.js', 'crypto-signals.js', 'crypto-live.js', 'crypto-algorithms.js', 'home-note.css', 'home-note.js', 'home-offline.js', 'rudi-offline-pin.js', 'rudi-offline-content.js', 'rudi-offline-saves.js', 'rudi-offline-transactions.js', 'personal-center.css', 'personal-center.js', 'app.css', 'finance-decisions.css', 'finance-decisions-core.js', 'finance-decisions-ui.js', 'finance-bank.css', 'rudi-design-system.css', 'pwa-extras.css', 'calendar.css', 'calendar-offline.js', 'calendar-entertainment.css', 'calendar-entertainment.js', 'presence.css', 'presence.js', 'rudi-interactions.js', 'smart-home.css', 'car.css', 'profile-supplements.css', 'supplement-advanced.css', 'app.js', 'personal-task-editor.js', 'personal-task-editor.css', 'calendar-day-recap.js', 'wallet-brand-icons.js', 'finance-bank.js', 'crypto-wallets.css', 'crypto-wallets.js', 'pwa-extras.js', 'weather.js', 'bill-payment.js', 'bill-payment.css', 'weather-forecast.js', 'weather-forecast.css', 'rudi-effects.js', 'rudi-effects.css', 'personal-task-editor.js', 'personal-task-editor.css', 'meditation.js', 'meditation.css', 'meditation-audio.js', 'meditation-audio.css', 'smart-home.js', 'car.js', 'profile-supplements.js', 'mood-history.js', 'supplement-editor.js', 'supplement-advanced.js', 'product-extras.css', 'product-extras.js', 'finance-nav-icons.js', 'finance-nav-icons.css', 'rudi-games.js', 'rudi-games-extra.js', 'rudi-games.css', 'home-reference-layout.css', 'home-reference-layout.js'];

WEB_ASSETS.push('lulu-care.js','lulu-care.css','calendar-habits.js');

WEB_ASSETS.push('viewport.js','positive-emotion-chart.js','partner-profile.js','partner-profile.css');

WEB_ASSETS.push('fasting-history.js','finance-month-rollover.js','finance-shared-autosave.js');
WEB_ASSETS.push('finance-category-limits.js');
WEB_ASSETS.push('planning-cards.css','finance-monthly-plan-core.js','finance-monthly-plan.js');
WEB_ASSETS.push('cbt-content.js','cbt-core.js','cbt.js','cbt.css');

WEB_ASSETS.push('mood-catalog.js','mood-picker.js','mood-picker.css');

WEB_ASSETS.push('calendar-search.js');

WEB_ASSETS.push('notes-center.js','notes-center.css');

WEB_ASSETS.push('settings-ios.css');

const CHUNK_COUNT = 7;
const EXPECTED_SIZES = [9000, 9000, 9000, 9000, 9000, 9000, 1772];
const runtimeDir = path.join(__dirname, 'runtime');
const outputPath = path.join(runtimeDir, 'generated-runtime.cjs');
const eventsConfigPath = path.join(__dirname, 'config', 'events.json');
const versionConfigPath = path.join(__dirname, 'rudi-version.json');
const webIndexPath = path.join(__dirname, 'public', 'index.html');
const webServiceWorkerPath = path.join(__dirname, 'public', 'sw.js');

// Atomic replacement prevents concurrent readers from seeing temporarily empty HTML.
function writeBuiltFile(filePath, content) {
  const next = Buffer.isBuffer(content) ? content : Buffer.from(String(content));
  if (fs.existsSync(filePath) && fs.readFileSync(filePath).equals(next)) return false;
  const tempPath = filePath + '.tmp-' + process.pid + '-' + require('node:crypto').randomBytes(5).toString('hex');
  try {
    fs.writeFileSync(tempPath, next);
    fs.renameSync(tempPath, filePath);
  } finally {
    if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
  }
  return true;
}

function assertProductionGitDeployment(env = process.env) {
  const isVercelProduction = env?.VERCEL === '1' && (env?.VERCEL_TARGET_ENV || env?.VERCEL_ENV) === 'production';
  if (!isVercelProduction) return true;
  if (String(env?.VERCEL_GIT_COMMIT_SHA || '').trim()) return true;
  throw new Error('Git-backed production deployment is required so Vercel registers vercel.json cron jobs');
}

function replaceOnce(source, before, after, label) {
  const first = source.indexOf(before);
  if (first < 0) throw new Error(`Missing runtime patch target: ${label}`);
  if (source.indexOf(before, first + before.length) >= 0) throw new Error(`Ambiguous runtime patch target: ${label}`);
  return `${source.slice(0, first)}${after}${source.slice(first + before.length)}`;
}

function patchEventRuntime(source) {
  let next = source;

  next = replaceOnce(
    next,
    '  let successfulRubrics = 0;\n',
    '  let successfulRubrics = 0;\n  let concertRubricSucceeded=false;\n',
    'Yandex concert success state',
  );

  next = replaceOnce(
    next,
    '      successfulRubrics += 1;\n      for (const event of result.value) unique.set(String(event.id), event);',
    '      successfulRubrics += 1;\n      if(RELEVANT_RUBRICS[index]==="concert") concertRubricSucceeded=true;\n      for (const event of result.value) unique.set(String(event.id), event);',
    'Yandex concert success marker',
  );

  next = replaceOnce(
    next,
    '  if (successfulRubrics === 0) throw new Error("Все разделы Яндекс Афиши недоступны");',
    '  if(!concertRubricSucceeded) throw new Error("Яндекс Афиша: раздел концертов недоступен");\n  if (successfulRubrics === 0) throw new Error("Все разделы Яндекс Афиши недоступны");',
    'Yandex concert availability guard',
  );

  if (!fs.existsSync(eventsConfigPath)) throw new Error('Missing config/events.json');
  const eventsFallback = JSON.parse(fs.readFileSync(eventsConfigPath, 'utf8'));
  const runtimeEventsFallback = JSON.stringify({ blockedVenueTokens: eventsFallback.blockedVenueTokens || [] });
  const digestMarker = 'async function runNextDayDigest({dateKey=moscowDateKey(),dryRun=false,replaceCurrent=true}={}){';
  const eventConfigHelper = `const EVENTS_CONFIG_URL="https://raw.githubusercontent.com/rst4231/rudi/main/config/events.json";\nlet eventsConfigMemo=null;\nasync function loadEventsConfig(){\n if(eventsConfigMemo&&Date.now()-eventsConfigMemo.loadedAt<300000)return eventsConfigMemo.value;\n let value=${runtimeEventsFallback};\n try{const response=await fetch(EVENTS_CONFIG_URL,{headers:{"user-agent":"RUDI-Events-Config/1.0"},cache:"no-store"});if(response.ok){const remote=await response.json();if(Array.isArray(remote?.blockedVenueTokens))value={blockedVenueTokens:remote.blockedVenueTokens};}}catch(error){console.warn("Event config load failed",{reason:error instanceof Error?error.message:"unknown error"});}\n eventsConfigMemo={loadedAt:Date.now(),value};return value;\n}\nfunction eventVenueAllowed(event,blockedVenueTokens){\n const haystack=JSON.stringify(event||{}).toLowerCase().replace(/ё/g,"е");\n return !(blockedVenueTokens||[]).some(token=>{const normalized=String(token||"").trim().toLowerCase().replace(/ё/g,"е");return normalized&&haystack.includes(normalized);});\n}\n`;
  const retryHelper = 'async function retryEventSource(name,load,attempts=3){\n let lastError;\n for(let attempt=1;attempt<=attempts;attempt++){\n  try{return await load();}\n  catch(error){\n   lastError=error;\n   console.warn("Event source attempt failed",{source:name,attempt,reason:error instanceof Error?error.message:"unknown error"});\n   if(attempt<attempts) await new Promise(resolve=>setTimeout(resolve,250*attempt));\n  }\n }\n throw lastError;\n}\n';
  next = replaceOnce(next, digestMarker, `${eventConfigHelper}${retryHelper}${digestMarker}`, 'event helpers');

  next = replaceOnce(
    next,
    ' const [all,stage,previous,current]=await Promise.all([fetchYandexEvents(dateKey),fetchStageStandupEvents(dateKey),loadEventDigestMessageIds(previousDate),replaceCurrent?loadEventDigestMessageIds(dateKey):Promise.resolve([])]);\n const concerts=all.filter(e=>genre(e)).sort((a,b)=>(a.dates?.[0]?.start||0)-(b.dates?.[0]?.start||0));\n const messages=[concertsMessage(dateKey,concerts),stageMessage(dateKey,stage)];\n if(dryRun)return {date:dateKey,sent:false,concertCount:concerts.length,stageCount:stage.length,concerts:concerts.map(e=>({title:e.title,time:eventTimeLabel(e,dateKey),genre:genre(e),url:e.site_url})),stage:stage.map(e=>({title:e.title,time:eventTimeLabel(e,dateKey),url:e.site_url})),preview:{concerts:messages[0],stage:messages[1]}};',
    ' const [sourceResults,previous,current,eventsConfig]=await Promise.all([Promise.allSettled([retryEventSource("yandex",()=>fetchYandexEvents(dateKey)),retryEventSource("stage",()=>fetchStageStandupEvents(dateKey))]),loadEventDigestMessageIds(previousDate),replaceCurrent?loadEventDigestMessageIds(dateKey):Promise.resolve([]),loadEventsConfig()]);\n const [yandexResult,stageResult]=sourceResults;\n try{if(typeof globalThis.__RUDI_RECORD_EVENT_SOURCE_STATE__==="function"){await Promise.all([globalThis.__RUDI_RECORD_EVENT_SOURCE_STATE__("events:yandex",dateKey,yandexResult),globalThis.__RUDI_RECORD_EVENT_SOURCE_STATE__("events:stage",dateKey,stageResult)]);}}catch(error){console.warn("Event source health hook failed",{reason:error instanceof Error?error.message:"unknown error"});}\n if(yandexResult.status==="rejected") console.warn("Yandex events source failed",{reason:yandexResult.reason instanceof Error?yandexResult.reason.message:"unknown error"});\n if(stageResult.status==="rejected") console.warn("Stage events source failed",{reason:stageResult.reason instanceof Error?stageResult.reason.message:"unknown error"});\n if(yandexResult.status==="rejected"&&stageResult.status==="rejected") throw new Error(`Event sources unavailable: Yandex=${yandexResult.reason instanceof Error?yandexResult.reason.message:"unknown"}; Stage=${stageResult.reason instanceof Error?stageResult.reason.message:"unknown"}`);\n const blockedVenueTokens=Array.isArray(eventsConfig?.blockedVenueTokens)?eventsConfig.blockedVenueTokens:[];\n const all=(yandexResult.status==="fulfilled"?yandexResult.value:[]).filter(event=>eventVenueAllowed(event,blockedVenueTokens)); const stage=(stageResult.status==="fulfilled"?stageResult.value:[]).filter(event=>eventVenueAllowed(event,blockedVenueTokens));\n const concerts=all.filter(e=>genre(e)).sort((a,b)=>(a.dates?.[0]?.start||0)-(b.dates?.[0]?.start||0));\n const messages=[]; const preview={concerts:null,stage:null};\n if(yandexResult.status==="fulfilled"){preview.concerts=concertsMessage(dateKey,concerts);messages.push(preview.concerts);}\n if(stageResult.status==="fulfilled"){preview.stage=stageMessage(dateKey,stage);messages.push(preview.stage);}\n if(dryRun)return {date:dateKey,sent:false,concertCount:concerts.length,stageCount:stage.length,concerts:concerts.map(e=>({title:e.title,time:eventTimeLabel(e,dateKey),genre:genre(e),url:e.site_url})),stage:stage.map(e=>({title:e.title,time:eventTimeLabel(e,dateKey),url:e.site_url})),preview};',
    'digest source isolation and venue exclusions',
  );

  return next;
}

function patchRetiredRuntime(source) {
  let next = replaceOnce(
    source,
    'const recipes=sections.has("recipe")?Object.keys(MEAL_META).map(m=>chooseRecipe(m,dateKey,rh.sentIds)):[];',
    'const recipes=[];',
    'retired recipe generation',
  );
  next = next.replace(/sections\.has\(\s*(["'])facts\1\s*\)/g, 'false');
  next = replaceOnce(next, ' await run("clients",()=>runClientDigest({dateKey,dryRun}));', '', 'retired For Di daily generation');

  return next;
}

function resolveVersionLabel(env = process.env, versionConfig = null) {
  const config = versionConfig || JSON.parse(fs.readFileSync(versionConfigPath, 'utf8'));
  const fallback = String(config?.current || '').trim();
  const commitMessage = String(env?.VERCEL_GIT_COMMIT_MESSAGE || '').trim();
  const releaseMatch = commitMessage.match(/\bRUDI\s+(v\d+(?:\.\d+)?)\b/i);
  const label = releaseMatch?.[1] || fallback;
  if (!/^v\d+(?:\.\d+)?$/.test(label)) throw new Error('Invalid RUDI version');
  return label;
}

function syncWebVersion(env = process.env) {
  if (!fs.existsSync(versionConfigPath)) throw new Error('Missing rudi-version.json');
  if (!fs.existsSync(webIndexPath)) throw new Error('Missing public/index.html');

  const versionConfig = JSON.parse(fs.readFileSync(versionConfigPath, 'utf8'));
  const label = resolveVersionLabel(env, versionConfig);
  const assetVersion = label.replace(/^v/i, '');

  let html = fs.readFileSync(webIndexPath, 'utf8');
  for(const name of ['product-extras.css','product-extras.js']){
    const escaped=name.replace(/\./g,'\\.');
    html=html.replace(new RegExp('/'+escaped+'\\?v=[^"\\s]+','g'),'/'+name+'?v='+assetVersion);
  }
  for (const name of WEB_ASSETS) {
    const ext = path.extname(name);
    const stem = path.basename(name, ext);
    const pattern = new RegExp('/assets/' + stem + '\\.[a-f0-9]{12}\\' + ext, 'g');
    html = html.replace(pattern, '/' + name + '?v=' + assetVersion);
    const sourceUrl = new RegExp('/' + name.replace(/\./g, '\\.') + '\\?v=[0-9.]+', 'g');
    html = html.replace(sourceUrl, '/' + name + '?v=' + assetVersion);
  }
  for(const name of ['crypto-wallets.css','crypto-wallets.js','crypto-signals.css','crypto-signals.js','crypto-algorithms.css','crypto-algorithms.js','personal-task-editor.js','personal-task-editor.css','meditation.js','meditation.css','meditation-audio.js','meditation-audio.css']){
    const escaped=name.replace(/\./g,'\\.');
    html=html.replace(new RegExp('/'+escaped+'\\?v=[^"\\s]+','g'),'/'+name+'?v='+assetVersion);
  }
  html = html.replace(/\/home-note\.css\?v=[^"]+/g, '/home-note.css?v=' + assetVersion);
  html = html.replace(/\/home-note\.js\?v=[^"]+/g, '/home-note.js?v=' + assetVersion);
  html = html.replace(/\/personal-center\.css\?v=[^"]+/g, '/personal-center.css?v=' + assetVersion);
  html = html.replace(/\/personal-center\.js\?v=[^"]+/g, '/personal-center.js?v=' + assetVersion);
  html = html.replace(/\/app\.css\?v=[^"]+/g, '/app.css?v=' + assetVersion);
  html = html.replace(/\/finance-decisions\.css\?v=[^"'\s]+/g, '/finance-decisions.css?v=' + assetVersion);
  html = html.replace(/\/finance-decisions-core\.js\?v=[^"'\s]+/g, '/finance-decisions-core.js?v=' + assetVersion);
  html = html.replace(/\/finance-decisions-ui\.js\?v=[^"'\s]+/g, '/finance-decisions-ui.js?v=' + assetVersion);
  html = html.replace(/\/finance-bank\.css\?v=[^"]+/g, '/finance-bank.css?v=' + assetVersion);
  html = html.replace(/\/rudi-design-system\.css\?v=[^"]+/g, '/rudi-design-system.css?v=' + assetVersion);
  html = html.replace(/\/pwa-extras\.css\?v=[^"]+/g, '/pwa-extras.css?v=' + assetVersion);
  html = html.replace(/\/calendar\.css\?v=[^"]+/g, '/calendar.css?v=' + assetVersion);
  html = html.replace(/\/calendar-offline\.js\?v=[^"]+/g, '/calendar-offline.js?v=' + assetVersion);
  html = html.replace(/\/home-offline\.js\?v=[^"]+/g, '/home-offline.js?v=' + assetVersion);
  html = html.replace(/\/calendar-entertainment\.css\?v=[^"]+/g, '/calendar-entertainment.css?v=' + assetVersion);
  html = html.replace(/\/calendar-entertainment\.js\?v=[^"]+/g, '/calendar-entertainment.js?v=' + assetVersion);
  html = html.replace(/\/presence\.css\?v=[^"]+/g, '/presence.css?v=' + assetVersion);
  html = html.replace(/\/presence\.js\?v=[^"]+/g, '/presence.js?v=' + assetVersion);
  html = html.replace(/\/smart-home\.css\?v=[^"]+/g, '/smart-home.css?v=' + assetVersion);
  html = html.replace(/\/car\.css\?v=[^"]+/g, '/car.css?v=' + assetVersion);
  html = html.replace(/\/app\.js\?v=[^"]+/g, '/app.js?v=' + assetVersion);
  for (const name of ['personal-task-editor.js', 'personal-task-editor.css']) {
    const escaped = name.replace(/\./g, '\\.');
    html = html.replace(new RegExp('/' + escaped + '\\?v=[^"\\s]+', 'g'), '/' + name + '?v=' + assetVersion);
  }
  html = html.replace(/\/calendar-day-recap\.js\?v=[^"]+/g, '/calendar-day-recap.js?v=' + assetVersion);
  html = html.replace(/\/wallet-brand-icons\.js\?v=[^"]+/g, '/wallet-brand-icons.js?v=' + assetVersion);
  html = html.replace(/\/finance-bank\.js\?v=[^"]+/g, '/finance-bank.js?v=' + assetVersion);
  html = html.replace(/\/pwa-extras\.js\?v=[^"]+/g, '/pwa-extras.js?v=' + assetVersion);
  html = html.replace(/\/smart-home\.js\?v=[^"]+/g, '/smart-home.js?v=' + assetVersion);
  html = html.replace(/\/weather\.js\?v=[^"]+/g, '/weather.js?v=' + assetVersion);
  html = html.replace(/\/rudi-effects\.js\?v=[^"]+/g, '/rudi-effects.js?v=' + assetVersion);
  html = html.replace(/\/rudi-effects\.css\?v=[^"]+/g, '/rudi-effects.css?v=' + assetVersion);
  html = html.replace(/\/mood-history\.js\?v=[^"]+/g, '/mood-history.js?v=' + assetVersion);
  html = html.replace(/\/profile-supplements\.css\?v=[^"]+/g, '/profile-supplements.css?v=' + assetVersion);
  html = html.replace(/\/supplement-advanced\.css\?v=[^"]+/g, '/supplement-advanced.css?v=' + assetVersion);
  html = html.replace(/\/profile-supplements\.js\?v=[^"]+/g, '/profile-supplements.js?v=' + assetVersion);
  html = html.replace(/\/supplement-editor\.js\?v=[^"]+/g, '/supplement-editor.js?v=' + assetVersion);
  html = html.replace(/\/supplement-advanced\.js\?v=[^"]+/g, '/supplement-advanced.js?v=' + assetVersion);
  html = html.replace(/\/car\.js\?v=[^"]+/g, '/car.js?v=' + assetVersion);
  html = html.replace(/\/changan-uni-v-(?:header|black)\.webp\?v=[^"]+/g, value => value.split('?')[0] + '?v=' + assetVersion);
  html = html.replace(/\/manifest\.webmanifest\?v=[^"]+/g, '/manifest.webmanifest?v=' + assetVersion);
  html = html.replace(
    /(<meta name="rudi-version" content=")[^"]*(")/,
    '$1' + label + '$2'
  );
  // Feature modules stay outside the large legacy application bundle.
  // Inject only absent tags, and version every URL on subsequent builds.
  const featureStyles=['finance-nav-icons.css','rudi-games.css'];
  const featureScripts=['finance-nav-icons.js','rudi-games.js','rudi-games-extra.js'];
  for(const name of featureStyles){
    const pattern=new RegExp('/'+name.replace(/\./g,'\\.')+'\\?v=[^"\\s]+','g');
    if(pattern.test(html)) html=html.replace(pattern,'/'+name+'?v='+assetVersion);
    else html=html.replace('</head>','  <link rel="stylesheet" href="/'+name+'?v='+assetVersion+'">\n</head>');
  }
  for(const name of featureScripts){
    const pattern=new RegExp('/'+name.replace(/\./g,'\\.')+'\\?v=[^"\\s]+','g');
    if(pattern.test(html)) html=html.replace(pattern,'/'+name+'?v='+assetVersion);
    else html=html.replace('</head>','  <script defer src="/'+name+'?v='+assetVersion+'"></script>\n</head>');
  }
  writeBuiltFile(webIndexPath, html);
  // Tiny uncached release marker for Telegram/iOS environments where SW updates lag.
  writeBuiltFile(path.join(__dirname, 'public', 'version.json'), JSON.stringify({ version: label }) + '\n');
  if (fs.existsSync(webServiceWorkerPath)) {
    let serviceWorker = fs.readFileSync(webServiceWorkerPath, 'utf8');
    serviceWorker = serviceWorker.replace(/const CACHE_NAME='rudi-shell-v[^']+';/, "const CACHE_NAME='rudi-shell-" + label + "';");
    serviceWorker = serviceWorker.replace(
      /(\/[a-zA-Z0-9._-]+\.(?:js|css)\?v=)[0-9.]+/g,
      (_, prefix) => prefix + assetVersion
    );
    writeBuiltFile(webServiceWorkerPath, serviceWorker);
  }
  return label;
}


function resizePngNearest(source, width, height, {contain=1}={}) {
  const out = new PNG({ width, height, colorType: 6 });
  for (let i = 0; i < out.data.length; i += 4) {
    out.data[i] = 255; out.data[i + 1] = 255; out.data[i + 2] = 255; out.data[i + 3] = 255;
  }
  const scale = Math.min(width / source.width, height / source.height) * contain;
  const drawW = Math.max(1, Math.round(source.width * scale));
  const drawH = Math.max(1, Math.round(source.height * scale));
  const offsetX = Math.floor((width - drawW) / 2);
  const offsetY = Math.floor((height - drawH) / 2);
  for (let y = 0; y < drawH; y += 1) {
    const sy = Math.min(source.height - 1, Math.floor(y * source.height / drawH));
    for (let x = 0; x < drawW; x += 1) {
      const sx = Math.min(source.width - 1, Math.floor(x * source.width / drawW));
      const si = (sy * source.width + sx) * 4;
      const di = ((offsetY + y) * width + (offsetX + x)) * 4;
      const a = source.data[si + 3] / 255;
      out.data[di] = Math.round(source.data[si] * a + 255 * (1 - a));
      out.data[di + 1] = Math.round(source.data[si + 1] * a + 255 * (1 - a));
      out.data[di + 2] = Math.round(source.data[si + 2] * a + 255 * (1 - a));
      out.data[di + 3] = 255;
    }
  }
  return out;
}

function buildRudiIcons() {
  const publicDir = path.join(__dirname, 'public');
  const sourcePath = path.join(publicDir, 'icon-192-rudi-v459.png');
  if (!fs.existsSync(sourcePath)) throw new Error('Missing RUDI icon source: icon-192-rudi-v459.png');
  const source = PNG.sync.read(fs.readFileSync(sourcePath));
  const outputs = [
    ['favicon-rudi-v460.png', 32, 32, 1],
    ['apple-touch-icon-rudi-v460.png', 180, 180, 1],
    ['icon-192-rudi-v460.png', 192, 192, 1],
    ['icon-512.svg', 512, 512, 1],
    ['icon-maskable.svg', 512, 512, 0.82],
  ];
  for (const [name, width, height, contain] of outputs) {
    const png = resizePngNearest(source, width, height, { contain });
    fs.writeFileSync(path.join(publicDir, name), PNG.sync.write(png, { colorType: 6 }));
  }
}

function syncServiceWorkerPrecache(assetPaths) {
  if (!fs.existsSync(webServiceWorkerPath)) return;
  const basePrecache = [
    '/',
    '/manifest.webmanifest',
    '/icons/wallet-pionex.png',
    '/battle-ocean.svg',
    '/favicon-rudi-v460.png',
    '/apple-touch-icon-rudi-v460.png',
    '/icon-192-rudi-v460.png',
    '/icon-512.svg',
    '/icon-maskable.svg',
    '/home-scene-morning.svg?v=2.104',
    '/home-scene-day.svg?v=2.104',
    '/home-scene-evening.svg?v=2.104',
    '/home-scene-night.svg?v=4.43',
    '/poslanie-background.png?v=1.8.9',
    '/lulu-avatar-hq.webp?v=4.393',
    '/changan-uni-v-black.webp?v=' + String(JSON.parse(fs.readFileSync(versionConfigPath, 'utf8')).current||'v4.277').replace(/^v/i,''),
  ];
  const precache = [...new Set([...basePrecache, ...assetPaths])];
  let serviceWorker = fs.readFileSync(webServiceWorkerPath, 'utf8');
  const pattern = /const PRECACHE=\[[\s\S]*?\];/;
  if (!pattern.test(serviceWorker)) throw new Error('Missing service worker precache block');
  serviceWorker = serviceWorker.replace(pattern, 'const PRECACHE=' + JSON.stringify(precache, null, 2) + ';');
  writeBuiltFile(webServiceWorkerPath, serviceWorker);
}

function buildWebAssets(env = process.env) {
  buildRudiIcons();
  // Keep core web assets on stable public paths, but precache the exact release
  // URLs so iOS/Telegram can never fall back to an older shell after an update.
  const versionConfig = JSON.parse(fs.readFileSync(versionConfigPath, 'utf8'));
  const label = resolveVersionLabel(env, versionConfig);
  const assetVersion = label.replace(/^v/i, '');
  const missingAssets = WEB_ASSETS.filter((name) => !fs.existsSync(path.join(__dirname, 'public', name)));
  if (missingAssets.length) throw new Error('Missing web assets: ' + missingAssets.join(', '));
  // Noncritical finance files use Promise.allSettled, after critical shell cache.
  const versionedAssets = WEB_ASSETS.map(name => '/' + name + '?v=' + assetVersion);
  syncServiceWorkerPrecache(versionedAssets);
}


/* Integrate personal note into the existing per-user home tile order.
   The legacy runtime is stored as compressed chunks; make a targeted,
   version-checked build-time patch instead of duplicating the drag handler. */
function buildRuntime() {
  assertProductionGitDeployment();
  // Fail before packaging if new API entrypoints exceed the Hobby quota.
  const functions = fs.readdirSync(path.join(__dirname, 'api')).filter(name => /\.(?:js|ts|mjs)$/.test(name));
  if (functions.length > 12) throw new Error('Vercel Hobby function limit exceeded: ' + functions.length + '/12');
  syncWebVersion();
  const parts = [];

  for (let index = 0; index < CHUNK_COUNT; index += 1) {
    const filePath = path.join(runtimeDir, `chunk${index}.txt`);
    if (!fs.existsSync(filePath)) throw new Error(`Missing RUDI runtime chunk: chunk${index}.txt`);
    const raw = fs.readFileSync(filePath, 'utf8');
    const size = Buffer.byteLength(raw, 'utf8');
    if (size !== EXPECTED_SIZES[index]) throw new Error(`Unexpected size for chunk${index}.txt: ${size}, expected ${EXPECTED_SIZES[index]}`);
    parts.push(raw.trim());
  }

  const compressed = Buffer.from(parts.join(''), 'base64');
  const unpacked = zlib.gunzipSync(compressed).toString('utf8');
  const code = patchRetiredRuntime(patchEventRuntime(unpacked));
  fs.writeFileSync(outputPath, code);
  return { outputPath, bytes: Buffer.byteLength(code) };
}

if (require.main === module) {
  const result = buildRuntime();
  buildWebAssets();
  console.log(`RUDI runtime built locally: ${result.bytes} bytes`);
}

module.exports = { buildRuntime, resolveVersionLabel, syncWebVersion, buildWebAssets, syncServiceWorkerPrecache, buildRudiIcons, CHUNK_COUNT, EXPECTED_SIZES, patchEventRuntime, patchRetiredRuntime, assertProductionGitDeployment };

