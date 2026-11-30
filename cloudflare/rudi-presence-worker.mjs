const ORIGIN='https://spb-daily-guide-bot.vercel.app';
const ACTORS=['Рустам','Диана'];
const NS='rudi-presence-v1',WINDOW=110000,TTL=900;
const enc=new TextEncoder();
const decode=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(s.length/4)*4,'=')),c=>c.charCodeAt(0));
export async function verifyPresenceToken(token,key,now=Date.now()){
 try{
  if(typeof token!=='string'||token.length>1024||! /^[a-f0-9]{64}$/.test(String(key||'')))return null;
  const [p,s,...rest]=token.split('.');
  if(rest.length||!p||!s||! /^[A-Za-z0-9_-]+$/.test(p)||! /^[A-Za-z0-9_-]{43}$/.test(s))return null;
  const k=await crypto.subtle.importKey('raw',enc.encode(key),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  if(!await crypto.subtle.verify('HMAC',k,decode(s),enc.encode(p)))return null;
  const d=JSON.parse(new TextDecoder().decode(decode(p))),t=Math.floor(now/1000);
  if(d.v!==1||d.aud!=='rudi-presence'||!ACTORS.includes(d.actor)||!Number.isInteger(d.iat)||!Number.isInteger(d.exp)||d.iat>t+15||d.exp<=t||d.exp<=d.iat||d.exp-d.iat>TTL)return null;
  return d.actor;
 }catch{return null}
}
function headers(){return {'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Authorization','Access-Control-Max-Age':'600','Vary':'Origin','Cache-Control':'private, no-store','Content-Type':'application/json; charset=utf-8'}}
function reply(status,body){return new Response(JSON.stringify(body),{status,headers:headers()})}
export default {async fetch(req,env){
 if(new URL(req.url).pathname!=='/presence')return reply(404,{ok:false,error:'not-found'});
 if(req.headers.get('Origin')!==ORIGIN)return reply(403,{ok:false,error:'origin-denied'});
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers:headers()});
 if(req.method!=='POST')return reply(405,{ok:false,error:'method-not-allowed'});
 const auth=req.headers.get('Authorization')||'';
 const actor=await verifyPresenceToken(auth.startsWith('Bearer ')?auth.slice(7):'',env.PRESENCE_KEY);
 if(!actor)return reply(401,{ok:false,error:'presence-auth-required'});
 try{
  const now=Date.now(),iso=new Date(now).toISOString(),other=ACTORS.find(a=>a!==actor);
  const result=await env.DB.batch([
   env.DB.prepare("INSERT INTO rudi_state (namespace,key,value,tags,expires_at,updated_at) VALUES (?1,?2,?3,?4,?5,?6) ON CONFLICT(namespace,key) DO UPDATE SET value=excluded.value,tags=excluded.tags,expires_at=excluded.expires_at,updated_at=excluded.updated_at WHERE rudi_state.updated_at<=excluded.updated_at").bind(NS,'actor:'+actor,JSON.stringify({seenAt:now}),'["rudi-presence"]',new Date(now+90*86400000).toISOString(),iso),
   env.DB.prepare("SELECT value,expires_at FROM rudi_state WHERE namespace=?1 AND key=?2").bind(NS,'actor:'+other)
  ]);
  if(!result[0]?.success||!result[1]?.success)throw Error('d1-unavailable');
  const row=result[1].results?.[0];let seen=0;
  if(row&&(!row.expires_at||Date.parse(row.expires_at)>now)){try{seen=Number(JSON.parse(row.value).seenAt||0)}catch{}}
  const valid=Number.isFinite(seen)&&seen>0&&seen<=now;
  return reply(200,{ok:true,checkedAt:iso,online:{[actor]:true,[other]:valid&&now-seen<=WINDOW},lastSeen:{[actor]:iso,[other]:valid?new Date(seen).toISOString():null}});
 }catch{return reply(503,{ok:false,error:'presence-unavailable'})}
}};
