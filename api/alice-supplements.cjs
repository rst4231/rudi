'use strict';
const {timingSafeEqual}=require('node:crypto');
const Store=require('./supplements-store.cjs');
const Course=require('../public/supplement-course.js');

function norm(value){
  return String(value||'').toLowerCase().replace(/ё/g,'е').replace(/[^a-zа-я0-9]+/gu,' ').trim().replace(/\s+/g,' ');
}
function actorOf(text){
  const words=norm(text).split(' ');
  const rustam=words.some(w=>/^рустам(?:а|у|ом|е)?$/.test(w));
  const diana=words.some(w=>/^диан(?:а|е|у|ы|ой|ою)?$/.test(w));
  return rustam===diana?'':rustam?'Рустам':'Диана';
}
function stripActor(text){
  return norm(text).split(' ').filter(w=>!/^рустам(?:а|у|ом|е)?$|^диан(?:а|е|у|ы|ой|ою)?$/.test(w)).join(' ');
}
const ORD=['перв','втор','трет','четверт','пят','шест','седьм','восьм','девят','десят','одиннадцат','двенадцат'];
function slotOf(text,alone=false){
  const s=norm(text);
  const m=s.match(/(?:^| )(\d{1,2}|[а-я]+) (?:прием|приема|дозу|доза)(?: |$)/u)|| (alone?s.match(/^(\d{1,2}|[а-я]+)$/u):null);
  if(!m)return undefined;
  const n=/^\d+$/.test(m[1])?Number(m[1]):ORD.findIndex(w=>m[1].startsWith(w))+1;
  return n>=1&&n<=12?n-1:undefined;
}
function targetOf(text){
  return stripActor(text).replace(/^(?:пожалуйста |алиса |руди )+/u,'')
    .replace(/^(?:отметь(?:те)?|отметить|запиши(?:те)?|зафиксируй(?:те)?)\s*/u,'')
    .replace(/^(?:что )?(?:я )?(?:выпил[аи]?|принял[аи]?|выпит[ао]?|принят[ао]?)\s*/u,'')
    .replace(/^(?:прием|бад|бада|бадик)\s+/u,'')
    .replace(/(?:^| )\S+ (?:прием|приема|дозу|доза)(?= |$)/gu,' ')
    .replace(/(?:^| )(?:пожалуйста|сегодня|мне|для|что|я|у)(?= |$)/gu,' ').trim().replace(/\s+/g,' ');
}
function commandOf(text){
  const s=norm(text).replace(/^(?:пожалуйста |алиса |руди )+/u,'');
  return /^(?:отметь(?:те)?|отметить|зафиксируй(?:те)?)(?: |$)|^(?:я )?(?:выпил[аи]?|принял[аи]?)(?: |$)|^запиши(?:те)? (?:прием|бад|(?:что )?(?:я )?(?:выпил[аи]?|принял[аи]?))(?: |$)/u.test(s);
}
function nameKey(s){
  return norm(s).split(' ').map(w=>w.replace(/^магни(?:й|я|ю|ем)$/u,'магний').replace(/^витамин(?:а|у|ом)?$/u,'витамин').replace(/^омег[ау]$/u,'омега').replace(/^д(?=\d*$)/u,'d').replace(/^б(?=\d+$)/u,'b')).join(' ');
}
function matchItems(items,query){
  const q=nameKey(query);if(!q)return [];
  const exact=items.filter(i=>nameKey(i.name)===q);
  if(exact.length)return exact;
  const tokens=q.split(' ').filter(t=>t!=='витамин'||q==='витамин');
  return items.filter(i=>{
    const words=nameKey(i.name).split(' ');
    return tokens.every(t=>words.some(w=>w===t||(/^[db]$/u.test(t)&&new RegExp('^'+t+'[0-9]+$').test(w))));
  });
}
function secure(req,env){
  const key=String(env.RUDI_ALICE_SUPPLEMENT_KEY||'');
  const given=typeof req.query?.alice_key==='string'?req.query.alice_key:'';
  if(key.length<32||Buffer.byteLength(key)!==Buffer.byteLength(given)||!timingSafeEqual(Buffer.from(key),Buffer.from(given)))return false;
  const allowed=String(env.RUDI_ALICE_ALLOWED_APPLICATIONS||'').split(',').map(s=>s.trim()).filter(Boolean);
  const app=req.body?.session?.application?.application_id;
  return allowed.length?typeof app==='string'&&allowed.includes(app):env.RUDI_ALICE_PRIVATE_SKILL==='true';
}
function reply(req,text,pending){
  return {version:req.body?.version||'1.0',response:{text,tts:text,end_session:false},session_state:pending?{rudiSupplement:pending}:{}};
}
function pendingOf(req){
  if(req.body?.session?.new===true)return null;
  const p=req.body?.state?.session?.rudiSupplement;
  if(!p||typeof p!=='object'||!['actor','name','slot'].includes(p.phase)||typeof p.target!=='string'||p.target.length>160)return null;
  if(p.actor&&!['Рустам','Диана'].includes(p.actor))return null;
  if(p.slot!==undefined&&(!Number.isInteger(p.slot)||p.slot<0||p.slot>11))return null;
  return p;
}
async function handleAliceSupplement(req,{env=process.env,store=Store,course=Course,now=Date.now()}={}){
  if(req.body?.request?.type!=='SimpleUtterance')return null;
  const text=norm(req.body.request.command||req.body.request.original_utterance).slice(0,240);
  if(!text)return null;
  const pending=pendingOf(req),fresh=commandOf(text);
  if(!fresh&&!pending)return null;
  if(!secure(req,env))return reply(req,'Отметка БАДов пока недоступна на этом устройстве.');
  if(/^(?:отмена|отмени|не надо|забудь|стоп)$/u.test(text))return reply(req,'Отменила.');
  // A new explicit shopping request cancels a pending supplement conversation.
  if(pending&&!fresh&&/^(?:добавь|добавить|запиши|записать|внеси|внести|купи|купить|удали|убери|очисти|что купить|что в списке|покажи список)(?: |$)/u.test(text))return null;
  let actor=fresh?actorOf(text):pending.actor||actorOf(text);
  let target=fresh?targetOf(text):pending.target;
  let slot=fresh?slotOf(text):pending.slot;
  if(!fresh&&pending.phase==='actor'){
    actor=actorOf(text);
    if(!actor)return reply(req,'Кому отметить БАД, Рустаму или Диане?',pending);
  }else if(!fresh&&pending.phase==='name'){
    target=targetOf(text);
    actor=actorOf(text)||pending.actor;
    slot=slotOf(text);
  }else if(!fresh&&pending.phase==='slot'){
    slot=slotOf(text,true);
    if(slot===undefined)return reply(req,'Назови номер приема.',pending);
  }
  if(!actor)return reply(req,'Кому отметить БАД, Рустаму или Диане?',{phase:'actor',actor:'',target, ...(slot===undefined?{}:{slot})});
  if(!target||/^(?:все|бады|бад|все бады|все витамины)$/u.test(target))return reply(req,'Какой именно БАД отметить?',{phase:'name',actor,target:''});
  try{
    const date=store.moscowDateKey(now);
    const state=await store.readSupplements(actor,{now});
    const active=state.items.filter(i=>i.status==='active'&&course.canMark(i,date));
    const matches=matchItems(active,target);
    if(!matches.length)return reply(req,'Такого БАДа у вас нет в активных.');
    if(matches.length>1)return reply(req,'Нашла несколько подходящих БАДов. Назови точное название: '+matches.slice(0,5).map(i=>i.name).join(', ')+'.',{phase:'name',actor,target:''});
    const item=matches[0],count=Math.max(1,Math.min(12,Math.round(Number(item.schedule?.timesPerDay)||1)));
    if(count>1&&slot===undefined)return reply(req,'У этого БАДа '+count+' приема в день. Какой прием отметить? Назови номер.',{phase:'slot',actor,target:item.name});
    if(slot!==undefined&&slot>=count)return reply(req,'Такого номера приема нет. Назови номер от 1 до '+count+'.',{phase:'slot',actor,target:item.name});
    const result=await store.markSupplementTaken(actor,item.id,{now,slot:slot??0,requireActive:true});
    const who=actor==='Рустам'?'Рустама':'Дианы';
    return reply(req,result.duplicate?item.name+' уже отмечен у '+who+' за сегодня.':item.name+' отмечен у '+who+'.');
  }catch(e){
    if(['supplement-not-found','supplement-course-inactive'].includes(String(e?.message)))return reply(req,'Такого БАДа у вас нет в активных.');
    console.error('RUDI_ALICE_SUPPLEMENT_ERROR',String(e?.message||'unknown').slice(0,120));
    return reply(req,'Не удалось сохранить отметку. Попробуй еще раз.');
  }
}
module.exports={handleAliceSupplement,commandOf,actorOf,targetOf,matchItems,slotOf};
