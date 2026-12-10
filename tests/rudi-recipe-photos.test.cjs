'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {DatabaseSync}=require('node:sqlite');
const {createRecipePhoto,verifyRecipePhoto,requestRecipePhoto}=require('../api/recipe-photo.cjs');
const env={RUDI_RECIPE_PHOTO_URL:'https://example.workers.dev',RUDI_RECIPE_PHOTO_SECRET:'a'.repeat(48)};
const now=1780000000000;
const recipe={title:'Курица с рисом',summary:'Данные человека rustam@example.com',ingredients:[{name:'Курица',amount:'200 г'},{name:'Рис'},{name:'@rustam'},{name:'+7 999 111-22-33'}],steps:['Рустам готовит в 10']};
const photoContext={env,now,actor:'Рустам'};
test('recipe ticket carries only dish fields, cannot be edited or granted to another actor, and expires',()=>{
  const result=createRecipePhoto(recipe,photoContext);
  const proof=verifyRecipePhoto(result.ticket,result.key,photoContext);
  assert.match(proof,/Курица с рисом/);
  assert.match(proof,/Рис/);
  assert.doesNotMatch(proof,/рустам|200 г|999/i);
  assert.equal(verifyRecipePhoto(result.ticket,result.key,{...photoContext,actor:'Диана'}),null);
  assert.equal(verifyRecipePhoto(result.ticket+'x',result.key,photoContext),null);
  assert.equal(verifyRecipePhoto(result.ticket,result.key,{...photoContext,now:now+601000}),null);
  assert.equal(createRecipePhoto(recipe,{}),null);
  assert.equal(createRecipePhoto({...recipe,title:'rustam@example.com'},photoContext),null);
});
const jpg=new Uint8Array([0xff,0xd8,0xff,0xdb,0,4,0xff,0xd9]);
test('proxy sends only approved recipe prompt and omits the prompt for cached-only lookups',async()=>{
  const {key,ticket}=createRecipePhoto(recipe,photoContext);
  const call=[];
  const opts={...photoContext,fetch:async(url,init)=>{call.push([url,init]);return new Response(jpg,{headers:{'Content-Type':'image/jpeg'}})}};
  assert.deepEqual(await requestRecipePhoto(key,ticket,opts),Buffer.from(jpg));
  assert.deepEqual(await requestRecipePhoto(key,'',opts),Buffer.from(jpg));
  assert.equal(call[0][0],'https://example.workers.dev/recipe-photo');
  assert.match(call[0][1].headers.Authorization,/^Bearer /);
  assert.match(JSON.parse(call[0][1].body).prompt,/Курица/);
  assert.equal(JSON.parse(call[1][1].body).prompt,undefined);
  assert.equal(await requestRecipePhoto(key,ticket,{...opts,fetch:async()=>new Response(null,{status:429})}),null);
  assert.equal(await requestRecipePhoto(key,ticket,{...opts,fetch:async()=>new Response('<svg/>')}),null);
});
function fixture(onRun) {
  const db=new DatabaseSync(':memory:');
  const sql={exec(query,...args){
    const command=db.prepare(query);
    if(/^\s*(SELECT|PRAGMA)/i.test(query))return {toArray:()=>command.all(...args).map(row=>{
      if(row.photo instanceof Uint8Array){const blob=row.photo;row.photo=blob.buffer.slice(blob.byteOffset,blob.byteOffset+blob.byteLength);}
      return row;
    })};
    command.run(...args);return {};
  }};
  const calls=[];
  const scope={storage:{sql,transactionSync:fn=>{db.exec('BEGIN');try{const result=fn();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}}};
  return {scope,calls,AI:{async run(...args){calls.push(args);if(onRun)return onRun();return {image:Buffer.from(jpg).toString('base64')};}}};
}
async function withWorker(body) {
  const {default:worker,RecipePhotos}=await import('../cloudflare/rudi-recipe-photos/worker.mjs');
  const mock=fixture(body);
  const env={AI:mock.AI,RECIPE_PHOTO_SECRET:'q'.repeat(48),RECIPE_PHOTO_DAILY_CAP:'2'};
  const object=new RecipePhotos(mock.scope,env);
  env.RECIPE_PHOTOS={idFromName:()=>1,get:()=>({fetch:(request)=>object.fetch(request)})};
  const key=n=>String(n).padStart(64,'0');
  const request=(n,prompt,secret=env.RECIPE_PHOTO_SECRET,testUntil)=>worker.fetch(new Request('https://worker.test/recipe-photo',{
    method:'POST',headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},body:JSON.stringify({key:key(n),prompt,testUntil})
  }),env);
  return {mock,request};
}
test('Worker denies unauthorized requests, deduplicates concurrent generation, and persists success within daily cap',async()=>{
  const {mock,request}=await withWorker(async()=>{await new Promise(r=>setTimeout(r,20)); return {image:Buffer.from(jpg).toString('base64')};});
  assert.equal((await request(1,'dish','wrong')).status,401);
  assert.equal((await request(1)).status,404);
  const responses=await Promise.all([request(1,'dish'),request(1,'dish'),request(1,'dish')]);
  assert.deepEqual(responses.map(r=>r.status),[200,200,200]);
  assert.deepEqual(new Uint8Array(await responses[0].arrayBuffer()),jpg);
  assert.equal((await request(1)).status,200);
  assert.equal(mock.calls.length,1);
  assert.deepEqual(mock.calls[0],['@cf/black-forest-labs/flux-1-schnell',{prompt:'dish',steps:4}]);
  assert.equal((await request(2,'other dish')).status,200);
  assert.equal((await request(3,'one too many')).status,429);
  assert.equal(mock.calls.length,2);
});
test('failed generation is cooled down and never prevents reading existing images',async()=>{
  const {mock,request}=await withWorker(async()=>{throw new Error('quota');});
  assert.equal((await request(1,'dish')).status,503);
  assert.equal((await request(1,'dish')).status,503);
  assert.equal(mock.calls.length,1);
});
test('details and saved recipe previews use the protected photo path without persistence of tickets',()=>{
  const app=fs.readFileSync('public/app.js','utf8');
  const saved=fs.readFileSync('public/pwa-extras.js','utf8');
  const route=fs.readFileSync('api/partner-message.js','utf8');
  const store=fs.readFileSync('api/saved-items-store.cjs','utf8');
  assert.match(app,/function mountRecipePhoto/);
  assert.match(app,/mountRecipePhoto\(details,recipe\)/);
  assert.match(saved,/RUDI_RECIPE_PHOTO\?\.mount\?\./);
  assert.match(route,/action === 'recipe-photo'[\s\S]*?authorizeRequest[\s\S]*?requestRecipePhoto/);
  assert.match(store,/imageKey/);
  assert.doesNotMatch(store,/imageTicket/);
});
test('a generated JPEG larger than the previous 512 KiB ceiling survives Worker and proxy',async()=>{
  const large=new Uint8Array(640*1024);
  large.set([0xff,0xd8,0xff,0xdb]);
  large.set([0xff,0xd9],large.length-2);
  const {request}=await withWorker(()=>({image:Buffer.from(large).toString('base64')}));
  const image=await request(4,'dish with detailed background');
  assert.equal(image.status,200);
  assert.equal(Number(image.headers.get('Content-Length')),large.length);
  const {key,ticket}=createRecipePhoto(recipe,photoContext);
  const bytes=await requestRecipePhoto(key,ticket,{...photoContext,fetch:async()=>image});
  assert.equal(bytes.length,large.length);
  assert.deepEqual(bytes,Buffer.from(large));
});
test('Worker distinguishes a rejected payload from a provider error without exposing recipe text',async()=>{
  const invalid=await withWorker(()=>({image:'abcd'}));
  const invalidReply=await invalid.request(1,'private dish text');
  assert.equal(invalidReply.status,503);
  assert.equal(invalidReply.headers.get('X-RUDI-Photo-Status'),'invalid-image');
  assert.equal(await invalidReply.text(),'');
  const failing=await withWorker(()=>{throw Error('provider contains private dish text');});
  const failure=await failing.request(1,'private dish text');
  assert.equal(failure.status,503);
  assert.equal(failure.headers.get('X-RUDI-Photo-Status'),'provider-error');
  assert.equal(await failure.text(),'');
});
test('test cap override is passed only for a valid Rustam ticket and a bounded unexpired server setting',async()=>{
 const deadline=now+1800000;
 const opt={...photoContext,env:{...env,RUDI_RECIPE_PHOTO_TEST_UNTIL:new Date(deadline).toISOString()}};
 const rustam=createRecipePhoto(recipe,opt);
 const dianaOpts={...opt,actor:'Диана'};
 const diana=createRecipePhoto(recipe,dianaOpts);
 const requestBody=async(ref,opts,ticket=ref.ticket)=>{
  let seen;
  await requestRecipePhoto(ref.key,ticket,{...opts,fetch:async(url,init)=>{seen=JSON.parse(init.body);return new Response(null,{status:404});}});
  return seen;
 };
 assert.equal((await requestBody(rustam,opt)).testUntil,deadline);
 assert.equal((await requestBody(diana,dianaOpts)).testUntil,undefined);
 assert.equal((await requestBody(rustam,opt,'invalid-ticket')).testUntil,undefined);
 assert.equal((await requestBody(rustam,{...opt,env:{...env,RUDI_RECIPE_PHOTO_TEST_UNTIL:String(now-1)}})).testUntil,undefined);
 assert.equal((await requestBody(rustam,{...opt,env:{...env,RUDI_RECIPE_PHOTO_TEST_UNTIL:String(now+3600001)}})).testUntil,undefined);
});
test('Worker override counts separately, refuses excessive lifetime, and leaves original app cap intact',async()=>{
 const {request}=await withWorker();
 const deadline=Date.now()+60000;
 assert.equal((await request(1,'first')).status,200);
 assert.equal((await request(2,'second',undefined,deadline)).status,200);
 assert.equal((await request(3,'last standard')).status,200);
 assert.equal((await request(4,'over standard')).status,429);
 assert.equal((await request(5,'too far expiry',undefined,Date.now()+3601000)).status,429);
 assert.equal((await request(6,'expired expiry',undefined,Date.now()-1)).status,429);
 assert.equal((await request(7,'valid override',undefined,deadline)).status,200);
});
test('test override tops out after 42 separate attempts per UTC day',async()=>{
 const {request}=await withWorker();
 const deadline=Date.now()+60000;
 for(let i=1;i<=42;i++)assert.equal((await request(i,'dish '+i,undefined,deadline)).status,200);
 const over=await request(43,'over test cap',undefined,deadline);
 assert.equal(over.status,429);
 assert.equal(over.headers.get('X-RUDI-Photo-Status'),'daily-cap');
 assert.equal((await request(44,'ordinary still works')).status,200);
});
test('the exact recipe appearance guides image generation and changes the cache key',()=>{
  const fried={...recipe,photoAppearance:'Golden pan-seared chicken strips on fluffy white rice, with no garnish.'};
  const soup={...recipe,photoAppearance:'Clear chicken soup with soft rice grains served in a deep ceramic bowl.'};
  const a=createRecipePhoto(fried,photoContext),b=createRecipePhoto(soup,photoContext);
  assert.notEqual(a.key,b.key);
  assert.match(verifyRecipePhoto(a.ticket,a.key,photoContext),/Golden pan-seared chicken strips/);
  assert.match(verifyRecipePhoto(b.ticket,b.key,photoContext),/Clear chicken soup/);
  assert.doesNotMatch(verifyRecipePhoto(b.ticket,b.key,photoContext),/one plated cooked dish|rustam@example\.com/);
});
test('photo brief is produced by the detail call and stays out of the public recipe data',()=>{
  const generator=fs.readFileSync('api/recipe-ai.cjs','utf8');
  const route=fs.readFileSync('api/partner-message.js','utf8');
  assert.match(generator,/photoAppearance: \{ type: 'string' \}/);
  assert.match(generator,/photoAppearance,[\s\S]*?tips,/);
  assert.match(route,/delete result\.recipe\.photoAppearance/);
});
test('the existing recipe request supplies a visual description without a second text-model call',async()=>{
  const {generateRecipeDetail}=require('../api/recipe-ai.cjs');
  const appearance='A golden loaf cake sliced across the middle, with a bright lemon crumb.';
  let calls=0;
  const output=await generateRecipeDetail({
    title:'Лимонный кекс',ingredients:'мука, яйцо, лимон',equipment:'oven',
    meal:'snack',dishType:'pastry',cuisine:'russian',timeMinutes:30,
  },{
    apiKey:'fake-test-key',
    fetch:async(_url,options)=>{
      calls++;
      const body=JSON.parse(options.body);
      assert.match(body.messages[0].content,/вид блюда, способ приготовления/);
      const schema=body.response_format.json_schema.schema.properties.recipe;
      assert.ok(schema.required.includes('photoAppearance'));
      return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({recipe:{
        title:'Лимонный кекс',summary:'Кекс с лимоном',timeMinutes:30,difficulty:'Легко',
        ingredients:[{name:'Лимон',amount:'1 шт.'}],missing:[],
        steps:['Смешай тесто с лимоном','Выпекай при 180 градусах','Нарежь готовый кекс'],
        tips:[],photoAppearance:appearance,
      }})}}]}),{status:200,headers:{'Content-Type':'application/json'}});
    },
  });
  assert.equal(calls,1);
  assert.equal(output.recipe.photoAppearance,appearance);
  const {key,ticket}=createRecipePhoto(output.recipe,photoContext);
  assert.match(verifyRecipePhoto(ticket,key,photoContext),/golden loaf cake/);
});
