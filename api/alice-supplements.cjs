'use strict';
const Store=require('./supplements-store.cjs');
const {createHash}=require('node:crypto');
const {createStrictRuntimeCache}=require('./strict-runtime-cache.cjs');
const Course=require('../public/supplement-course.js');
const {runAliceFasting}=require('./alice-fasting.cjs');
const {workIntent,workFollowup,runAliceWork}=require('./alice-work.cjs');
const {taskIntent,findTasks,finishTask}=require('./alice-shared-tasks.cjs');
const Extra=require('./alice-extra-actions.cjs');
const VoiceAI=require('./alice-ai-intent.cjs');
const WALK_TOILET_PROMPT='Она писала или какала?';
function walkIntent(text){
  const s=String(text||'').replace(/^(?:(?:алиса|руди|пожалуйста) )+/u,'').trim();
  if(/^(?:кто|когда|где|сколько|зачем|почему|была|был|будет|нужно|надо|пора|не|купи|купить|удали|убери)(?: |$)/u.test(s))return false;
  if(/^(?:я )?(?:уже )?погулял[аи]?$/u.test(s))return true;
  if(/^(?:отметь|отметить) прогулку$/u.test(s))return true;
  if(/(?:^| )(?:не|завтра|послезавтра|буду|надо|нужно|хочу)(?: |$)/u.test(s))return false;
  return /(?:^| )(?:лулу|lulu)(?: |$)/u.test(s)&&/(?:^| )(?:прогулк[ауи]|погулял[аи]?|гулял[аи]?|выгулял[аи]?|выгул|выгуляли)(?: |$)/u.test(s)&&(/^(?:отметь|отметить|запиши|записать|добавь|добавить|зафиксируй)(?: |$)/u.test(s)||/(?:^| )(?:погулял[аи]?|гулял[аи]?|выгулял[аи]?)(?: |$)/u.test(s));
}
function toiletAnswer(text){
  const s=String(text||'').trim();
  if(/^(?:и то и другое|то и другое|оба|обе|оба варианта|все|все сделала|по маленькому и по большому)$/u.test(s))return {peed:true,pooped:true};
  if(/^(?:нет|ничего|ничего не делала|не писала и не какала|ни то ни другое)$/u.test(s))return {peed:false,pooped:false};
  const pee='(?:писала|пописала|пописать|писать|пописила|попис|пописалаcь|по маленькому|мочилась)';
  const poop='(?:какала|покакала|покакать|какать|покак|по большому|сходила по большому)';
  const rest=s.replace(new RegExp('(?:^| )(?:не )?'+pee+'(?= |$)','gu'),' ').replace(new RegExp('(?:^| )(?:не )?'+poop+'(?= |$)','gu'),' ').replace(/(?:^| )(?:и|а|но|только|да|она|лулу|lulu|нет)(?= |$)/gu,' ').trim();
  if(rest)return null;
  const has=p=>new RegExp('(?:^| )'+p+'(?: |$)','u').test(s);
  const neg=p=>new RegExp('(?:^| )не '+p+'(?: |$)','u').test(s);
  if(!has(pee)&&!has(poop))return null;
  return {peed:has(pee)&&!neg(pee),pooped:has(poop)&&!neg(poop)};
}
async function runAliceWalk(actor,toilet,options){
  return require('./partner-message.js').recordLuluWalk(actor,toilet,options);
}

