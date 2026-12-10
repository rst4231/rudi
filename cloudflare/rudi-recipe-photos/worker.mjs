const MODEL='@cf/black-forest-labs/flux-1-schnell';
const MAX_IMAGE_BYTES=512*1024;
const MAX_DAILY_CAP=8;
const RETENTION_SECONDS=180*86400;
const BACKOFF_SECONDS=1800;
const KEY_FORMAT=/^[a-f0-9]{64}$/;
const noStore={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
const reply=status=>new Response(null,{status,headers:noStore});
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
 if(typeof value!=='string'||value.length>Math.ceil(MAX_IMAGE_BYTES/3)*4)return null;
 try{
  const raw=atob(value),bytes=Uint8Array.from(raw,char=>char.charCodeAt(0));
  if(bytes.length<6||bytes.length>MAX_IMAGE_BYTES||bytes[0]!==0xff||bytes[1]!==0xd8||bytes[2]!==0xff||
   bytes[bytes.length-2]!==0xff||bytes[bytes.length-1]!==0xd9)return null;
  return bytes.buffer;
 }catch(_){return null;}
}
export class RecipePhotos{
 constructor(ctx,env){
  this.storage=ctx.storage;
  this.sql=ctx.storage.sql;
  this.env=env;
  this.inflight=new Map();
  this.sql.exec('CREATE TABLE IF NOT EXISTS photos (key TEXT PRIMARY KEY, created INTEGER NOT NULL, photo BLOB NOT NULL)');
  this.sql.exec('CREATE INDEX IF NOT EXISTS photos_created ON photos(created)');
  this.sql.exec('CREATE TABLE IF NOT EXISTS attempts (key TEXT PRIMARY KEY, expires INTEGER NOT NULL)');
  this.sql.exec('CREATE INDEX IF NOT EXISTS attempts_expires ON attempts(expires)');
  this.sql.exec('CREATE TABLE IF NOT EXISTS budget (day INTEGER PRIMARY KEY, used INTEGER NOT NULL)');
 }
 first(query,...args){return this.sql.exec(query,...args).toArray()[0];}
 reserve(key,now){
  const day=Math.floor(now/86400);
  const configured=Number(this.env.RECIPE_PHOTO_DAILY_CAP??MAX_DAILY_CAP);
  const cap=Number.isInteger(configured)?Math.max(0,Math.min(MAX_DAILY_CAP,configured)):0;
  return this.storage.transactionSync(()=>{
   if(Number(this.first('SELECT expires FROM attempts WHERE key = ?',key)?.expires||0)>now)return 503;
   if(Number(this.first('SELECT used FROM budget WHERE day = ?',day)?.used||0)>=cap)return 429;
   this.sql.exec('DELETE FROM photos WHERE created < ?',now-RETENTION_SECONDS);
   this.sql.exec('DELETE FROM attempts WHERE expires <= ?',now);
   this.sql.exec('DELETE FROM budget WHERE day < ?',day);
   this.sql.exec('INSERT INTO budget(day,used) VALUES (?,1) ON CONFLICT(day) DO UPDATE SET used=used+1',day);
   this.sql.exec('INSERT INTO attempts(key,expires) VALUES (?,?)',key,now+BACKOFF_SECONDS);
   return 0;
  });
 }
 async generate(key,prompt,now){
  try{
   const output=await this.env.AI.run(MODEL,{prompt,steps:4});
   const bytes=decodeImage(output);
   if(!bytes)return null;
   this.sql.exec('INSERT OR IGNORE INTO photos(key,created,photo) VALUES (?,?,?)',key,now,bytes);
   return bytes;
  }catch(_){return null;}
 }
 async fetch(request){
  const {key,prompt}=await request.json();
  if(!KEY_FORMAT.test(key))return reply(400);
  const stored=this.first('SELECT photo FROM photos WHERE key = ?',key)?.photo;
  if(stored)return image(stored);
  let job=this.inflight.get(key);
  if(!job){
   if(typeof prompt!=='string'||!prompt||prompt.length>960)return reply(404);
   const now=Math.floor(Date.now()/1000),status=this.reserve(key,now);
   if(status)return reply(status);
   job=this.generate(key,prompt,now).finally(()=>this.inflight.delete(key));
   this.inflight.set(key,job);
  }
  const bytes=await job;
  return bytes?image(bytes):reply(503);
 }
}
export default {async fetch(request,env){
 const path=new URL(request.url).pathname;
 if(path!=='/recipe-photo')return reply(404);
 if(request.method!=='POST')return reply(405);
 if(!authorized(request,env.RECIPE_PHOTO_SECRET))return reply(401);
 try{
  const body=await request.text();
  if(body.length>1400)return reply(413);
  const {key,prompt}=JSON.parse(body);
  if(!KEY_FORMAT.test(key)||(prompt!=null&&typeof prompt!=='string'))return reply(400);
  const obj=env.RECIPE_PHOTOS.get(env.RECIPE_PHOTOS.idFromName('recipe-photos-v1'));
  return await obj.fetch(new Request('https://recipe-photos.internal/recipe-photo',{
   method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key,prompt})
  }));
 }catch(_){return reply(503);}
}};
