'use strict';

const {createHmac,timingSafeEqual}=require('node:crypto');

const KEY_FORMAT=/^[a-f0-9]{64}$/;
const MAX_IMAGE_BYTES=512*1024;
const TICKET_LIFETIME=10*60*1000;
const PROMPT_PREFIX='Realistic editorial food photography, one plated cooked dish. Soft natural light. No people, hands, labels, letters or watermarks. Dish: ';

function config(env=process.env){
 const secret=String(env.RUDI_RECIPE_PHOTO_SECRET||'').trim();
 if(secret.length<32)return null;
 try{
  const url=new URL(String(env.RUDI_RECIPE_PHOTO_URL||'').trim());
  if(url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash)return null;
  return {secret,url:new URL('/recipe-photo',url).href};
 }catch(_){return null;}
}
function safeDishTerm(input){
 const value=String(input||'').normalize('NFKC').replace(/\s+/gu,' ').trim();
 // We do not forward recipe steps, summaries, author identity, or raw user input.
 // Do not turn contact strings into text by simply removing their punctuation.
 if(/[@:/\\]|(?:\d[^\d]*){7}|\b(?:https?|www|telegram)\b/iu.test(value))return '';
 return value.replace(/[^\p{L}\p{M}\p{N}\s,()'’\-]/gu,'').trim().slice(0,100);
}
function recipePrompt(recipe={}){
 const title=safeDishTerm(recipe.title);
 if(!title)return '';
 const ingredients=[...new Set((Array.isArray(recipe.ingredients)?recipe.ingredients:[]).slice(0,12)
  .map(row=>safeDishTerm(row?.name)).filter(Boolean))].slice(0,7);
 return PROMPT_PREFIX+title+(ingredients.length?' / Main ingredients: '+ingredients.join(', '):'');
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
   !fields.prompt.startsWith(PROMPT_PREFIX)||fields.prompt.length>960)return null;
  return fields.prompt;
 }catch(_){return null;}
}
async function requestRecipePhoto(key,ticket,options={}){
 const cfg=config(options.env);
 if(!cfg||!KEY_FORMAT.test(key))return null;
 const prompt=verifyRecipePhoto(ticket,key,options);
 try{
  const response=await (options.fetch||global.fetch)(cfg.url,{
   method:'POST',redirect:'error',
   headers:{Authorization:'Bearer '+cfg.secret,'Content-Type':'application/json'},
   body:JSON.stringify(prompt?{key,prompt}:{key}),
   signal:AbortSignal.timeout(18000)
  });
  if(!response.ok||response.headers.get('Content-Type')!=='image/jpeg'||
   Number(response.headers.get('Content-Length')||0)>MAX_IMAGE_BYTES)return null;
  const bytes=Buffer.from(await response.arrayBuffer());
  return bytes.length>=6&&bytes.length<=MAX_IMAGE_BYTES&&bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff&&
   bytes[bytes.length-2]===0xff&&bytes[bytes.length-1]===0xd9?bytes:null;
 }catch(_){return null;}
}
module.exports={createRecipePhoto,verifyRecipePhoto,requestRecipePhoto};