function norm(value){
  return String(value||'').toLowerCase().replace(/ё/g,'е').replace(/[^a-zа-я0-9]+/gu,' ').trim().replace(/\s+/g,' ');
}
function actorOf(text){
  const words=norm(text).split(' ');
  const rustam=words.some(w=>/^(?:рустам(?:а|у|ом|е)?|rustam)$/.test(w));
  const diana=words.some(w=>/^(?:диан(?:а|е|у|ы|ой|ою)?|diana)$/.test(w));
  return rustam===diana?'':rustam?'Рустам':'Диана';
}
function stripActor(text){
  return norm(text).split(' ').filter(w=>!/^(?:рустам(?:а|у|ом|е)?|rustam|диан(?:а|е|у|ы|ой|ою)?|diana)$/.test(w)).join(' ');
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
// Normalize explicit vitamin identifiers, not dosage or arbitrary numbers.
const VITAMIN_NUMBERS={один:'1',два:'2',три:'3',четыре:'4',пять:'5',шесть:'6',семь:'7',восемь:'8',девять:'9',десять:'10',одиннадцать:'11',двенадцать:'12'};
const VITAMIN_LETTERS={б:'b',бэ:'b',би:'b',в:'b',вэ:'b',ве:'b',b:'b',д:'d',дэ:'d',ди:'d',d:'d',к:'k',ка:'k',кей:'k',k:'k'};
function nameKey(s){
  const cleaned=norm(s)
    .replace(/(?:^| )(бэ|би|вэ|ве|б|в|b|дэ|ди|д|d|кей|ка|к|k) *(1[012]|[1-9]|одиннадцать|двенадцать|десять|четыре|восемь|девять|шесть|семь|пять|три|два|один)(?= |$)/gu,(_m,l,n)=>' '+VITAMIN_LETTERS[l]+(VITAMIN_NUMBERS[n]||n))
    .replace(/(?:^| )(?:витамин(?:а|у|ом)?|vitamin) (?:с|си|цэ|ц|c)(?= |$)/gu,' c')
    .replace(/(?:^| )(?:витамин(?:а|у|ом)?|vitamin) (?=[bdk]\d+(?: |$))/gu,' ')
    .replace(/(?:^| )(?:омег[ау]|omega) (?:три|3)(?= |$)/gu,' омега 3')
    // Explicit, observed speech variants only; other near matches still need confirmation.
    .replace(/(?:^| )(?:(?:ль|эль|элю|эл|л|l) ?(?:теанин(?:а|у|ом)?|theanine|теаинин)|(?:аль|эль) ?тянин|теанин(?:а|у|ом)?|теаинин|theanine)(?= |$)/gu,' теанин')
    .replace(/(?:^| )(?:эль|эл|л|l) (тианин|теонин|тионин|теянин|тиянин)(?= |$)/gu,' $1')
    .replace(/(?:^| )(?:zoloft|з[ао] л[оа]фт(?:а|у|ом)?)(?= |$)/gu,' золофт')
    .replace(/(?:^| )железо (?:с )?(?:витамином )?(?:c|с|си|цэ)(?= |$)/gu,' железо c')
    .replace(/(?:^| )(d3|железо) плюс (k2|c)(?= |$)/gu,' $1 $2').trim().replace(/\s+/g,' ');
  return cleaned.split(' ').map(w=>w.replace(/^магни(?:й|я|ю|ем)$/u,'магний').replace(/^теанин(?:а|у|ом)?$/u,'теанин').replace(/^золофт(?:а|у|ом)?$/u,'золофт').replace(/^(атаракс|бринтеликс|ламотриджин|колофорт|триптофан|креатин|нобен|тирозин)(?:а|у|ом|е)?$/u,'$1').replace(/^витамин(?:а|у|ом)?$/u,'витамин').replace(/^омег[ау]$/u,'омега').replace(/^д(?=\d*$)/u,'d').replace(/^б(?=\d+$)/u,'b')).join(' ');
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
// Conservative local spelling/brand lookup. Never auto-record a guessed medicine.
const SUPPLEMENT_ALIASES=[
 /^(?:з[оа]л[оа]фт|з[оа]л[оа]вт|аллофт|алофт|з[оа]л[оа]г|золофт[ау]|zoloft|сертралин[ау]?|серталин[ау]?|сертролин[ау]?|sertraline|sertralin)$/u,
 /^(?:атаракс|аторакс|атараксс|атарак|atarax)$/u,
 /^(?:бринтеликс|бринтелликс|брентеликс|брентелликс|бринтиликс|бринтэликс|бринтелекс|brintellix)$/u,
 /^(?:ламотриджин|ламотригин|ламотриджен|ламотрежин|ламотреджин|lamotrigine)$/u,
 /^(?:колофорт|калофорт|колофорд|калофорд|colofort)$/u,
 /^(?:триптофан|трептофан|триптафан|триптофон|tryptophan)$/u,
 /^(?:креатин|криатин|креотин|креатен|creatine)$/u,
 /^(?:теанин|тианин|теонин|тионин|теянин|тиянин|theanine)$/u,
 /^(?:магний|магнии|магни|магней|magnesium)$/u,
 /^(?:нобен|набен|нобэн|noben)$/u,
 /^(?:тирозин|терозин|тиразин|тирозен|tyrosine)$/u,
 /^(?:рыбий|рыбный|рыбьи|рыбьего)$/u
];
function aliasGroup(word){return SUPPLEMENT_ALIASES.findIndex(re=>re.test(word));}
function editDistance(a,b){
  let row=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++){
    const next=[i];
    for(let j=1;j<=b.length;j++)next[j]=Math.min(next[j-1]+1,row[j]+1,row[j-1]+(a[i-1]===b[j-1]?0:1));
    row=next;
  }
  return row[b.length];
}
function closeWord(a,b){
 if(a===b)return true;
 const group=aliasGroup(a);if(group>=0&&group===aliasGroup(b))return true;
 if(!/^[a-zа-я]{5,}$/u.test(a)||!/^[a-zа-я]{5,}$/u.test(b)||a[0]!==b[0])return false;
 return editDistance(a,b)<=(Math.min(a.length,b.length)>=8?2:1);
}
function supplementSuggestions(items,query){
 const q=nameKey(query);if(!q||q.length>120)return [];
 const words=q.split(' ').filter(t=>t!=='витамин'||q==='витамин');
 if(!words.length||words.length>8||!words.some(t=>/[a-zа-я]/u.test(t)))return [];
 return items.filter(i=>{
   const terms=nameKey(i.name).split(' ');
   if(words.some(t=>/\d/u.test(t)&&!terms.includes(t)))return false;
   return words.every(t=>terms.some(w=>closeWord(t,w)));
 });
}
// Remember only a narrow, explicitly confirmed alias of a single drug name.
// Never infer a dose, generalize a learned phrase, or carry it across profiles.
const SUPPLEMENT_ALIAS_TTL=365*86400;
function learnableSupplementAlias(query,item,all,actor,speaker){
 const q=nameKey(query),name=nameKey(item?.name);
 if(!isActor(actor)||actor!==speaker||q===name||!/^[a-zа-я]{5,40}$/u.test(q)||!/^[a-zа-я]{5,40}$/u.test(name)||!closeWord(q,name))return '';
 const candidates=supplementSuggestions(all,q);
 if(candidates.length!==1||candidates[0].id!==item.id||matchItems(all,q).some(i=>i.id!==item.id))return '';
 return q;
}
function supplementAliasKey(actor,q){return actor+':'+createHash('sha256').update(q).digest('hex');}
function supplementAliasStore(env){return createStrictRuntimeCache({namespace:'rudi-alice-supplement-alias-v1',timeoutMs:400,env});}
function supplementPin(item,actor,speaker,date,alias=''){return {id:String(item.id),name:String(item.name),actor,speaker,date,...(alias?{alias}:{})};}
function validSupplementPin(p){
 return !!p&&typeof p.id==='string'&&p.id.length>0&&p.id.length<=96&&typeof p.name==='string'&&p.name.length>0&&p.name.length<=120&&isActor(p.actor)&&isActor(p.speaker)&&/^\d{4}-\d{2}-\d{2}$/u.test(p.date)&&(p.alias===undefined||typeof p.alias==='string'&&/^[a-zа-я]{5,40}$/u.test(p.alias));
}
// Use the existing shopping webhook without a separate key or account link.
// Optional device allowlist remains available if explicitly configured later.
function secure(req,env){
  const allowed=String(env.RUDI_ALICE_ALLOWED_APPLICATIONS||'').split(',').map(s=>s.trim()).filter(Boolean);
  const app=req.body?.session?.application?.application_id;
  return !allowed.length||(typeof app==='string'&&allowed.includes(app));
}
const TTL=900;
const isActor=a=>a==='Рустам'||a==='Диана';
const readOps=new Set(['stars','fasting-status','supplements-left','mood-read','weight-last']);
const MAX_UNDO=5;
const yesAnswer=t=>/^(?:да|да да|да подтверждаю|да конечно|да все верно|подтверждаю|подтверди|верно|все верно|согласен|согласна|отправляй|сохраняй|удаляй)$/u.test(t);
const noAnswer=t=>/^(?:нет|нет нет|нет не надо|нет не нужно|отмена|отмени|не надо|не нужно|стоп|забудь)$/u.test(t);
function actionStack(state){return Array.isArray(state?.undoStack)?state.undoStack.filter(a=>a&&typeof a.type==='string'&&isActor(a.actor)).slice(-MAX_UNDO):state?.lastAction&&isActor(state.lastAction.actor)?[state.lastAction]:[];}
function canonicalSpeech(value){
 const clean=String(value||'').replace(/^(?:(?:алиса|руди|пожалуйста)[,\s]+)*/iu,'').replace(/^(?:поставь отметку о приеме|зафиксируй прием|зачти прием)\s+/iu,'отметь ').replace(/^(?:внеси|внести|положи|добавь|добавить|запиши)\s+(?:мне\s+)?в\s+список(?: покупок| продуктов)?\s+/iu,'добавь ').replace(/^(?:внеси|закинь|положи)\s+/iu,'добавь ').replace(/^(?:вычеркни|убрать)\s+/iu,'удали ').replace(/^(?:запомни|зафиксируй)\s+(?=(?:мой |мое )?(?:вес|настроение))/iu,'запиши ').replace(/^(?:когда у нас общий выходной|когда у нас совместный выходной)$/iu,'когда у нас общие выходные');
 const t=norm(clean);
 if(/^(?:что|какие продукты) (?:мне |нам |еще |сегодня )*(?:(?:надо|нужно|необходимо|стоит) )?(?:купить|закупить|докупить)(?: (?:сегодня|в магазине|в супермаркете|в продуктовом магазине|по дороге|домой))*$/u.test(t))return 'что нужно купить';
 return clean;
}
// Only unambiguous statements about an action not yet performed; questions,
// explicit corrections and actual instructions retain their existing handling.
function nonActionSpeech(t,raw=''){
 if(/\?/u.test(raw)||correctionSpeech(t))return '';
 if(/^(?:я |мы )?(?:еще |пока |сегодня )*не (?:выпил[аи]?|принял[аи]?|пил[аи]?|принимал[аи]?)(?: |$)/u.test(t)||/^(?:я |мы )?(?:выпью|приму|буду принимать)(?: |$)/u.test(t)||/^(?:я |мы )?(?:хочу|хотим|планирую|собираюсь|надо|нужно) (?:еще |потом |завтра |сегодня )*(?:выпить|принять)(?: |$)/u.test(t))return 'Прием еще не состоялся. Ничего не отметил.';
 if(/^(?:я |мы )?(?:еще |пока )*не (?:погулял[аи]?|выгулял[аи]?|гулял[аи]?)(?: |$)/u.test(t)||/^(?:я |мы )?(?:хочу|хотим|планирую|планируем|собираюсь|собираемся|буду|будем|надо|нужно) (?:еще |завтра |послезавтра |сегодня |вечером |потом )*(?:погулять|гулять|выгулять)(?: |$)/u.test(t)||/^(?:я |мы )?(?:завтра |послезавтра |потом )?(?:погуляю|погуляем|выгуляю|выгуляем)(?: |$)/u.test(t))return 'Прогулка еще не состоялась. В журнал ничего не записал.';
 if(/^(?:я |мы )?(?:еще |пока )*не (?:выполнил[аи]?|сделал[аи]?|закончил[аи]?)(?: |$)/u.test(t))return 'Понял, дело еще не выполнено. Ничего не отметил.';
 return '';
}
// Public, read-only voice help. No provider request or personal-data lookup.
function capabilitiesQuestion(value){
 const t=norm(canonicalSpeech(value)).replace(/ пожалуйста$/u,'');
 return /^(?:(?:а )?что (?:ты|руди) (?:еще )?(?:умеешь|умеет|можешь|может)(?: делать)?|что (?:еще )?умеешь|(?:какие|каковы) (?:у тебя |твои )?(?:возможности|функции|команды)(?: у тебя)?|(?:расскажи|расскажи мне|скажи|скажи мне|объясни) (?:что ты (?:умеешь|можешь)|о своих возможностях|свои возможности|список команд)|чем (?:ты )?можешь помочь(?: мне)?|чем ты (?:можешь быть полезен|полезен)|как ты можешь помочь|(?:покажи|назови|перечисли|озвучь|прочитай) (?:все |свои |доступные )?команды|что я могу (?:у тебя )?спросить|какие команды ты понимаешь|помощь|список команд)$/u.test(t);
}
const CAPABILITIES='Я Руди, ваш семейный помощник. Умею добавлять, читать, исправлять и удалять покупки. Могу отметить совместные дела, рассказать о рабочем графике и общих выходных, записать прогулку Лулу и сказать, когда с ней гуляли. Помогаю следить за настроением, весом, приемом БАДов и голоданием. Скажу, сколько звезд заработал каждый из вас. Умею читать и добавлять общие заметки, оставлять послания партнеру и отменять поддерживаемые голосовые действия. Запоминаю, с кем разговариваю. После вопроса «Кто говорит и что сделать?» можешь назвать имя и сразу дать команду, например: «Рустам, добавь молоко». Выполню команду без приветствия. Если назовешь только имя, поздороваюсь. Чтобы сменить собеседника, скажи «Теперь я Диана», «Теперь говорит Рустам», «Переключись на Диану» или «Это Диана». Понимаю разные формулировки. Если не уверен в важном действии, попрошу подтверждение. Просто скажи, что хочешь сделать или узнать.';
function correctionSpeech(t){return /^(?:(?:нет )?не .+ а .+|(?:замени|исправь) .+ на .+)$/u.test(t);}

const otherActor=a=>a==='Рустам'?'Диана':a==='Диана'?'Рустам':'';
function partnerFollowup(text,speaker,subject){
  const t=norm(text);
  if(!/^(?:а|и) (?:у )?(?:рустам(?:а|у)?|rustam|диан(?:а|ы|е|у)|diana|меня|мне|нее|него|ней|нем|партнера|партнерши)$/u.test(t))return '';
  return actorOf(t)||(/(?:меня|мне)$/u.test(t)?speaker:/(?:нее|ней)$/u.test(t)?'Диана':/(?:него|нем)$/u.test(t)?'Рустам':otherActor(speaker||subject));
}
function introActor(text){return /^(?:я|это я|это|говорит|с тобой говорит) (?:рустам|rustam|диана|diana)$/u.test(norm(text))?actorOf(text):'';}
// Deliberate whole-utterance profile switch; never infer identity from a question.
function speakerSwitch(raw,speaker,dictating=false){
  if(typeof raw!=='string'||raw.length>240||/\?/u.test(raw))return '';
  const t=norm(canonicalSpeech(raw)).replace(/ пожалуйста$/u,'');
  const person='(?:рустам(?:а|у)?|rustam|диан(?:а|у|е|ы)|diana)';
  const named=new RegExp('^(?:переключись|переключи(?: пользователя| профиль| собеседника)?|смени(?: пользователя| профиль| собеседника)?|сменить(?: пользователя| профиль| собеседника)?|перейди) (?:на )?'+person+'$','u');
  const handover=new RegExp('^(?:передаю слово|передай слово) '+person+'$','u');
  if(named.test(t)||handover.test(t))return actorOf(t);
  if(/^(?:переключись|переключи|смени) (?:на )?(?:другого пользователя|другого собеседника|другой профиль)$/u.test(t))return otherActor(speaker);
  if(dictating)return '';
  return introActor(t)||new RegExp('^(?:теперь|сейчас)(?: я| говорит| говорю| с тобой говорит)? '+person+'$','u').test(t)&&actorOf(t)||'';
}
function speakerQuestion(raw){
 const t=norm(canonicalSpeech(raw)).replace(/ пожалуйста$/u,'');
 return /^(?:с кем (?:ты |руди )?(?:сейчас )?(?:разговариваешь|говоришь|общаешься)|кто (?:сейчас )?(?:говорит|с тобой говорит)|кто я|как меня зовут|какой (?:сейчас )?профиль|кто (?:сейчас )?собеседник|чей (?:сейчас )?профиль)$/u.test(t);
}
function contextualSubject(text,speaker,lastQuery,pending){
 const actor=partnerFollowup(text,speaker,lastQuery?.actor||pending?.actor);
 if(actor)return actor;
 const t=norm(text);
 if(/^(?:а|и) (?:я|сам|сама)$/u.test(t))return speaker;
 if(/^(?:а|и) (?:он|она)$/u.test(t))return t.endsWith('она')?'Диана':'Рустам';
 if(!pending&&lastQuery&&/^(?:(?:а|и) )?(?:сколько осталось|сколько еще осталось|что еще осталось|что осталось|а сколько еще|а сколько)$/u.test(t)&&['fasting-status','supplements-left'].includes(lastQuery.op))return lastQuery.actor;
 if(!pending&&lastQuery&&/^(?:повтори(?: вопрос| ответ)?|скажи еще раз|еще раз)$/u.test(t))return lastQuery.actor;
 return '';
}
// A learned phrase is a bounded, profile-scoped, hashed lookup, not a transcript.
// Only unambiguous standalone classifications may persist. Writes always reconfirm.
const VOICE_ALIAS_TTL=180*86400;
function aliasKey(actor,phrase,data){
 if(!isActor(actor)||typeof phrase!=='string'||phrase.length<5||phrase.length>120||!/[а-я]/u.test(phrase)||/(?:^| )(?:он|она|ему|ей|его|ее|партнеру|партнерше|это|то|так|там|тогда|завтра|вчера|сегодня|потом|следующ\w*|парол[ья]|токен|секрет|паспорт|карта|послание|сообщение|заметка)(?: |$)/u.test(phrase)||/^\s*(?:а|и|ну)\s/u.test(phrase)||/\d/u.test(phrase))return '';
 if(data&&(!['add','delete','task','supplement','mood_set'].includes(data.op)||(data.target||'self')!=='self'||!VoiceAI.renderIntent(data,actor)?.write))return '';
 return actor+':'+createHash('sha256').update(phrase).digest('hex');
}
function cleanAlias(data,actor){
 if(!VoiceAI.renderIntent(data,actor)?.write)return null;
 return {op:data.op,target:data.target||'self',arg:typeof data.arg==='string'?data.arg:''};
}
function voiceAliasStore(options){
 if(options.aiAliasCache)return options.aiAliasCache;
 const env=options.env||process.env;
 if(!env.RUDI_D1_API_URL)return null;
 return createStrictRuntimeCache({namespace:'rudi-alice-voice-alias-v1',timeoutMs:350,env});
}
function workContextPending(p){return ['work_actor','work_context'].includes(p?.phase);}
function queryContext(p){return p&&readOps.has(p.op)&&isActor(p.actor)?{op:p.op,actor:p.actor}:null;}
function reply(req,text,pending){
  return {version:req.body?.version||'1.0',response:{text:String(text).slice(0,1000),tts:String(text).slice(0,1000),end_session:false},session_state:pending?{rudiSupplement:pending}:{}};
}
function validPending(p){
  if(!p||typeof p!=='object'||!['speaker_intro','actor','name','slot','fasting_actor','work_actor','work_context','walk_actor','walk_toilet','task_choice','task_actor','extra_actor','extra_input','extra_confirm','voice_confirm','supplement_confirm'].includes(p.phase)||typeof p.target!=='string'||p.target.length>240)return null;
  if(p.actor&&!['Рустам','Диана'].includes(p.actor))return null;
  if((p.phase==='supplement_confirm'||p.supplementPin)&&(!validSupplementPin(p.supplementPin)||p.supplementPin.actor!==p.actor||!['supplement_confirm','slot'].includes(p.phase)))return null;
  if(['extra_actor','extra_input','extra_confirm'].includes(p.phase)&&(!p.extra||!['mood','mood-read','weight','weight-last','stars','fasting-status','supplements-left','note-add','message-add','undo'].includes(p.extra.op)||typeof p.extra.text==='string'&&p.extra.text.length>500||p.extra.kg!=null&&(!Number.isFinite(p.extra.kg)||p.extra.kg<25||p.extra.kg>400)||p.extra.mood&&!['joy','sadness','neutral','fatigue','anger','anxiety','love','boredom'].includes(p.extra.mood)))return null;
  if(p.phase==='walk_toilet'&&!p.actor)return null;
  if(['task_choice','task_actor'].includes(p.phase)&&(!Array.isArray(p.candidates)||p.candidates.length<1||p.candidates.length>12||p.candidates.some(t=>!t||typeof t.id!=='string'||t.id.length>200||typeof t.title!=='string'||t.title.length>500||!/^20\d{2}-\d{2}-\d{2}$/.test(t.date)||!['','Рустам','Диана'].includes(t.actor))))return null;
  if(p.phase==='fasting_actor'&&!['start','stop'].includes(p.operation))return null;
  if(['work_actor','work_context'].includes(p.phase)&&(!p.work||!Number.isInteger(p.work.day)||p.work.day< -1||p.work.day>366||typeof p.work.nearest!=='boolean'||(p.work.mode!==undefined&&!['status','location'].includes(p.work.mode))||(p.phase==='work_context'&&!p.actor)))return null;
  if(p.slot!==undefined&&(!Number.isInteger(p.slot)||p.slot<0||p.slot>11))return null;
  if(p.remaining!==undefined&&(!Array.isArray(p.remaining)||p.remaining.length>12||p.remaining.some(t=>typeof t!=='string'||t.length>160)))return null;
  if(p.reports!==undefined&&(!Array.isArray(p.reports)||p.reports.length>24||p.reports.some(t=>typeof t!=='string'||t.length>220)))return null;
  return p;
}
function sessionKey(req){
  const s=req.body?.session;
  const id=typeof s?.session_id==='string'?s.session_id:'';
  if(!id||id.length>200)return '';
  return createHash('sha256').update(JSON.stringify([String(s.skill_id||''),id,String(s.application?.application_id||s.user_id||'')])).digest('hex');
}
function splitTargets(text){
  const parts=String(text||'').split(/\s*([,;]+|\s+(?:и|плюс)\s+)\s*/u),out=[];
  for(let i=0;i<parts.length;i+=2){
    const target=targetOf(parts[i]);if(!target)continue;
    const prev=out.at(-1),left=nameKey(prev),right=nameKey(target);
    // Explicit plus in a known compound name is not a second intake command.
    if(norm(parts[i-1])==='плюс'&&((left==='d3'&&right==='k2')||(left==='железо'&&right==='c'))){out[out.length-1]=prev+' '+target;continue;}
    out.push(target);
  }
  return out.slice(0,12);
}
function fastingCommand(text){
  const s=stripActor(text).replace(/^(?:пожалуйста |алиса |руди )+/u,'').replace(/^(?:я )/u,'').trim();
  if(/^(?:начни|начать|начинаю|начинаем|начинает|запусти|запустить|старт|стартуй|включи)(?: |$)/u.test(s)&&/(?:^| )голодани[ея](?: |$)/u.test(s))return 'start';
  if(/^(?:заверши|завершить|завершаю|закончи|закончить|заканчиваю|останови|остановить|прекрати|прекратить|выключи)(?: |$)/u.test(s)&&/(?:^| )голодани[ея](?: |$)/u.test(s))return 'stop';
  return '';
}
function shoppingCommand(text){
  return /^(?:добавь|добавить|запиши|записать|внеси|внести|купи|купить|удали|убери|очисти|что купить|что нужно купить|что в списке|покажи список|прочитай список|назови список)(?: |$)/u.test(text);
}
function actorAnswer(text){
  return Boolean(actorOf(text))&&!stripActor(text).replace(/(?:^| )(?:мне|для|это|я|у|отметь|пожалуйста)(?= |$)/gu,' ').trim();
}
async function handleSingle(req,{env=process.env,store=Store,course=Course,now=Date.now(),dialogCache,fastingAction=runAliceFasting,workAction=runAliceWork,walkAction=runAliceWalk,taskLookup=findTasks,taskComplete=finishTask,supplementAliasCache,aiSupplementName=VoiceAI.resolveSupplementName}={}){
  if(req.body?.request?.type!=='SimpleUtterance')return null;
  const raw=String(req.body.request.original_utterance||req.body.request.command||'').slice(0,240);
  const text=norm(canonicalSpeech(req.body.request.command||raw)).slice(0,240);
  if(!text)return null;
  const extra=Extra.intent(text),fasting=extra?null:fastingCommand(text),work=extra?null:workIntent(text,now),walk=!extra&&!/\?/u.test(raw)&&walkIntent(text),task=!extra&&!fasting&&!work&&!walk&&!shoppingCommand(text)&&!correctionSpeech(text)&&(!commandOf(text)||/^(?:отметь|отметить|закрой|закрыть) (?:задачу|дело)(?: |$)/u.test(text))&&!toiletAnswer(text)?taskIntent(text,raw):null,fresh=Boolean(extra||fasting||work||walk||task)||commandOf(text);
  const key=sessionKey(req);
  let cache=dialogCache, pending=null, persisted=null;
  const messageId=req.body?.session?.message_id;
  const number=Number.isInteger(messageId)?messageId:null;
  if(key){
    cache=cache||createStrictRuntimeCache({namespace:'rudi-alice-dialog-v1',timeoutMs:850});
    // A session-bound fallback survives cold starts and missing Yandex state.
    // Avoid reading storage on explicit unrelated shopping commands.
    if(req.body?.session?.new!==true){
      try{persisted=await cache.get(key)}catch(e){console.warn('RUDI_ALICE_DIALOG_READ',String(e?.message||'error').slice(0,100))}
    }
  }
  if(req.body?.session?.new!==true){
    if(persisted&&number!==null&&persisted.messageId===number&&persisted.response)return persisted.response;
    const clientPending=validPending(req.body?.state?.session?.rudiSupplement);
    pending=validPending(persisted?.pending)||(!persisted?clientPending:null);
  }
  const noteDictation=pending?.phase==='extra_input'&&['note-add','message-add'].includes(pending.extra?.op);
  const client=req.body?.session?.new===true?{}:(req.body?.state?.session||{});
  let speaker=isActor(persisted?.speaker)?persisted.speaker:isActor(client.rudiSpeaker)?client.rudiSpeaker:'';
  let lastQuery=persisted?queryContext(persisted.lastQuery):queryContext(client.rudiQuery);
  const intro=noteDictation?'':introActor(text);
  const contextual=!fresh&&!noteDictation&&(!pending||pending.phase==='work_context')?contextualSubject(text,speaker,lastQuery,pending):'';
  let undoStack=actionStack(persisted),lastAction=undoStack.at(-1)||null,undoBarrier=Boolean(persisted?.undoBarrier);
  function rememberAction(action){if(action){undoStack=[...undoStack,action].slice(-MAX_UNDO);lastAction=action;lastQuery=null;undoBarrier=false;}}
  async function finish(message,next=null,action=undefined){
    if(action)rememberAction(action);

    const response=reply(req,message,next);
    if(speaker)response.session_state.rudiSpeaker=speaker;
    if(lastQuery)response.session_state.rudiQuery=lastQuery;
    if(key&&cache){
      try{await cache.set(key,{pending:next,messageId:number,response,lastAction,undoStack,speaker,lastQuery,undoBarrier},{ttl:TTL})}
      catch(e){console.warn('RUDI_ALICE_DIALOG_WRITE',String(e?.message||'error').slice(0,100));
        if(next&&!req.body?.state)return response;
      }
    }
    return response;
  }
  if(intro&&secure(req,env)){
    if(speaker&&speaker!==intro){undoStack=[];lastAction=null;lastQuery=null;undoBarrier=false;}
    speaker=intro;
    if(!pending||pending.phase==='work_context')return finish('Запомнил тебя, '+speaker+'. Что хочешь сделать или узнать?');
  }
  if(pending?.phase==='speaker_intro'){
    const identified=introActor(text)||(actorAnswer(text)?actorOf(text):'');
    if(!identified)return finish('Кто со мной говорит?',pending);
    speaker=identified;lastQuery=null;
    return finish('Запомнил тебя, '+speaker+'. Что хочешь сделать или узнать?');
  }
  if(!secure(req,env))return finish('Эта команда пока недоступна на этом устройстве.');
  if(noAnswer(text)&&text!=='нет')return finish('Отменил.');
  if(pending?.phase==='extra_confirm'){
    if(!persisted?.pending||persisted.pending.phase!=='extra_confirm')return finish('Подтверждение устарело. Повтори команду.');
    if(noAnswer(text))return finish('Отменил.');
    if(!yesAnswer(text))return finish('Скажи да или нет.',pending);
    if(pending.actor!==speaker)return finish('Собеседник изменился. Отменил.');
    const data=pending.extra;
    if(data.op==='message-add'){
      try{const result=await Extra.run('message-add',speaker,{text:data.text,id:'alice-msg-'+key.slice(0,40)+'-'+number},{now});return finish(result.message,null,result.undo);}catch(e){return finish('Не удалось оставить послание. Проверь приложение.');}
    }
    if(data.op==='undo')return undoRecent(Math.max(1,Math.min(MAX_UNDO,Number(data.count)||1)));
    return finish('Подтверждение устарело. Повтори команду.');
  }
  if(pending?.phase==='voice_confirm')return finish('Подтверждение устарело. Повтори команду.');
  let confirmedSupplement=null;
  let aliasStore=supplementAliasCache;
  const aliasDb=()=>aliasStore||(aliasStore=supplementAliasStore(env));
  if(pending?.phase==='supplement_confirm'||pending?.phase==='slot'&&pending.supplementPin){
    const pin=pending.supplementPin;
    if(!persisted?.pending||persisted.pending.phase!==pending.phase||!validSupplementPin(pin)||pin.speaker!==speaker||pin.actor!==pending.actor||pin.date!==store.moscowDateKey(now))return finish('Уточнение приема устарело. Повтори название препарата. Ничего не отметил.');
    if(noAnswer(text)){undoBarrier=true;return finish('Отменил. Прием не отмечен.');}
    if(pending.phase==='supplement_confirm'&&!yesAnswer(text))return finish('Ты имеешь в виду '+pin.name+'? Скажи да или нет.',pending);
    if(pending.phase==='slot'&&slotOf(text,true)===undefined)return finish('Назови номер приема или скажи отмена.',pending);
    confirmedSupplement=pin;
  }
  if(!pending||pending.phase==='work_context'){
    const guarded=nonActionSpeech(text,raw);if(guarded)return finish(guarded);
    if(yesAnswer(text)||noAnswer(text))return finish('Сейчас нет действия, ожидающего подтверждения. Ничего не изменил.');
  }
  if(!fresh&&!noteDictation&&(shoppingCommand(text)||correctionSpeech(text))&&!contextual){
    if(key&&cache&&req.body?.session?.new!==true){
      try{await cache.delete(key)}catch(e){console.warn('RUDI_ALICE_DIALOG_CLEAR',String(e?.message||'error').slice(0,100))}
    }
    return null;
  }
  if(!fresh&&!pending&&!contextual){
    if(actorAnswer(text)&&secure(req,env)){const named=actorOf(text);if(speaker&&speaker!==named){undoStack=[];lastAction=null;lastQuery=null;undoBarrier=false;}speaker=named;return finish('Привет, '+speaker+'! Запомнил тебя на этот разговор.');}
    return null;
  }
  if(!secure(req,env))return finish('Эта команда пока недоступна на этом устройстве.');
  if(contextual&&!lastQuery&&!workContextPending(pending))return finish('Сначала задай вопрос, который нужно повторить для партнера.');
  if(/^(?:отмена|отмени|не надо|забудь|стоп)$/u.test(text))return finish('Отменил.');
  async function undoRecent(count){
    if(undoBarrier)return finish('Последняя попытка ничего не изменила. Более ранние записи не трогал.');
    if(!isActor(speaker))return finish('Кто со мной говорит?',{phase:'speaker_intro',actor:'',target:''});
    if(!undoStack.length)return finish('Нет недавних голосовых действий для отмены.');
    let undone=0,reason='';
    for(let i=0;i<count&&undoStack.length;i++){
      const action=undoStack.at(-1);
      if(action.actor!==speaker){reason='Последнее действие относится к другому человеку. Ничего больше не отменял.';break;}
      try{const message=await Extra.undo(action,now);if(message!=='Последнее действие отменено.'){reason=message;break;}undoStack.pop();lastAction=undoStack.at(-1)||null;undone++;}
      catch(e){reason='Запись изменилась или недоступна. Ничего больше не отменял.';break;}
    }
    lastQuery=null;
    return finish((undone?(undone===1?'Последнее действие отменено.':'Отменил действий: '+undone+'.'):'')+(reason?' '+reason:''));
  }
  if(noteDictation||extra||(contextual&&lastQuery&&!pending)||(!fresh&&['extra_actor','extra_input'].includes(pending?.phase))){
    try{
      const data=extra&&!noteDictation?{...extra}:contextual&&lastQuery&&!pending?{op:lastQuery.op}:{...pending.extra};
      const op=data.op;
      if(op==='undo'){
        const count=Math.max(1,Math.min(MAX_UNDO,Number(data.count)||1));
        if(undoBarrier)return finish('Последняя попытка ничего не изменила. Более ранние записи не трогал.');
        if(!undoStack.length)return finish('Нет недавних голосовых действий для отмены.');
        if(!isActor(speaker)||undoStack.at(-1)?.actor!==speaker)return finish('Не могу отменить чужую запись или действие без установленного собеседника. Ничего не изменил.');
        if(count>1||data.confirm){
          const last=undoStack.at(-1),n=Math.min(count,undoStack.length);
          const product=last.type==='products'&&last.added?.length===1&&!last.removed?.length?' (добавление: '+String(last.added[0].text||'').slice(0,80)+')':'';
          const question=n===1?'Отменить последнее действие'+product+'?':'Отменить последние '+n+' действия?';
          return finish(question+' Скажи да или нет.',{phase:'extra_confirm',actor:speaker,target:'',extra:{op:'undo',count:n}});
        }
        return undoRecent(1);
      }
      const shared=['lulu-last','lulu-today','stars-month','stars-today','shared-off','note-read'].includes(op);
      let actor=contextual&&lastQuery&&!pending?contextual:extra&&!noteDictation?(op==='note-add'?speaker:actorOf(text)||speaker):pending?.actor||'';
      if(extra&&op==='weight')data.kg=Extra.weightValue(canonicalSpeech(raw));
      if(op==='message-add'){
        if(noteDictation){
          if(!speaker||pending.actor!==speaker)return finish('Сначала представься и повтори команду.');
          const body=raw.trim();if(!body||/^(?:да|нет)$/u.test(norm(body)))return finish('Продиктуй само послание.',pending);
          return finish('Послание для '+(speaker==='Рустам'?'Дианы':'Рустама')+': «'+body+'». Отправить? Скажи да или нет.',{phase:'extra_confirm',actor:speaker,target:'',extra:{op:'message-add',text:body}});
        }
        if(!speaker)return finish('Кто со мной говорит?',{phase:'speaker_intro',actor:'',target:''});
        const recipient=actorOf(text);
        if(recipient===speaker)return finish('Послание можно оставить только партнеру. Скажи: оставь послание '+(speaker==='Рустам'?'Диане':'Рустаму')+'.');
        return finish('Какое послание оставить '+(speaker==='Рустам'?'Диане':'Рустаму')+'? Продиктуй текст.',{phase:'extra_input',actor:speaker,target:'',extra:{op:'message-add'}});
      }
      if(extra&&!noteDictation&&op==='note-add')data.text=Extra.noteText(raw);
      if(!extra&&pending?.phase==='extra_actor'){actor=actorAnswer(text)?actorOf(text):'';if(actor&&pending.rememberSpeaker&&!speaker)speaker=actor;}
      if(!shared&&!actor)return finish('Для кого, Рустама или Дианы?',{phase:'extra_actor',actor:'',target:'',extra:data,rememberSpeaker:!speaker&&!actorOf(text)});
      if((!extra||noteDictation)&&pending?.phase==='extra_input'){
        if(op==='weight')data.kg=Extra.weightValue(raw);
        if(op==='note-add')data.text=raw.trim().slice(0,500);
        if(op==='mood')data.mood=Extra.intent('отметь настроение '+text)?.mood||'';
      }
      const prompt=op==='weight'&&data.kg==null?'Назови вес в килограммах.':op==='note-add'&&!data.text?'Что записать в общую заметку?':op==='mood'&&!data.mood?'Какое настроение отметить?':'';
      if(prompt)return finish(prompt,{phase:'extra_input',actor,target:'',extra:data});
      if(op==='note-add'&&key&&number!==null)data.id='alice-note-v2-'+key.slice(0,40)+'-'+number;
      const result=await Extra.run(op,actor,data,{now});
      if(readOps.has(op))lastQuery={op,actor};else if(result.undo)lastQuery=null;
      return finish(result.message,null,result.undo);
    }catch(e){console.warn('RUDI_ALICE_EXTRA_ERROR',String(e?.message||'unknown').slice(0,100));return finish('Не удалось выполнить команду. Проверь приложение или попробуй еще раз.');}
  }
  if(walk||(!fresh&&['walk_actor','walk_toilet'].includes(pending?.phase))){
    const actor=walk?(actorOf(text)||speaker):pending.phase==='walk_actor'?(actorAnswer(text)?actorOf(text):''):pending.actor;
    if(!walk&&pending.phase==='walk_actor'&&actor&&!speaker)speaker=actor;
    if(!actor)return finish('Кто гулял с Лулу, Рустам или Диана?',{phase:'walk_actor',actor:'',target:''});
    const next={phase:'walk_toilet',actor,target:''};
    if(walk||pending.phase==='walk_actor')return finish(WALK_TOILET_PROMPT,next);
    const toilet=toiletAnswer(text);
    if(!toilet)return finish(WALK_TOILET_PROMPT,next);
    if(!toilet.peed&&!toilet.pooped)return finish('Прогулку без туалета пока нельзя отметить в журнале. Отменил.');
    try{
      const offlineOperationId=key&&number!==null?'alice-walk-v2-'+key.slice(0,40)+'-'+number:undefined;
      const result=await walkAction(actor,toilet,{now,offlineOperationId});
      if(result?.duplicateOperation)return finish('Эта прогулка уже отмечена.');
      return finish('Прогулка Лулу отмечена. '+actor+(actor==='Диана'?' погуляла.':' погулял.')+' Лулу '+(toilet.peed&&toilet.pooped?'писала и какала.':toilet.peed?'писала.':'какала.'),null,{type:'walk',actor,at:new Date(now).toISOString()});
    }catch(e){console.warn('RUDI_ALICE_WALK_ERROR',String(e?.message||'unknown').slice(0,100));return finish('Не удалось сохранить прогулку. Попробуй еще раз.',next);}
  }
  if(task||(!fresh&&['task_choice','task_actor'].includes(pending?.phase))){
    try{
      const candidates=task?await taskLookup(task.query,{now}):pending.candidates;
      if(!candidates.length)return finish('Не нашёл подходящую незавершенную задачу в совместном календаре.');
      const actor=actorOf(text)||task?.who||(!task?pending?.actor:'')||speaker||'';
      const list=rows=>rows.slice(0,5).map((t,i)=>(i+1)+'. '+t.title.slice(0,100)+' ('+(t.actor||'вместе')+', '+t.date.split('-').reverse().join('.')+')').join('; ');
      let candidate;
      if(task){
        if(candidates.length===1)candidate=candidates[0];
      }else if(pending.phase==='task_actor'){
        if(!actorAnswer(text))return finish('Кто выполнил задачу, Рустам или Диана?',pending);
        candidate=candidates[0];
      }else{
        const n=/^(?:номер )?([1-5])$/u.exec(text);
        const ordinal=['первую','вторую','третью','четвертую','пятую'].indexOf(text);
        if(n||ordinal>=0)candidate=candidates[n?Number(n[1])-1:ordinal];
        else if(actorAnswer(text)){
          const matches=candidates.filter(t=>t.actor===actor);
          if(matches.length===1)candidate=matches[0];
        }
      }
      if(!candidate){
        const choices=candidates.slice(0,5);
        return finish('Нашёл несколько задач. Назови номер: '+list(choices),{phase:'task_choice',actor,target:'',candidates:choices});
      }
      const who=candidate.actor||actor;
      if(!who)return finish('Кто выполнил задачу, Рустам или Диана?',{phase:'task_actor',actor:'',target:'',candidates:[candidate]});
      const result=await taskComplete(candidate,who,{now});
      if(!result?.wasOpen)return finish('Эта задача уже выполнена.');
      return finish('Отметил задачу «'+candidate.title+'» выполненной у '+(who==='Рустам'?'Рустама':'Дианы')+'.',null,{type:'task',actor:who,id:result.taskId||candidate.id,date:result.scoreDate||candidate.date,at:new Date(now).toISOString(),responsible:result.responsible||candidate.actor||''});
    }catch(e){console.warn('RUDI_ALICE_TASK_ERROR',String(e?.message||'unknown').slice(0,100));return finish('Не удалось отметить задачу в совместном календаре. Проверь приложение.');}
  }
  const workContext=['work_actor','work_context'].includes(pending?.phase);
  const followup=!fresh&&workContext?workFollowup(text,now,pending.work):null;
  const actorOnly=!fresh&&workContext&&(actorAnswer(text.replace(/^(?:а |и )+/u,''))||!!contextual);
  if(work||followup||actorOnly||(!fresh&&pending?.phase==='work_actor')){
    const intent=work||followup||pending.work;
    const named=actorOf(text)||actorOf(raw)||(/(?:^| )(?:она|у нее|ее)(?: |$)/u.test(text)?'Диана':/(?:^| )(?:он|у него|его)(?: |$)/u.test(text)?'Рустам':'');
    const actor=named||contextual||(workContext&&!work?pending.actor:'')||speaker;
    if(actor&&pending?.phase==='work_actor'&&!fresh&&!speaker&&actorAnswer(text))speaker=actor;
    if(!actor)return finish('Чей график проверить, Рустама или Дианы?',{phase:'work_actor',work:intent,actor:'',target:''});
    const next={phase:'work_context',work:intent,actor,target:''};
    try{lastQuery=null;return finish(await workAction(actor,intent,{now}),next);}
    catch(e){console.warn('RUDI_ALICE_WORK_ERROR',String(e?.message||'unknown').slice(0,100));return finish('Не удалось загрузить рабочий график. Попробуй еще раз.',next);}
  }
  if(!fresh&&pending?.phase==='work_context')return finish('Не понял вопрос. Скажи дату, например послезавтра, или новую команду.',pending);
  if(fasting||(!fresh&&pending?.phase==='fasting_actor')){
    const operation=fasting||pending.operation;
    const actor=actorOf(text)||speaker;
    if(actor&&!fresh&&pending?.phase==='fasting_actor'&&!speaker)speaker=actor;
    if(!actor)return finish(operation==='start'?'Кто начинает голодание, Рустам или Диана?':'Кому завершить голодание, Рустаму или Диане?',{phase:'fasting_actor',operation,actor:'',target:''});
    try{
      const activeId=key&&number!==null?'alice-v2-'+key.slice(0,40)+'-'+number:undefined;
      const message=await fastingAction(actor,operation,{now,activeId});
      return finish(message,null,/начато на|завершено\. Продолжительность|завершено\. Сессии/u.test(message)?{type:'unsupported',actor}:undefined);
    }catch(e){
      console.error('RUDI_ALICE_FASTING_ERROR',String(e?.message||'unknown').slice(0,120));
      return finish('Не удалось изменить таймер голодания. Проверь приложение или попробуй еще раз.');
    }
  }
  let actor=confirmedSupplement?confirmedSupplement.actor:fresh?(actorOf(text)||actorOf(raw)||speaker):pending.actor||actorOf(text);
  let target=fresh?targetOf(text):pending.target;
  let slot=fresh?slotOf(text):pending.slot;
  let remaining=fresh?[]:(pending.remaining||[]);
  let reports=fresh?[]:(pending.reports||[]);
  if(confirmedSupplement){
    target=confirmedSupplement.name;remaining=[];reports=pending.reports||[];slot=pending.phase==='slot'?slotOf(text,true):pending.slot;
  }else if(fresh){
    // Retain original separators when Yandex removes punctuation in command.
    const rawParts=splitTargets(raw);
    if(rawParts.length>1&&commandOf(raw)){target=rawParts.shift();remaining=rawParts;}
    else {const parts=splitTargets(target);target=parts.shift()||'';remaining=parts;}
  }else if(pending.phase==='actor'){
    actor=actorOf(text);
    if(actor&&!speaker)speaker=actor;
    if(!actor)return finish('Кому отметить БАД, Рустаму или Диане? Можно сказать отмена.',pending);
  }else if(pending.phase==='name'){
    target=targetOf(text);
    actor=actorOf(text)||pending.actor;
    slot=slotOf(text);
  }else if(pending.phase==='slot'){
    slot=slotOf(text,true);
    if(slot===undefined)return finish('Назови номер приема или скажи отмена.',pending);
  }
  const context=(phase,extra={})=>({phase,actor:actor||'',target:target||'',remaining,reports,...extra});
  if(!actor)return finish('Кому отметить БАД, Рустаму или Диане?',context('actor',slot===undefined?{}:{slot}));
  if(!target||/^(?:все|бады|бад|все бады|все витамины)$/u.test(target))return finish('Какой именно БАД отметить?',context('name',{target:''}));
  try{
    const date=store.moscowDateKey(now);
    let state=await store.readSupplements(actor,{now});
    const seen=new Set();
    const who=actor==='Рустам'?'Рустама':'Дианы';
    for(let n=0;n<12&&target;n++){
      const active=state.items.filter(i=>i.status==='active'&&course.canMark(i,date));
      let matches=confirmedSupplement?active.filter(i=>i.id===confirmedSupplement.id&&i.name===confirmedSupplement.name):matchItems(active,target);
      if(confirmedSupplement&&!matches.length){undoBarrier=true;return finish('Препарат или его статус изменился. Ничего не отметил. Повтори команду.');}
      let learnedPin=null;
      if(!confirmedSupplement){
        const exact=matches.filter(i=>nameKey(i.name)===nameKey(target));
        if(!exact.length){
          const suggested=[...new Map([...matches,...supplementSuggestions(active,target)].map(i=>[i.id,i])).values()];
          if(suggested.length===1){
            const item=suggested[0];
            if(!isActor(speaker))return finish('Сначала представься, затем повтори название препарата.',{phase:'speaker_intro',actor:'',target:''});
            const alias=remaining.length?'':learnableSupplementAlias(target,item,state.items,actor,speaker);
            if(alias){
              try{
                const saved=await aliasDb().get(supplementAliasKey(actor,alias));
                if(saved?.actor===actor&&saved?.id===item.id&&saved?.name===item.name&&saved?.alias===alias){
                  learnedPin=supplementPin(item,actor,speaker,date);
                  matches=[item];
                }
              }catch{console.warn('RUDI_ALICE_SUPPLEMENT_ALIAS_READ');}
            }
            if(!learnedPin){
              const pin=supplementPin(item,actor,speaker,date,alias);
              if(!validSupplementPin(pin))return finish('Не удалось однозначно определить препарат. Ничего не отметил.');
              return finish([...reports,'Ты имеешь в виду '+item.name+' у '+who+'? Скажи да или нет.'].join(' '),context('supplement_confirm',{target:item.name,remaining:[],reports:[],supplementPin:pin,...(slot===undefined?{}:{slot})}));
            }
          }
          if(suggested.length>1)matches=suggested;
          else if(!matches.length){
            // Explicit intake reached this handler, so the general intent fallback will not run.
            // Send only a small name fragment; never give the name resolver a profile or inventory.
            const inactive=matchItems(state.items,target);
            if(!inactive.length&&fresh&&n===0&&!pending&&!remaining.length&&slot===undefined&&active.length&&isActor(speaker)&&actor===speaker&&
               commandOf(text)&&!VoiceAI.unsafeSupplementSpeech(raw)&&VoiceAI.safeSupplementFragment(target)){
              let resolved=null;
              try{resolved=await aiSupplementName(target,{env});}catch{}
              const name=typeof resolved==='string'&&nameKey(resolved);
              const candidates=name?active.filter(i=>nameKey(i.name)===name):[];
              if(candidates.length===1){
                const item=candidates[0],pin=supplementPin(item,actor,speaker,date);
                if(validSupplementPin(pin))return finish('Ты имеешь в виду '+item.name+' у '+who+'? Скажи да или нет.',context('supplement_confirm',{target:item.name,remaining:[],reports:[],supplementPin:pin}));
              }
            }
            const list=active.slice(0,8).map(i=>i.name).join(', ');
            undoBarrier=true;
            const msg=inactive.length?'Нашел препарат, но он сейчас не активен или курс недоступен.':('Не распознал название: '+target+'.');
            return finish([...reports,msg,'Ничего не отметил.',list?'Активные у '+who+': '+list+'. Назови точное название.':'В профиле '+who+' нет активных препаратов.'].filter(Boolean).join(' '),list?context('name',{target:'',remaining:[],reports:[]}):null);
          }
        }else matches=exact;
      }
      if(!matches.length){
        undoBarrier=true;reports.push('Не удалось найти активный препарат: '+target+'. Ничего не отметил.');
      }else if(matches.length>1){
        return finish([...reports,'Нашёл несколько подходящих БАДов. Назови точное название: '+matches.slice(0,5).map(i=>i.name).join(', ')+'.'].join(' '),context('name',{target:'',remaining:[],reports:[]}));
      }else{
        const item=matches[0],count=Math.max(1,Math.min(12,Math.round(Number(item.schedule?.timesPerDay)||1)));
        if(!seen.has(item.id)){
          if(count>1&&slot===undefined)return finish([...reports,item.name+': '+count+' приема в день. Какой прием отметить? Назови номер.'].join(' '),context('slot',{target:item.name,reports:[],...((confirmedSupplement||learnedPin)?{supplementPin:confirmedSupplement||learnedPin}:{})}));
          if(slot!==undefined&&slot>=count)return finish([...reports,'Такого номера приема нет. Назови номер от 1 до '+count+'.'].join(' '),context('slot',{target:item.name,reports:[],...((confirmedSupplement||learnedPin)?{supplementPin:confirmedSupplement||learnedPin}:{})}));
          try{
            const result=await store.markSupplementTaken(actor,item.id,{now,slot:slot??0,requireActive:true});
            if(!result.duplicate)rememberAction({type:'supplement',actor,id:item.id,date:result.date,slot:slot??0,at:new Date(now).toISOString()});else undoBarrier=true;
            if(result.state)state=result.state;
            // Learn only after successful validation of the requested intake.
            // A duplicate is also a valid confirmation of the name; failed writes are not.
            if(confirmedSupplement?.alias&&learnableSupplementAlias(confirmedSupplement.alias,item,state.items,actor,speaker)===confirmedSupplement.alias){
              try{
                const alias=confirmedSupplement.alias;
                await aliasDb().set(supplementAliasKey(actor,alias),{actor,id:item.id,name:item.name,alias},{ttl:SUPPLEMENT_ALIAS_TTL});
              }catch{console.warn('RUDI_ALICE_SUPPLEMENT_ALIAS_WRITE');}
            }
            reports.push(item.name+(result.duplicate?' уже отмечен у ':' отмечен у ')+who+'.');
            seen.add(item.id);
          }catch(e){
            if(['supplement-not-found','supplement-course-inactive'].includes(String(e?.message))){undoBarrier=true;reports.push('Препарат или статус изменился. Прием не отметил: '+item.name+'.');}
            else{console.error('RUDI_ALICE_SUPPLEMENT_ERROR',String(e?.message||'unknown').slice(0,120));reports.push('Не удалось сохранить отметку: '+item.name+'.');}
          }
        }
      }
      target=remaining.shift()||'';
      slot=undefined;
    }
    return finish(reports.join(' ')||'Отметки не изменились.');
  }catch(e){
    console.error('RUDI_ALICE_SUPPLEMENT_ERROR',String(e?.message||'unknown').slice(0,120));
    return finish([...reports,'Не удалось сохранить отметку. Попробуй еще раз.'].join(' '));
  }
}

function splitCommands(raw){
  const value=String(raw||'').trim();
  if(!value)return [];
  if(/^(?:добавь|добавить|запиши|записать|сохрани)\s+в\s+общие\s+заметки(?:\s|$)/iu.test(value)||/^(?:оставь|оставить|напиши|запиши)\s+(?:послание|сообщение)(?:\s|$)/iu.test(value))return [value];
  const normalized=value.replace(/(?:\s*[,;]\s*|\s+(?:и затем|а затем|а потом|затем|потом|и|плюс)\s+)(?:скажи|расскажи|спроси)\s*,?\s*(?=(?:сколько|когда|кто|где|какие|что|у кого)(?:\s|$))/giu,'; ');
  // Only an explicit new command can split a chain; ordinary product lists,
  // supplement names and the toilet answer "писала и какала" stay intact.
  const start='(?:внеси|вычеркни|зафиксируй|оставь|оставить|напиши|отметь|отметить|добавь|добавить|купи|запиши|записать|удали|убери|начни|заверши|прочитай|покажи|сколько|когда|кто|где|какие|что (?:нужно )?купить|скажи|расскажи|(?:рустам|диана) (?:сегодня|завтра|послезавтра|работает|отдыхает)|я (?:погулял[а]?|вынес[ла]?|приготовил[а]?|принял[а]?|выпил[а]?))';
  const sep=new RegExp('(?:\\s*[,;.!?]\\s*|\\s+(?:и затем|а затем|а потом|затем|потом|и|плюс)\\s+)(?='+start+'(?:\\s|$))','iu');
  if(/^(?:добавь|добавить|запиши|записать|сохрани)\s+в\s+общие\s+заметки(?:\s|$)/iu.test(value))return [value];
  const parts=normalized.split(sep).map(x=>x.trim().replace(/^(?:скажи|расскажи|спроси)\s*,?\s*/iu,'')).filter(Boolean);
  return parts;
}
function chainKnown(raw,now){
  const t=norm(canonicalSpeech(raw));
  if(!t||raw.length>240)return false;
  return !!(introActor(t)||Extra.intent(norm(canonicalSpeech(raw)))||fastingCommand(t)||workIntent(t,now)||walkIntent(t)||commandOf(t)||taskIntent(t,raw)||/^(?:добавь|добавить|купи|купить|удали|убери|что купить|что нужно купить|что в списке|покажи список|прочитай список|назови список)(?: |$)/u.test(t));
}
function queuedCommands(value){
  return Array.isArray(value)&&value.length<=3&&value.every(x=>typeof x==='string'&&x.length>0&&x.length<=240)?value.slice():[];
}
function blocksQueue(p){return !!p&&p.phase!=='work_context';}
async function handleAliceSupplement(req,options={}){
  if(req.body?.request?.type!=='SimpleUtterance')return null;
  let raw=String(req.body.request.original_utterance||req.body.request.command||'').trim();
  // Some Alice requests retain the spoken wake word and comma in the raw text.
  const unprefixedWalk=raw.replace(/^(?:алиса|руди)[, ]+\s*/iu,'');
  if(unprefixedWalk!==raw&&walkIntent(norm(unprefixedWalk)))raw=unprefixedWalk;
  const now=options.now??Date.now(),key=sessionKey(req),number=req.body?.session?.message_id;
  if(!raw){
    if(req.body?.session?.new!==true)return null;
    if(!secure(req,options.env||process.env))return reply(req,'Эта команда пока недоступна на этом устройстве.',null);
    const pending={phase:'speaker_intro',actor:'',target:''},response=reply(req,'Я здесь. Кто говорит и что сделать?',pending);
    if(key){const cache=options.dialogCache||createStrictRuntimeCache({namespace:'rudi-alice-dialog-v1',timeoutMs:850});try{await cache.set(key,{pending,speaker:'',lastQuery:null,lastAction:null,queue:[],messageId:number,response},{ttl:TTL});}catch(e){console.warn('RUDI_ALICE_INTRO_WRITE',String(e?.message||'error').slice(0,100));}}
    return response;
  }
  if(!secure(req,options.env||process.env))return reply(req,'Эта команда пока недоступна на этом устройстве.',null);
  if(!key||!Number.isSafeInteger(number)||number<0)return reply(req,'Не удалось определить голосовой сеанс. Запусти Руди заново.',null);
  const cache=options.dialogCache||createStrictRuntimeCache({namespace:'rudi-alice-dialog-v1',timeoutMs:850});
  let state=null,dirty=false;
  if(req.body.session.new!==true){
    try{state=await cache.get(key)}catch(e){console.warn('RUDI_ALICE_DIALOG_READ',String(e?.message||'error').slice(0,100))}
    if(state?.messageId===number&&state.response)return state.response;
  }
  const client=req.body.session.new===true?{}:(req.body?.state?.session||{});
  if(!state){const pending=validPending(client.rudiSupplement);state={pending:pending?.phase==='extra_confirm'||pending?.phase==='supplement_confirm'||pending?.supplementPin?{phase:'speaker_intro',actor:'',target:''}:pending,speaker:isActor(client.rudiSpeaker)?client.rudiSpeaker:'',lastQuery:queryContext(client.rudiQuery)};}
  // A name plus an instruction is a single turn only while identifying the speaker.
  if(validPending(state.pending)?.phase==='speaker_intro'){
    const match=canonicalSpeech(raw).match(/^(?:(?:это я|это|я|говорит|с тобой говорит)\s+)?(рустам|rustam|диана|diana)(?=$|[\s,.:;!?—–-])[\s,.:;!?—–-]*(.*)$/isu);
    const command=match?.[2]?.trim().replace(/^и\s+/iu,'').trim();
    if(command&&norm(command)&&! /^(?:или|и)\s+(?:рустам|rustam|диана|diana)(?:\s|$)/iu.test(match[2].trim())&&!/^(?:рустам|rustam|диана|diana)$/iu.test(norm(command))){
      state={...state,speaker:actorOf(match[1]),pending:null,confirmation:null,aiProposal:null,queue:[],lastQuery:null,lastAction:null,undoStack:[],undoBarrier:false};
      raw=command;dirty=true;
    }
  }
  const helpPending=validPending(state.pending);
  const helpDictation=helpPending?.phase==='extra_input'&&['note-add','message-add'].includes(helpPending.extra?.op);
  if(!helpDictation&&speakerQuestion(raw)){
    const response=reply(req,isActor(state.speaker)?'Сейчас говорю с '+(state.speaker==='Рустам'?'Рустамом':'Дианой')+'.':'Пока не знаю. Кто со мной говорит?',helpPending||(!isActor(state.speaker)?{phase:'speaker_intro',actor:'',target:''}:null));
    if(isActor(state.speaker))response.session_state.rudiSpeaker=state.speaker;
    if(queryContext(state.lastQuery))response.session_state.rudiQuery=state.lastQuery;
    if(helpPending?.phase==='extra_confirm'||helpPending?.phase==='supplement_confirm'||helpPending?.supplementPin)response.session_state.rudiSupplement={phase:'speaker_intro',actor:'',target:''};
    try{await cache.set(key,{...state,messageId:number,response},{ttl:TTL});}catch{}
    return response;
  }
  const switchTo=speakerSwitch(raw,state.speaker,helpDictation);
  if(switchTo){
    const interrupted=Boolean(state.aiProposal||state.confirmation||blocksQueue(helpPending)&&helpPending.phase!=='speaker_intro'||queuedCommands(state.queue).length);
    const changed=state.speaker!==switchTo;
    const response=reply(req,(interrupted?'Предыдущую незавершенную команду отменил. ':'')+'Запомнил тебя, '+switchTo+'. Что хочешь сделать или узнать?',null);
    response.session_state.rudiSpeaker=switchTo;
    const switched={...state,speaker:switchTo,pending:null,confirmation:null,aiProposal:null,queue:[],lastQuery:null,
      lastAction:changed?null:state.lastAction,undoStack:changed?[]:actionStack(state),undoBarrier:changed||interrupted?true:Boolean(state.undoBarrier),
      messageId:number,response};
    try{await cache.set(key,switched,{ttl:TTL});}
    catch(e){console.warn('RUDI_ALICE_SWITCH_WRITE',String(e?.message||'error').slice(0,100));return reply(req,'Не удалось переключить собеседника. Повтори команду смены профиля. Не подтверждай предыдущую операцию.',null);}
    return response;
  }
  if(!helpDictation&&capabilitiesQuestion(raw)){
    let tail='';
    if(state.aiProposal||state.confirmation||['voice_confirm','extra_confirm','supplement_confirm'].includes(helpPending?.phase))tail=' Незавершенную операцию не менял. Ответь да или нет.';
    else if(helpPending?.phase==='speaker_intro'||!isActor(state.speaker))tail=' Для личных команд представься.';
    else if(blocksQueue(helpPending))tail=' Можешь продолжить предыдущую команду или сказать отмена.';
    const response=reply(req,CAPABILITIES+tail,helpPending);
    if(helpPending?.phase==='extra_confirm'||helpPending?.phase==='supplement_confirm'||helpPending?.supplementPin)response.session_state.rudiSupplement={phase:'speaker_intro',actor:'',target:''};
    if(isActor(state.speaker))response.session_state.rudiSpeaker=state.speaker;
    if(queryContext(state.lastQuery))response.session_state.rudiQuery=state.lastQuery;
    try{await cache.set(key,{...state,messageId:number,response},{ttl:TTL})}catch(e){console.warn('RUDI_ALICE_DIALOG_WRITE',String(e?.message||'error').slice(0,100))}
    return response;
  }
  let aiApproved=false,aiAttempted=false,approvedAlias=null;
  if(state.aiProposal){
    const proposal=state.aiProposal,t=norm(raw);
    state={...state,aiProposal:null};dirty=true;
    const valid=proposal.actor===state.speaker&&Number.isFinite(proposal.at)&&now>=proposal.at&&now-proposal.at<=120000?VoiceAI.renderIntent(proposal.data,state.speaker):null;
    if(!yesAnswer(t)&&!noAnswer(t)&&valid?.write&&!introActor(t)&&!chainKnown(raw,now)){
      const response=reply(req,'Скажи да или нет, чтобы подтвердить: '+valid.command+'.',null);
      response.session_state.rudiSpeaker=state.speaker;
      try{await cache.set(key,{...state,aiProposal:proposal,messageId:number,response},{ttl:TTL});}catch{}
      return response;
    }
    if(yesAnswer(t)||noAnswer(t)){
      if(yesAnswer(t)&&valid?.write){
        raw=valid.command;aiApproved=true;
        const aliases=Array.isArray(state.aiAliases)?state.aiAliases.slice(-7):[];
        state.aiAliases=[...aliases,{actor:state.speaker,phrase:proposal.phrase,data:proposal.data}];
        const alias=aliasKey(state.speaker,proposal.phrase,proposal.data),clean=cleanAlias(proposal.data,state.speaker);
        if(alias&&clean)approvedAlias={key:alias,actor:state.speaker,data:clean};
      }else{
        const response=reply(req,noAnswer(t)?'Отменил. Ничего не изменил.':'Подтверждение устарело. Повтори просьбу.',null);
        if(isActor(state.speaker))response.session_state.rudiSpeaker=state.speaker;
        try{await cache.set(key,{...state,pending:null,queue:[],messageId:number,response},{ttl:TTL});}catch{}
        return response;
      }
    }
  }
  const existing=validPending(state.pending),cancel=/^(?:отмена|отмени|не надо|забудь|стоп)$/u.test(norm(raw))||(['voice_confirm','extra_confirm','supplement_confirm'].includes(existing?.phase)&&noAnswer(norm(raw)));
  let queue=cancel?[]:queuedCommands(state.queue);
  const dictating=existing?.phase==='extra_input'&&['note-add','message-add'].includes(existing.extra?.op);
  const wholeGuard=(!existing||existing.phase==='work_context')?nonActionSpeech(norm(raw),raw):'';
  const pieces=dictating||blocksQueue(existing)||wholeGuard?[raw]:splitCommands(raw).map(canonicalSpeech);
  if(pieces.length>4||pieces.some(x=>x.length>240))return reply(req,'За один раз можно дать до четырех коротких команд.',existing);
  if(pieces.length>1&&(!secure(req,options.env||process.env)||!pieces.every(x=>chainKnown(x,now))))return reply(req,'Не разобрал цепочку. Скажи команды по одной.',existing);
  if(pieces.length>1)queue=pieces.slice(1);
  const bridge={get:async()=>state,set:async(_key,value)=>{state={...state,...value};dirty=true;},delete:async()=>{state={...state,pending:null};dirty=true;}};
  let next=pieces[0]||raw,reports=[],result=null,step=0;
  while(next&&step<4){
    const subReq={...req,body:{...req.body,session:{...req.body.session,new:false,message_id:number*16+step+1},request:{...req.body.request,command:next,original_utterance:next},state:{...req.body.state,session:{rudiSupplement:state.pending,rudiSpeaker:state.speaker,rudiQuery:state.lastQuery}}}};
    // Do not mistake the outer request's replay marker for a subcommand.
    state={...state,messageId:null,response:null};
    let answer=null;result=null;
    if(state.confirmation||state.pending?.phase==='voice_confirm'){
      const confirmation=state.confirmation,t=norm(next);
      if(!confirmation||!isActor(state.speaker)||confirmation.actor!==state.speaker){result=reply(req,'Подтверждение устарело. Повтори команду.',null);state={...state,pending:null,confirmation:null};queue=[];}
      else if(noAnswer(t)){result=reply(req,'Отменил.',null);state={...state,pending:null,confirmation:null};queue=[];}
      else if(!yesAnswer(t)){result=reply(req,'Скажи да или нет.',state.pending);}
      else{answer=await options.shoppingAction?.(subReq,{confirmed:true,confirmation,actor:state.speaker,now});state={...state,pending:null,confirmation:null};}
      dirty=true;
    }else{
      result=await handleSingle(subReq,{...options,now,dialogCache:bridge});
      if(!result&&options.shoppingAction){
        if(!isActor(state.speaker)){result=reply(req,'Кто со мной говорит?',{phase:'speaker_intro',actor:'',target:''});state={...state,pending:{phase:'speaker_intro',actor:'',target:''}};dirty=true;queue=[];}
        else answer=await options.shoppingAction(subReq,{chain:pieces.length>1||queue.length>0||step>0,actor:state.speaker,lastAction:actionStack(state).at(-1)||null,now});
      }
    }
    const unrecognized=!result||String(result.response?.text||'').startsWith('Не понял вопрос. Скажи дату');
    if(!answer&&unrecognized&&!aiApproved&&!aiAttempted&&options.shoppingAction&&isActor(state.speaker)&&(!existing||existing.phase==='work_context')&&!state.confirmation&&pieces.length===1&&step===0&&!yesAnswer(norm(next))&&!noAnswer(norm(next))){
      aiAttempted=true;
      const phrase=norm(next);
      const learned=Array.isArray(state.aiAliases)?state.aiAliases.findLast(a=>a.actor===state.speaker&&a.phrase===phrase):null;
      const cached=learned&&VoiceAI.renderIntent(learned.data,state.speaker);
      let found=cached?{data:learned.data,intent:cached}:null;
      if(!found){
        const alias=aliasKey(state.speaker,phrase);
        if(alias){try{const saved=await voiceAliasStore(options)?.get(alias);if(saved?.actor===state.speaker&&aliasKey(state.speaker,phrase,saved.data)===alias){const intent=VoiceAI.renderIntent(saved.data,state.speaker);if(intent?.write)found={data:saved.data,intent};}}catch{}}
      }
      if(!found){
        try{found=await (options.aiClassify||VoiceAI.classify)(next,{speaker:state.speaker,context:state.lastQuery?{op:state.lastQuery.op,actor:state.lastQuery.actor}:existing?.phase==='work_context'?{op:'work',actor:existing.actor,day:existing.work?.day,mode:existing.work?.mode}:null,env:options.env||process.env});}catch{}
      }
      const intent=found&&VoiceAI.renderIntent(found.data,state.speaker);
      if(intent&&intent.write){
        state={...state,pending:null,aiProposal:{actor:state.speaker,data:found.data,phrase,at:now}};dirty=true;queue=[];
        result=reply(req,''+intent.command+'? Скажи да или нет.',null);
      }else if(intent&&!intent.write&&chainKnown(intent.command,now)){
        const rewritten={...subReq,body:{...subReq.body,request:{...subReq.body.request,command:intent.command,original_utterance:intent.command}}};
        state={...state,pending:null};dirty=true;
        result=await handleSingle(rewritten,{...options,now,dialogCache:bridge});
        if(!result&&intent.op==='shopping_list')answer=await options.shoppingAction(rewritten,{actor:state.speaker,lastAction:actionStack(state).at(-1)||null,now});
      }
    }
    if(answer){
      result=answer.response||answer;
      const stack=actionStack(state),action=answer.mutation?(answer.undo||{type:'unsupported',actor:state.speaker}):null;
      const nextStack=action?[...stack,action].slice(-MAX_UNDO):stack;
      state={...state,pending:answer.confirmation?{phase:'voice_confirm',actor:state.speaker,target:''}:null,confirmation:answer.confirmation||null,lastQuery:null,lastAction:nextStack.at(-1)||null,undoStack:nextStack,undoBarrier:answer.mutation?false:answer.noChange?true:state.undoBarrier};
      dirty=true;
    }
    if(!result){
      if(!reports.length&&!dirty&&!queue.length&&!options.shoppingAction)return null;
      result=reply(req,'Не понял просьбу. Скажи иначе. Ничего не изменил.',null);queue=[];state={...state,pending:null};dirty=true;
    }
    reports.push(result.response?.text||'');
    step++;
    if(cancel){queue=[];break;}
    if(state.pending?.phase==='supplement_confirm'){queue=[];break;}
    if(blocksQueue(state.pending)||!queue.length)break;
    next=queue.shift();
  }
  // Learn only after explicit confirmation and a recognized execution path.
  // Never let an unavailable cache delay or invalidate the command itself.
  if(approvedAlias&&state.speaker===approvedAlias.actor&&reports.length&& !/не удалось|не смог|не нашел|не нашёл|не уверен|ничего не изменил|нет действия|не распознать/iu.test(reports.join(' '))){
    try{await voiceAliasStore(options)?.set(approvedAlias.key,{actor:approvedAlias.actor,data:approvedAlias.data},{ttl:VOICE_ALIAS_TTL});}catch{}
  }
  const pending=validPending(state.pending);
  const combined=reply(req,reports.filter(Boolean).join(' ')+(queue.length&&blocksQueue(pending)?' После уточнения продолжу остальные команды.':''),pending);
  if(pending?.phase==='extra_confirm'||pending?.phase==='supplement_confirm'||pending?.supplementPin)combined.session_state.rudiSupplement={phase:'speaker_intro',actor:'',target:''};
  if(isActor(state.speaker))combined.session_state.rudiSpeaker=state.speaker;
  if(queryContext(state.lastQuery))combined.session_state.rudiQuery=state.lastQuery;
  try{await cache.set(key,{...state,pending,queue,messageId:number,response:combined},{ttl:TTL})}catch(e){console.warn('RUDI_ALICE_DIALOG_WRITE',String(e?.message||'error').slice(0,100))}
  return combined;
}

module.exports={handleAliceSupplement,splitCommands,partnerFollowup,introActor,commandOf,actorOf,targetOf,matchItems,slotOf,splitTargets,sessionKey,fastingCommand,walkIntent,toiletAnswer,nonActionSpeech,canonicalSpeech,capabilitiesQuestion,supplementSuggestions,learnableSupplementAlias,speakerSwitch,speakerQuestion,contextualSubject,aliasKey};
