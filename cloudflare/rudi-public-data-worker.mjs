import weather from '../api/weather.cjs';
import market from '../api/market-ticker.cjs';

const CITIES=Object.freeze({
 spb:[59.9386,30.3141],murino:[60.0479,30.452],moscow:[55.7558,37.6173],belgorod:[50.5954,36.5873],
 bali:[-8.65,115.2167],bangkok:[13.7563,100.5018],antalya:[36.8969,30.7133],cairo:[30.0444,31.2357]
});
const PUBLIC_HEADERS={'Access-Control-Allow-Origin':'*','X-Content-Type-Options':'nosniff'};
const NO_STORE='no-store';
function json(value,status=200,ttl=0,headers={}){
 return Response.json(value,{status,headers:{...PUBLIC_HEADERS,'Cache-Control':ttl?'public, max-age='+ttl:NO_STORE,...headers}});
}
function createEdgeCache(cache){

 const key=(name)=>new Request('https://rudi-public-data.rudi-services.workers.dev/_public-data-cache/v1/'+name);
 return {
  async get(name){
   try{const response=await cache?.match(key(name));return response?await response.json():null}catch(_){return null}
  },
  async set(name,value,{ttl}){
   if(cache)try{await cache.put(key(name),Response.json(value,{headers:{'Cache-Control':'public, max-age='+ttl}}))}catch(_){}
  },
  async delete(name){if(cache)try{return await cache.delete(key(name))}catch(_){}return false}
 };
}
export function createPublicDataWorker({cache=globalThis.caches?.default,fetchImpl=globalThis.fetch,now=Date.now}={}){
 const edge=createEdgeCache(cache);

 const marketTickerCache={
  get:name=>edge.get('market/'+name),
  set:(name,value,options)=>edge.set('market/'+name,value,options),
  delete:name=>edge.delete('market/'+name)
 };
 return {async fetch(request){
  const url=new URL(request.url);
  if(!['/weather','/market','/health'].includes(url.pathname))return json({error:'Not found'},404);
  if(request.method!=='GET')return json({error:'Method not allowed'},405,0,{Allow:'GET'});
  if(url.pathname==='/health')return json({ok:true,service:'rudi-public-data',contract:1});
  if(url.pathname==='/weather'){
   const city=url.searchParams.get('city')||'spb';
   if(!Object.hasOwn(CITIES,city))return json({error:'Unknown weather city'},400);
   const monthly=url.searchParams.get('range')==='months';
   const range=monthly?'months':'forecast';
   const month=monthly?new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit'}).format(new Date(now())):'';
   const name='weather/'+range+'/'+city+(month?'/'+month:'');
   const fresh=monthly?6*3600:15*60;
   const max=monthly?48*3600:2*3600;
   const stored=await edge.get(name);
   const age=(now()-stored?.fetchedAt)/1000;
   const remaining=fresh-Math.max(0,age);
   if(Number.isFinite(age)&&age>=-60&&remaining>=1&&!stored.stale)return json(stored,200,Math.min(60,Math.floor(remaining)));
   try{
    const [latitude,longitude]=CITIES[city];
    const service=monthly?weather.createMonthlyWeatherService:weather.createWeatherService;
    const forecast=await service({latitude,longitude,now,fetchImpl})();
    await edge.set(name,forecast,{ttl:max});
    return json(forecast,200,forecast.stale?0:60);
   }catch(_){
    if(Number.isFinite(age)&&age>=-60&&age<=max)return json({...stored,stale:true});
    return json({error:'Weather temporarily unavailable'},503);
   }
  }
  try{
   const ticker=await market.readMarketTicker({marketTickerCache,fetchImpl,now:now(),isolateRequests:true});
   return json({ok:true,...ticker},200,ticker.stale||ticker.partial?0:60);
  }catch(_){return json({ok:false,error:'market-ticker-unavailable'},502)}
 }};
}
export default createPublicDataWorker();
