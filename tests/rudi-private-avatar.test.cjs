const assert=require('node:assert/strict');
const fs=require('node:fs');
const {test}=require('node:test');
const crypto=require('node:crypto');
const src=fs.readFileSync('api/partner-message.js','utf8');
const start=src.indexOf('const TELEGRAM_PROFILE_CACHE_TTL_MS');
const end=src.indexOf('function tickTickOAuthStateKey',start);
const boot=new Function('crypto',src.slice(start,end)+'\nreturn {readTelegramProfile,telegramProfileDelta};');
test('Telegram photo key avoids downloads for the same photo and refreshes changed or removed photos',async()=>{
 const api=boot(crypto);let key='pic-1', fileId='first-id', failing=false, gets=0;
 const options={botToken:'synthetic',now:1,fetchImpl:async url=>{
   const method=url.split('/').pop();
   if(method==='getChat'){if(failing)throw new Error('offline');return Response.json({ok:true,result:{first_name:'Диана',...(key?{photo:{small_file_id:fileId,small_file_unique_id:key}}:{})}});}
   if(method==='getUserProfilePhotos')return Response.json({ok:true,result:{total_count:0,photos:[]}});
   if(method==='getFile'){gets++;return Response.json({ok:true,result:{file_path:'photo.jpg'}});}
   return new Response(new Uint8Array([0xff,0xd8,0xff,key==='pic-1'?1:2]),{headers:{'content-type':'image/jpeg'}});
 }};
 const load=()=>api.readTelegramProfile(1,'Диана',options);
 const initial=await load();assert.equal(gets,1);assert.ok(initial.photoKey);
 options.now+=31*24*60*60000;fileId='second-id';
 const unchanged=await load();assert.equal(gets,1);assert.equal(unchanged.photoKey,initial.photoKey);
 assert.equal(unchanged.photoDataUrl,initial.photoDataUrl);
 assert.deepEqual(api.telegramProfileDelta(unchanged,initial.photoKey),{name:'Диана',photoKey:initial.photoKey,photoUnchanged:true});
 options.now+=31*24*60*60000;key='pic-2';const change=await load();assert.equal(gets,2);assert.notEqual(change.photoKey,initial.photoKey);
 options.now+=31*24*60*60000;failing=true;assert.equal((await load()).photoKey,change.photoKey);
 options.now+=31*24*60*60000;failing=false;key='';const removed=await load();assert.equal(removed.photoKey,'none');assert.equal(removed.photoDataUrl,'');
});
test('the client keeps a matching cached photo and retains saved photo when Telegram has none',()=>{
 const app=fs.readFileSync('public/app.js','utf8');
 const start=app.indexOf('      function mergeTelegramProfile(');
 const end=app.indexOf('      function mergeAndApplyTelegramProfiles(',start);
 const merge=new Function(app.slice(start,end)+'\nreturn mergeTelegramProfile;')();
 const old={name:'Диана',photoKey:'old',photoDataUrl:'old-data'};
 assert.equal(merge({name:'Диана',photoKey:'old',photoUnchanged:true},old).photoDataUrl,'old-data');
 assert.equal(merge({name:'Диана'},old).photoDataUrl,'old-data');
 assert.deepEqual(merge({name:'Диана',photoKey:'new',photoDataUrl:'new-data'},old),{name:'Диана',photoKey:'new',photoDataUrl:'new-data'});
 assert.equal(merge({name:'Диана',photoKey:'none',photoDataUrl:''},old).photoDataUrl,'old-data');
});
test('a missing Telegram photo does not clear a cached avatar, and only Diana has the private restore photo',()=>{
 const app=fs.readFileSync('public/app.js','utf8');
 const start=app.indexOf('      function mergeTelegramProfile(');
 const end=app.indexOf('      function mergeAndApplyTelegramProfiles(',start);
 const merge=new Function(app.slice(start,end)+'\nreturn mergeTelegramProfile;')();
 const old={name:'Диана',photoKey:'last',photoDataUrl:'old-data'};
 assert.equal(merge({name:'Диана',photoKey:'none',photoDataUrl:''},old).photoDataUrl,'old-data');
 const s=src.indexOf('function telegramProfileWithFallback('),e=src.indexOf('function telegramProfileDelta(',s);
 const restore=new Function(src.slice(s,e)+'\nreturn telegramProfileWithFallback;')();
 const env={RUDI_DIANA_PROFILE_AVATAR_B64:'/9j/AAAAAABBBBBBCCCC'};
 const missing={name:'Диана',photoKey:'none',photoDataUrl:''};
 assert.equal(restore(missing,'Рустам',env),missing);
 assert.equal(restore(old,'Диана',env),old);
 const fallback=restore(missing,'Диана',env);
 assert.match(fallback.photoDataUrl,/^data:image\/jpeg;base64,/);
 assert.equal(merge(fallback,old).photoDataUrl,'old-data');
 assert.equal(merge(fallback,null).photoDataUrl,fallback.photoDataUrl);
});
