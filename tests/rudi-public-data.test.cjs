const test=require('node:test');
const assert=require('node:assert/strict');
const day='2026-12-10';
const forecast={current:{temperature_2m:1,weather_code:3},hourly:{time:[day+'T00:00'],temperature_2m:[1]},daily:{time:[day],temperature_2m_min:[-2],temperature_2m_max:[2],precipitation_sum:[0],sunrise:[day+'T09:00'],sunset:[day+'T16:00']}};
const now=()=>Date.parse(day+'T10:00:00Z');
const mkcache=()=>{const m=new Map();return {async match(k){return m.get(k.url)?.clone()},async put(k,v){m.set(k.url,v.clone())},async delete(k){return m.delete(k.url)}}}
const request=path=>new Request('https://rudi-public.example'+path,{headers:{Cookie:'private',Authorization:'Bearer private'}});
const data=async()=>import('../cloudflare/rudi-public-data-worker.mjs');
test('weather canonicalizes cache keys and serves identical public output without forwarding request headers',async()=>{
 const {createPublicDataWorker}=await data();const calls=[];const cache=mkcache();const worker=()=>createPublicDataWorker({cache,now,fetchImpl:async(url,options)=>{calls.push([String(url),options]);return Response.json(forecast)}});
 const first=await worker().fetch(request('/weather?city=murino&tracking=one'));const value=await first.json();
 assert.deepEqual(value,{...forecast,fetchedAt:now(),stale:false});assert.equal(first.headers.get('access-control-allow-origin'),'*');assert.equal(first.headers.has('access-control-allow-credentials'),false);
 const second=await worker().fetch(request('/weather?tracking=two&city=murino'));assert.deepEqual(await second.json(),value);
 assert.equal(calls.length,1);assert.match(calls[0][0],/^https:\/\/api\.open-meteo\.com\//);assert.match(calls[0][0],/latitude=60.0479/);assert.equal(calls[0][1].headers,undefined);
 assert.equal((await worker().fetch(request('/weather?city=unknown'))).status,400);
 assert.equal((await worker().fetch(new Request('https://rudi-public.example/market',{method:'POST'}))).status,405);
});
test('monthly forecast and five quotes maintain the existing shape; only expected providers run',async()=>{
 const {createPublicDataWorker}=await data();const calls=[];
 const fixture={error:[],result:{XXBTZUSD:{c:['100'],o:'90'},XETHZUSD:{c:['10'],o:'9'},USDTUSD:{c:['1'],o:'1'}}};
 const xml='<ValCurs>'+[['USD','80,0'],['EUR','90,0']].map(([c,v])=>'<Valute><CharCode>'+c+'</CharCode><Nominal>1</Nominal><Value>'+v+'</Value></Valute>').join('')+'</ValCurs>';
 const cache=mkcache();const worker=()=>createPublicDataWorker({cache,now,fetchImpl:async url=>{const host=new URL(url).hostname;calls.push(host);if(host==='seasonal-api.open-meteo.com')return Response.json({daily:{time:[day],temperature_2m_min:[0],temperature_2m_max:[2]}});if(host==='api.kraken.com')return Response.json(fixture);if(host==='www.cbr.ru')return new Response(xml);throw Error('wrong provider')}});
 const m=await (await worker().fetch(request('/weather?range=months'))).json();assert.deepEqual(m.days,[{date:day,min:0,max:2}]);assert.equal(m.month,'2026-12');
 const q=await (await worker().fetch(request('/market'))).json();assert.equal(q.ok,true);assert.equal(q.partial,false);assert.deepEqual(q.items.map(i=>i.value),[80,90,100,10,1]);
 assert.equal((await (await worker().fetch(request('/market?ignored=1'))).json()).cached,true);
 assert.deepEqual(calls.sort(),['api.kraken.com','seasonal-api.open-meteo.com','www.cbr.ru']);
});
test('upstream failures are not cached as success',async()=>{
 const {createPublicDataWorker}=await data();let n=0;const w=createPublicDataWorker({now,cache:mkcache(),fetchImpl:async()=>++n===1?new Response(null,{status:503}):Response.json(forecast)});
 assert.equal((await w.fetch(request('/weather'))).status,503);
 assert.equal((await w.fetch(request('/weather'))).status,200);
});
test('browser tries the anonymous edge first and falls back on invalid output without forwarding credentials',async()=>{
 const vm=require('node:vm');const fs=require('node:fs');const source=fs.readFileSync('public/weather.js','utf8');
 const worker='https://rudi-public-data.rudi-services.workers.dev';
 const visits=[];let edgeHealthy=true;
 const items=['usd-rub','eur-rub','btcusdt','ethusdt','usdtusd'].map(id=>({id,label:id,value:1}));
 const win={location:{protocol:'https:'}};
 vm.runInNewContext(source,{window:win,Intl,Date,setTimeout,clearTimeout,AbortController,localStorage:{getItem(){return null},setItem(){}},
  fetch:async(url,options)=>{visits.push({url,options});if(url===worker+'/market')return Response.json({ok:true,updatedAt:new Date().toISOString(),items});if(url.startsWith(worker)&&!edgeHealthy)return Response.json({malformed:true});return Response.json({...forecast,fetchedAt:Date.now(),stale:false})}});
 await win.RUDI_WEATHER.get({city:'murino'});assert.deepEqual(visits.map(v=>v.url),[worker+'/weather?forecast=v3&city=murino']);
 assert.equal(visits[0].options.credentials,'omit');assert.equal(visits[0].options.referrerPolicy,'no-referrer');assert.equal(visits[0].options.headers,undefined);
 assert.equal((await win.RUDI_PUBLIC_MARKET()).items.length,5);assert.equal((await win.RUDI_PUBLIC_MARKET()).items.length,5);
 assert.equal(visits.filter(v=>v.url===worker+'/market').length,1);
 edgeHealthy=false;await win.RUDI_WEATHER.get({city:'moscow'});await win.RUDI_WEATHER.get({city:'cairo'});
 assert.deepEqual(visits.slice(2).map(v=>v.url),[worker+'/weather?forecast=v3&city=moscow',
  '/api/index?route=weather&forecast=v3&city=moscow','/api/index?route=weather&forecast=v3&city=cairo']);
});
test('a provider outage serves stale forecast within bounds, but never caches the stale response',async()=>{
 const {createPublicDataWorker}=await data();const cache=mkcache();let clock=now(),offline=false;
 const worker=()=>createPublicDataWorker({cache,now:()=>clock,fetchImpl:async()=>offline?new Response(null,{status:503}):Response.json(forecast)});
 assert.equal((await worker().fetch(request('/weather'))).status,200);
 clock+=16*60000;offline=true;
 const fallback=await worker().fetch(request('/weather'));assert.equal(fallback.status,200);assert.equal((await fallback.json()).stale,true);assert.equal(fallback.headers.get('cache-control'),'no-store');
 clock+=2*60*60000;assert.equal((await worker().fetch(request('/weather'))).status,503);
});
