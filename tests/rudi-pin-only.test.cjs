const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const app=fs.readFileSync('public/app.js','utf8');
test('the login, relock and offline screens no longer invoke WebAuthn',()=>{
 assert.ok(!app.includes('navigator.credentials.get'));
 assert.ok(!app.includes('navigator.credentials.create'));
 assert.ok(app.includes("browserAuthRequest('login',{actor,pin})"));
 assert.ok(app.includes('await verifier.verify(actor,pin)'));
});
test('existing interval preference is preserved, biometric grants are not reused',()=>{
 assert.ok(app.includes("'rudi:iphone:faceid-interval:v2:'"));
 assert.ok(app.includes("'rudi:iphone:pin-grant:v1:'"));
});
function pinVerifier({online=true,server,local,has=true}){
 const start=app.indexOf('async function verifyRudiPin(');
 const end=app.indexOf('      function showRudiPinLogin(',start);
 assert.ok(start>=0&&end>start,'one verifier for both connection states');
 const calls=[];
 const ctx={navigator:{onLine:online},window:{rudiOfflinePin:{has:()=>has,verify:async(...args)=>{calls.push(['local',...args]);return local?.(...args);}}},browserAuthRequest:async(...args)=>{calls.push(['server',...args]);return server?.(...args);}};
 return {calls,verify:new Function('ctx','with(ctx){'+app.slice(start,end)+';return verifyRudiPin;}')(ctx)};
}
test('available server verifies once, and offline uses the already-entered PIN',async()=>{
 const up=pinVerifier({server:()=>({actor:'Рустам'})});
 assert.equal(await up.verify('Рустам','123456'),'online');
 assert.deepEqual(up.calls,[['server','login',{actor:'Рустам',pin:'123456'}]]);
 const down=pinVerifier({online:false});
 assert.equal(await down.verify('Рустам','123456'),'offline');
 assert.deepEqual(down.calls,[['local','Рустам','123456']]);
});
test('network failures use the same PIN locally; server rejections never do',async()=>{
 const broken=pinVerifier({server:()=>{throw new TypeError('Failed to fetch')}});
 assert.equal(await broken.verify('Рустам','123456'),'offline');
 assert.deepEqual(broken.calls.map(([kind])=>kind),['server','local']);
 for(const code of ['rudi-pin-invalid','rudi-pin-rate-limited','rudi-pin-not-configured']){
  const denied=pinVerifier({server:()=>{throw Object.assign(new Error(code),{status:401})}});
  await assert.rejects(denied.verify('Рустам','123456'),{message:code});
  assert.equal(denied.calls.length,1);
 }
 const noLocal=pinVerifier({online:false,has:false});
 await assert.rejects(noLocal.verify('Рустам','123456'),{message:'offline-pin-not-configured'});
 assert.equal(noLocal.calls.length,0);
});
test('initial and recurring login use the same visible keypad and form',()=>{
 assert.ok(app.includes('await showRudiPinLogin(iphonePinActor())'));
 assert.ok(app.includes('currentActor=await showRudiPinLogin()'));
 const section=app.slice(app.indexOf('function showRudiPinLogin('),app.indexOf('async function ensureTelegramPin('));
 assert.ok(section.includes('pinKeypad(input)'));
 assert.ok(section.includes('await verifyRudiPin(actor,pin)'));
});
test('cached WebAuthn clients cannot request challenges or establish a session',async()=>{
 const source=fs.readFileSync('api/partner-message.js','utf8');
 const start=source.indexOf("  if (action === 'passkey') {");
 const end=source.indexOf("  if (action === 'browser-auth')",start);
 const route=new Function('action','req','res',source.slice(start,end));
 for(const operation of ['auth-options','auth-verify','register-options','register-verify']){
  let status=0;
  const response=await route('passkey',{method:'POST',body:{operation}}, { status(code){status=code;return this;},json(data){return data;} });
  assert.equal(status,410);
  assert.deepEqual(response,{ok:false,error:'rudi-passkeys-disabled'});
 }
});
