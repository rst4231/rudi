const MODEL='@cf/black-forest-labs/flux-1-schnell';
const MAX_IMAGE_BYTES=1536*1024;
const MAX_STORED_IMAGE_BYTES=384*1024*1024;
const MAX_DAILY_CAP=8;
const MAX_TEST_DAILY_CAP=42;
const RETENTION_SECONDS=180*86400;
const BACKOFF_SECONDS=120;
const KEY_FORMAT=/^[a-f0-9]{64}$/;
const noStore={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
const reply=(status,reason='unavailable')=>new Response(null,{status,headers:{...noStore,'X-RUDI-Photo-Status':reason}});
const image=bytes=>new Response(bytes,{headers:{
 ...noStore,'Content-Type':'image/jpeg','Content-Length':String(bytes.byteLength)
}});

function authorized(request,secret){
 const provided=request.headers.get('Authorization')||'';
 if(typeof secret!=='string'||secret.length<32)return false;
 const expected='Bearer '+secret;
 if(provided.length!==expected.length)return false;
 let diff=0;
 for(let i=0;i<expected.length;i++)diff|=provided.charCodeAt(i)^expected.charCodeAt(i);
 return diff===0;
}
function decodeImage(result){
 const value=result?.image;
 if(typeof value!=='string')return {reason:'invalid-image'};
 if(value.length>Math.ceil(MAX_IMAGE_BYTES/3)*4)return {reason:'image-too-large'};
 try{
  let bytes;
  if(typeof Uint8Array.fromBase64==='function'){
   bytes=Uint8Array.fromBase64(value);
  }else{
   const raw=atob(value);
   bytes=new Uint8Array(raw.length);
   for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
  }
  if(bytes.length>MAX_IMAGE_BYTES)return {reason:'image-too-large'};
  if(bytes.length<6||bytes[0]!==0xff||bytes[1]!==0xd8||bytes[2]!==0xff||
   bytes[bytes.length-2]!==0xff||bytes[bytes.length-1]!==0xd9)return {reason:'invalid-image'};
  return {bytes:bytes.buffer};
 }catch(_){return {reason:'invalid-image'};}
}
function safeProviderCode(error){
 const value=String(error?.code||error?.status||'');
 return /^\d{3,5}$/.test(value)?value:undefined;
}
export class RecipePhotos{
 constructor(ctx,env){
  this.storage=ctx.storage;
  this.sql=ctx.storage.sql;
  this.env=env;
  this.inflight=new Map();
  this.sql.exec('CREATE TABLE IF NOT EXISTS photos (key TEXT PRIMARY KEY, created INTEGER NOT NULL, photo BLOB NOT NULL)');
  this.sql.exec('CREATE INDEX IF NOT EXISTS photos_created ON photos(created)');
  this.sql.exec('CREATE TABLE IF NOT EXISTS attempts_v2 (key TEXT PRIMARY KEY, expires INTEGER NOT NULL)');
  this.sql.exec('CREATE INDEX IF NOT EXISTS attempts_v2_expires ON attempts_v2(expires)');
  this.sql.exec('CREATE TABLE IF NOT EXISTS budget (day INTEGER PRIMARY KEY, used INTEGER NOT NULL)');
  this.sql.exec('CREATE TABLE IF NOT EXISTS test_budget (day INTEGER PRIMARY KEY, used INTEGER NOT NULL)');
 }
 first(query,...args){return this.sql.exec(query,...args).toArray()[0];}
 reserve(key,now,testMode){
  const day=Math.floor(now/86400);
  const configured=Number(this.env.RECIPE_PHOTO_DAILY_CAP??MAX_DAILY_CAP);
  const cap=testMode?MAX_TEST_DAILY_CAP:Number.isInteger(configured)?Math.max(0,Math.min(MAX_DAILY_CAP,configured)):0;
  const budget=testMode?'test_budget':'budget';
  return this.storage.transactionSync(()=>{
   if(Number(this.first('SELECT expires FROM attempts_v2 WHERE key = ?',key)?.expires||0)>now)return 503;
   if(Number(this.first('SELECT used FROM '+budget+' WHERE day = ?',day)?.used||0)>=cap)return 429;
   this.sql.exec('DELETE FROM photos WHERE created < ?',now-RETENTION_SECONDS);
   this.sql.exec('DELETE FROM attempts_v2 WHERE expires <= ?',now);
   this.sql.exec('DELETE FROM '+budget+' WHERE day < ?',day);
   this.sql.exec('INSERT INTO '+budget+'(day,used) VALUES (?,1) ON CONFLICT(day) DO UPDATE SET used=used+1',day);
   this.sql.exec('INSERT INTO attempts_v2(key,expires) VALUES (?,?)',key,now+BACKOFF_SECONDS);
   return 0;
  });
 }
 async generate(key,prompt,now){
  const started=Date.now();
  let output;
  try{
   output=await this.env.AI.run(MODEL,{prompt,steps:4});
  }catch(error){
   console.warn('RUDI_RECIPE_PHOTO',JSON.stringify({result:'provider-error',code:safeProviderCode(error),ms:Date.now()-started}));
   return {reason:'provider-error'};
  }
  const decoded=decodeImage(output);
  if(!decoded.bytes){
   console.warn('RUDI_RECIPE_PHOTO',JSON.stringify({result:decoded.reason,ms:Date.now()-started}));
   return decoded;
  }
  try{
   this.storage.transactionSync(()=>{
    this.sql.exec('INSERT OR IGNORE INTO photos(key,created,photo) VALUES (?,?,?)',key,now,decoded.bytes);
    const total=Number(this.first('SELECT SUM(length(photo)) AS bytes FROM photos')?.bytes||0);
    if(total>MAX_STORED_IMAGE_BYTES){
     this.sql.exec('DELETE FROM photos WHERE key IN (SELECT key FROM (SELECT key, SUM(length(photo)) OVER (ORDER BY created DESC, key DESC) AS bytes FROM photos) WHERE bytes > ?)',MAX_STORED_IMAGE_BYTES);
    }
   });
  }catch(_){
   // A storage error must not discard a valid picture already generated.
   console.warn('RUDI_RECIPE_PHOTO',JSON.stringify({result:'cache-write-error',ms:Date.now()-started,bytes:decoded.bytes.byteLength}));
  }
  return decoded;
 }
 async fetch(request){
  const {key,prompt,testUntil}=await request.json();
  if(!KEY_FORMAT.test(key))return reply(400);
  const stored=this.first('SELECT photo FROM photos WHERE key = ?',key)?.photo;
  if(stored)return image(stored);
  let job=this.inflight.get(key);
  if(!job){
   if(typeof prompt!=='string'||!prompt||prompt.length>960)return reply(404,'cache-miss');
   const nowMs=Date.now(),now=Math.floor(nowMs/1000);
   const testMode=Number.isSafeInteger(testUntil)&&testUntil>nowMs&&testUntil<=nowMs+3600000;
   const status=this.reserve(key,now,testMode);
   if(status)return reply(status,status===429?'daily-cap':'cooldown');
   job=this.generate(key,prompt,now).finally(()=>this.inflight.delete(key));
   this.inflight.set(key,job);
  }
  const result=await job;
  return result.bytes?image(result.bytes):reply(503,result.reason);
 }
}
export default {async fetch(request,env){
 const path=new URL(request.url).pathname;
 if(path!=='/recipe-photo')return reply(404);
 if(request.method!=='POST')return reply(405);
 if(!authorized(request,env.RECIPE_PHOTO_SECRET))return reply(401,'unauthorized');
 try{
  const body=await request.text();
  if(body.length>1400)return reply(413);
  const {key,prompt,testUntil}=JSON.parse(body);
  if(!KEY_FORMAT.test(key)||(prompt!=null&&typeof prompt!=='string'))return reply(400);
  const obj=env.RECIPE_PHOTOS.get(env.RECIPE_PHOTOS.idFromName('recipe-photos-v1'));
  return await obj.fetch(new Request('https://recipe-photos.internal/recipe-photo',{
   method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key,prompt,testUntil})
  }));
 }catch(_){
  console.warn('RUDI_RECIPE_PHOTO',JSON.stringify({result:'worker-unavailable'}));
  return reply(503,'worker-unavailable');
 }
}};
