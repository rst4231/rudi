'use strict';

const {createHmac,timingSafeEqual}=require('node:crypto');

const KEY_FORMAT=/^[a-f0-9]{64}$/;
const MAX_IMAGE_BYTES=1536*1024;
const TICKET_LIFETIME=10*60*1000;
const LEGACY_PROMPT_PREFIX='Realistic editorial food photography, one plated cooked dish. Soft natural light. No people, hands, labels, letters or watermarks. Dish: ';
const PROMPT_PREFIX='Realistic food photo of this exact finished recipe, not a variation. Do not add a side dish, garnish, ingredients, or text. Dish: ';

function config(env=process.env){
 const secret=String(env.RUDI_RECIPE_PHOTO_SECRET||'').trim();
 if(secret.length<32)return null;
 try{
  const url=new URL(String(env.RUDI_RECIPE_PHOTO_URL||'').trim());
  if(url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash)return null;
  return {secret,url:new URL('/recipe-photo',url).href};
 }catch(_){return null;}
}
function safeDishTerm(input,maxLength=100){
 const value=String(input||'').normalize('NFKC').replace(/\s+/gu,' ').trim();
 // We do not forward recipe steps, summaries, author identity, or raw user input.
 // Do not turn contact strings into text by simply removing their punctuation.
 if(/[@:/\\]|(?:\d[^\d]*){7}|\b(?:https?|www|telegram)\b/iu.test(value))return '';
 return value.replace(/[^\p{L}\p{M}\p{N}\s,.;()'’\-]/gu,'').trim().slice(0,maxLength);
}
function recipePrompt(recipe={}){
 const title=safeDishTerm(recipe.title);
 if(!title)return '';
 const appearance=safeDishTerm(recipe.photoAppearance,260);
 const ingredients=[...new Set((Array.isArray(recipe.ingredients)?recipe.ingredients:[]).slice(0,12)
  .map(row=>safeDishTerm(row?.name,48)).filter(Boolean))].slice(0,6);
 return PROMPT_PREFIX+title+(appearance?' / Finished appearance: '+appearance:'')+
  (ingredients.length?' / Actual ingredients (not props): '+ingredients.join(', '):'');
}
function mac(secret,domain,value,encoding='hex'){
 return createHmac('sha256',secret).update(domain+'\0'+value).digest(encoding);
}
function createRecipePhoto(recipe,{env,actor,now=Date.now()}={}){
 const cfg=config(env);
 if(!cfg||!actor)return null;
 const prompt=recipePrompt(recipe);
 if(!prompt)return null;
 const key=mac(cfg.secret,'rudi-recipe-photo-v1',prompt.normalize('NFKC').toLowerCase());
 const data=Buffer.from(JSON.stringify({key,prompt,actor,exp:now+TICKET_LIFETIME}),'utf8').toString('base64url');
 return {key,ticket:data+'.'+mac(cfg.secret,'rudi-recipe-ticket-v1',data,'base64url')};
}
function verifyRecipePhoto(ticket,key,{env,actor,now=Date.now()}={}){
 const cfg=config(env);
 if(!cfg||!KEY_FORMAT.test(key)||typeof ticket!=='string'||ticket.length>3200)return null;
 const match=/^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})$/.exec(ticket);
 if(!match)return null;
 const [,data,sig]=match;
 const expected=mac(cfg.secret,'rudi-recipe-ticket-v1',data,'base64url');
 if(!timingSafeEqual(Buffer.from(sig),Buffer.from(expected)))return null;
 try{
  const fields=JSON.parse(Buffer.from(data,'base64url').toString('utf8'));
  if(fields.actor!==actor||fields.key!==key||!Number.isSafeInteger(fields.exp)||
   fields.exp<now||fields.exp>now+TICKET_LIFETIME||typeof fields.prompt!=='string'||
   ![PROMPT_PREFIX,LEGACY_PROMPT_PREFIX].some(prefix=>fields.prompt.startsWith(prefix))||fields.prompt.length>960)return null;
  return fields.prompt;
 }catch(_){return null;}
}
const WORKER_REASONS=new Set(['daily-cap','cooldown','worker-unavailable','cache-miss','image-too-large','invalid-image','provider-error','unauthorized']);
async function readBoundedImage(response){
 const reader=response.body?.getReader();
 if(!reader)return null;
 const chunks=[];
 let total=0;
 try{
  for(;;){
   const {done,value}=await reader.read();
   if(done)break;
   total+=value.byteLength;
   if(total>MAX_IMAGE_BYTES){await reader.cancel();return null;}
   chunks.push(value);
  }
 }finally{reader.releaseLock();}
 if(total<6)return null;
 const bytes=Buffer.concat(chunks,total);
 return bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff&&
  bytes[bytes.length-2]===0xff&&bytes[bytes.length-1]===0xd9?bytes:null;
}
function recipePhotoTestUntil({env=process.env,actor,now=Date.now()}){
 if(actor!=='Рустам')return undefined;
 const setting=String(env.RUDI_RECIPE_PHOTO_TEST_UNTIL||'').trim();
 const deadline=/^\d{13}$/.test(setting)?Number(setting):
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(setting)?Date.parse(setting):NaN;
 return Number.isSafeInteger(deadline)&&deadline>now&&deadline<=now+3600000?deadline:undefined;
}
async function requestRecipePhoto(key,ticket,options={}){
 const cfg=config(options.env);
 if(!cfg||!KEY_FORMAT.test(key))return null;
 const prompt=verifyRecipePhoto(ticket,key,options);
 const started=Date.now();
 const report=(reason,status)=>{
  if(prompt)console.warn('RUDI_RECIPE_PHOTO_PROXY',JSON.stringify({reason,status,ms:Date.now()-started}));
  return null;
 };
 try{
  const response=await (options.fetch||global.fetch)(cfg.url,{
   method:'POST',redirect:'error',
   headers:{Authorization:'Bearer '+cfg.secret,'Content-Type':'application/json'},
   body:JSON.stringify(prompt?{key,prompt,testUntil:recipePhotoTestUntil(options)}:{key}),
   signal:AbortSignal.timeout(35000)
  });
  const reason=response.headers.get('X-RUDI-Photo-Status');
  if(!response.ok){
   await response.body?.cancel();
   return report(WORKER_REASONS.has(reason)?reason:'worker-status',response.status);
  }
  if(String(response.headers.get('Content-Type')||'').trim().toLowerCase()!=='image/jpeg'||
   Number(response.headers.get('Content-Length')||0)>MAX_IMAGE_BYTES){
   await response.body?.cancel();
   return report('invalid-image-headers',response.status);
  }
  return await readBoundedImage(response)||report('invalid-image-body',response.status);
 }catch(error){
  return report(['TimeoutError','AbortError'].includes(error?.name)?'upstream-timeout':'upstream-fetch-error',null);
 }
}
module.exports={createRecipePhoto,verifyRecipePhoto,requestRecipePhoto};
