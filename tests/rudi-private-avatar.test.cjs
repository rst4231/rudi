const assert=require('node:assert/strict');
const fs=require('node:fs');
const {test}=require('node:test');
const src=fs.readFileSync('api/partner-message.js','utf8');
const start=src.indexOf('function rudiProfileWithAvatar(');
const end=src.indexOf('async function readTelegramProfile(',start);
const change=new Function(src.slice(start,end)+'\nreturn rudiProfileWithAvatar;')();
test('a configured photo only overrides Diana, and absent or invalid photos fall back',()=>{
 const original={name:'Name',photoDataUrl:'old'};
 const RUDI_DIANA_PROFILE_AVATAR_B64='/9j/AAAAAABBBBBBCCCC';
 const env={RUDI_DIANA_PROFILE_AVATAR_B64};
 assert.deepEqual(change(original,'Диана',env),{name:'Name',photoDataUrl:'data:image/jpeg;base64,'+RUDI_DIANA_PROFILE_AVATAR_B64,rudiAvatar:true});
 assert.equal(change(original,'Рустам',env),original);
 assert.equal(change(original,'Диана',{}),original);
 assert.equal(change(original,'Диана',{RUDI_DIANA_PROFILE_AVATAR_B64:'https://example.com/avatar.jpg'}),original);
 assert.equal(change(null,'Диана',env),null);
});
test('photo appears only in the authenticated bootstrap response',()=>{
 const start=src.indexOf("if (action === 'app-bootstrap')");
 const end=src.indexOf("if (action === 'state-backup-recovery')",start);
 const block=src.slice(start,end);
 assert.equal((src.match(/rudiProfileWithAvatar\(/g)||[]).length,3);
 assert.ok(block.indexOf('authorizeRequest(')>0);
 assert.ok(block.indexOf('authorizeRequest(')<block.indexOf('rudiProfileWithAvatar('));
 assert.match(block,/rudiProfileWithAvatar\(partnerProfile, partnerActor,/);
});
test('Diana sees the RUDI photo even if Telegram already loaded her old avatar',()=>{
 const app=fs.readFileSync('public/app.js','utf8');
 const start=app.indexOf('      function applyTelegramProfiles(');
 const end=app.indexOf('      function getMoscowParts(',start);
 const photo='data:image/jpeg;base64,/9j/AAAAAABBBBBBCCCC', old='https://example.test/telegram.jpg';
 const selfPhoto={name:'Диана',photoDataUrl:photo,rudiAvatar:true}, rustam={name:'Рустам',photoDataUrl:old};
 for(const actor of ['Диана','Рустам']){
  const image={src:old,addEventListener(){}}, partnerImage={src:old,addEventListener(){}}, selected={};
  const avatar={classList:{contains:()=>true,add(){},remove(){}}};
  const document={getElementById:name=>name==='partnerProfileImage'?partnerImage:name==='partnerProfileAvatar'?avatar:null};
  const testApp=new Function('document','avatar','avatarImage','user','currentActor','displayName','firstName','setWishlistProfile','applyAvatarProfile','let partnerProfileName="";\n'+app.slice(start,end)+'\nreturn applyTelegramProfiles;');
  const apply=testApp(document,avatar,image,{photo_url:old},actor,{textContent:actor},actor,(n,p)=>{selected[n]=p},()=>{});
  if(actor==='Диана'){apply(selfPhoto,rustam);assert.equal(image.src,photo);assert.equal(partnerImage.src,old);}
  else{apply(rustam,selfPhoto);assert.equal(image.src,old);assert.equal(partnerImage.src,photo);}
  assert.equal(selected['Диана'].photoDataUrl,photo);
  assert.equal(selected['Рустам'].photoDataUrl,old);
 }
});
