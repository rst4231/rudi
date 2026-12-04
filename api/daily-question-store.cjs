const { createStrictRuntimeCache } = require('./strict-runtime-cache.cjs');
const { generateDailyQuestion, renderQuestionForActor } = require('./daily-question-ai.cjs');
const { reserveDailyQuestion } = require('./daily-question-reserve.cjs');

const NAMESPACE='rudi-daily-question-v1';
const HISTORY_NAMESPACE='rudi-daily-question-history-v1';
const DAY_TTL_SECONDS=60*60*24*30; // Keep offline answers for delayed sync.
const HISTORY_TTL_SECONDS=60*60*24*3650;
const HISTORY_KEY='question-history';
const MAX_HISTORY=1500;
const GENERATION_LOCK_TTL_SECONDS=90;
const GENERATION_WAIT_ATTEMPTS=80;
const GENERATION_WAIT_MS=250;
const ACTORS=['Рустам','Диана'];
const ACTIVE_KEY='active-question-v1';
let mutationTail=Promise.resolve();

function cacheOf(options={}){
  return options.dailyQuestionCache||options.cache||createStrictRuntimeCache({
    namespace:NAMESPACE,
    ...(options.cacheOptions||{}),
  });
}
function historyCacheOf(options={}){
  return options.dailyQuestionHistoryCache||createStrictRuntimeCache({
    namespace:HISTORY_NAMESPACE,
    ...(options.cacheOptions||{}),
  });
}
function dateKey(value=Date.now()){
  const date=new Date(value);
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);
  const map=Object.fromEntries(parts.map(part=>[part.type,part.value]));
  return map.year+'-'+map.month+'-'+map.day;
}
function shiftDateKey(key,days){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(key||''))) return '';
  const date=new Date(String(key)+'T12:00:00Z');
  date.setUTCDate(date.getUTCDate()+Number(days||0));
  return date.toISOString().slice(0,10);
}
function weekStart(key){
  const date=new Date(key+'T12:00:00Z');
  return shiftDateKey(key,-((date.getUTCDay()+6)%7));
}
function rowKey(date){return 'day:'+date}
function cleanAnswer(value){
  const text=String(value||'').replace(/\r\n?/g,'\n').trim();
  if(!text) throw new Error('daily-question-answer-empty');
  if(text.length>1000) throw new Error('daily-question-answer-too-long');
  return text;
}
function normalizeAnswer(value){
  const text=String(value?.text||'').trim();
  return text?{text:text.slice(0,1000),answeredAt:String(value?.answeredAt||'')}:null;
}
function normalizeRow(value,date){
  const source=value&&typeof value==='object'&&!Array.isArray(value)?value:{};
  const question=String(source?.question?.text||'').trim().slice(0,220);
  return {
    date:String(date||source.date||''),
    question:question?{
      id:String(source.question?.id||'').trim(),
      text:question,
      theme:String(source.question?.theme||'').trim().slice(0,60),
      createdAt:String(source.question?.createdAt||''),
      model:String(source.question?.model||''),
      provider:String(source.question?.provider||''),
    }:null,
    answers:{
      'Рустам':normalizeAnswer(source?.answers?.['Рустам']),
      'Диана':normalizeAnswer(source?.answers?.['Диана']),
    },
  };
}
function normalizeHistory(value){
  const rows=Array.isArray(value?.items)?value.items:Array.isArray(value)?value:[];
  const seen=new Set();
  return rows.map(row=>({
    date:String(row?.date||''),
    question:String(row?.question||'').replace(/\s+/g,' ').trim().slice(0,220),
    theme:String(row?.theme||'').trim().slice(0,60),
  })).filter(row=>{
    const key=row.question.toLocaleLowerCase('ru-RU').replace(/ё/g,'е');
    if(!key||seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0,MAX_HISTORY);
}
function questionView(row,actor){
  if(!ACTORS.includes(actor)) throw new Error('daily-question-actor-invalid');
  const normalized=normalizeRow(row,row?.date);
  const partner=actor==='Рустам'?'Диана':'Рустам';
  const mine=normalized.answers[actor];
  const partnerAnswer=normalized.answers[partner];
  const revealed=Boolean(mine&&partnerAnswer);
  return {
    date:normalized.date,
    question:normalized.question?{...normalized.question,text:renderQuestionForActor(normalized.question.text,actor)}:null,
    actor,
    partner,
    mineAnswered:Boolean(mine),
    partnerAnswered:Boolean(partnerAnswer),
    revealed,
    answers:revealed?{
      'Рустам':normalized.answers['Рустам'],
      'Диана':normalized.answers['Диана'],
    }:null,
  };
}
function enqueue(task){
  const run=mutationTail.then(task,task);
  mutationTail=run.catch(()=>{});
  return run;
}
function sleep(ms){return new Promise(resolve=>setTimeout(resolve,ms))}
async function waitForDailyQuestion(cache,date,options={}){
  const attempts=Math.max(1,Number(options.generationWaitAttempts||GENERATION_WAIT_ATTEMPTS));
  const delayMs=Math.max(0,Number(options.generationWaitMs??GENERATION_WAIT_MS));
  for(let attempt=0;attempt<attempts;attempt+=1){
    const row=normalizeRow(await cache.get(rowKey(date)).catch(()=>null),date);
    if(row.question?.text)return row;
    const pointer=await cache.get(ACTIVE_KEY).catch(()=>null);
    if(pointer?.date&&weekStart(pointer.date)===weekStart(date)){
      const shared=normalizeRow(await cache.get(rowKey(pointer.date)).catch(()=>null),pointer.date);
      if(shared.question?.text)return shared;
    }
    if(attempt+1<attempts)await sleep(delayMs);
  }
  return null;
}
function canRotate(row,today){
 if(!ACTORS.every(actor=>row.answers[actor]))return false;
 const completed=ACTORS.map(actor=>row.answers[actor].answeredAt).filter(value=>Number.isFinite(Date.parse(value))).map(value=>dateKey(value)).sort().at(-1);
 return Boolean(completed&&weekStart(completed)<weekStart(today));
}
async function currentQuestion(cache,today,options){
 const pointer=await cache.get(ACTIVE_KEY);
 if(pointer?.date){const row=normalizeRow(await cache.get(rowKey(pointer.date)),pointer.date);if(!row.question)throw Error('daily-question-missing');return {row,pinned:true};}
 const existing=normalizeRow(await cache.get(rowKey(today)),today);if(existing.question)return {row:existing,pinned:false};
 const history=normalizeHistory(await historyCacheOf(options).get(HISTORY_KEY));
 for(const date of [...new Set(history.map(item=>item.date).filter(date=>date<=today))].sort().reverse()){
  const row=normalizeRow(await cache.get(rowKey(date)),date);if(row.question)return {row,pinned:false};
 }
 return {row:null,pinned:false};
}
async function pinCurrent(cache,row){
 await cache.set(rowKey(row.date),row,{ttl:HISTORY_TTL_SECONDS,tags:['rudi-daily-question'],name:rowKey(row.date)});
 await cache.set(ACTIVE_KEY,{date:row.date},{ttl:HISTORY_TTL_SECONDS,tags:['rudi-daily-question'],name:ACTIVE_KEY});return row;
}
async function ensureDailyQuestion(options={}){
  return enqueue(async()=>{
    const now=Number(options.now||Date.now());
    const date=dateKey(now);
    const cache=cacheOf(options);
    const active=await currentQuestion(cache,date,options);
    if(active.row&&!canRotate(active.row,date))return active.pinned?active.row:pinCurrent(cache,active.row);
    const existing=normalizeRow(await cache.get(rowKey(date)),date);
    if(existing.question?.text)return pinCurrent(cache,existing);

    const lockKey='generation-lock:'+weekStart(date);
    if(typeof cache.setIfAbsent==='function'){
      const acquired=await cache.setIfAbsent(lockKey,{
        date,
        createdAt:new Date(now).toISOString(),
      },{
        ttl:GENERATION_LOCK_TTL_SECONDS,
        tags:['rudi-daily-question-lock'],
        name:lockKey,
      });
      if(!acquired){
        const generatedElsewhere=await waitForDailyQuestion(cache,date,options);
        if(generatedElsewhere?.question?.text)return pinCurrent(cache,generatedElsewhere);
        throw new Error('daily-question-generation-busy');
      }
    }

    const afterLock=normalizeRow(await cache.get(rowKey(date)).catch(()=>null),date);
    if(afterLock.question?.text)return pinCurrent(cache,afterLock);

    const historyCache=historyCacheOf(options);
    const history=normalizeHistory(await historyCache.get(HISTORY_KEY).catch(()=>null));
    let generated;
    try{
      generated=await (options.generateQuestion||generateDailyQuestion)(history,{
        env:options.env||process.env,
        fetch:options.fetch||global.fetch,
        apiKey:options.apiKey,
        timeoutMs:options.timeoutMs,
      });
    }catch(error){
      if(!/^(?:daily-question-ai-[a-z-]+|groq-api-key-missing)$/.test(String(error?.message)))throw error;
      console.warn('RUDI_DAILY_QUESTION_RESERVE',{date,error:error.message,providerStatus:error?.providerStatus||null,providerCode:error?.providerCode||''});
      generated=reserveDailyQuestion(history,date);
    }

    const concurrent=normalizeRow(await cache.get(rowKey(date)).catch(()=>null),date);
    if(concurrent.question?.text)return pinCurrent(cache,concurrent);

    const createdAt=new Date(now).toISOString();
    const row=normalizeRow({
      date,
      question:{
        id:'dq-'+date,
        text:generated.question,
        theme:generated.theme,
        createdAt,
        model:generated.model,
        provider:generated.provider,
      },
      answers:{},
    },date);

    await cache.set(rowKey(date),row,{
      ttl:HISTORY_TTL_SECONDS,
      tags:['rudi-daily-question'],
      name:rowKey(date),
    });
    await historyCache.set(HISTORY_KEY,{
      items:normalizeHistory({items:[{date,question:row.question.text,theme:row.question.theme},...history]}),
      updatedAt:createdAt,
    },{
      ttl:HISTORY_TTL_SECONDS,
      tags:['rudi-daily-question-history'],
      name:HISTORY_KEY,
    });

    // Do not delete previous-day questions: offline answers can arrive later.
    return pinCurrent(cache,row);
  });
}
// Home bootstrap must never wait for on-demand AI question generation.
// The regular daily-question "get" endpoint still generates missing questions.
async function readDailyQuestionCached(actor,options={}){
  const date=dateKey(Number(options.now||Date.now()));
  const {row}=await currentQuestion(cacheOf(options),date,options);
  return row?.question?.text&&!canRotate(row,date)?questionView(row,actor):null;
}
async function readDailyQuestion(actor,options={}){
  const row=await ensureDailyQuestion(options);
  return questionView(row,actor);
}
async function answerDailyQuestion(actor,value,options={}){
  if(!ACTORS.includes(actor)) throw new Error('daily-question-actor-invalid');
  const answer=cleanAnswer(value);
  const now=Number(options.now||Date.now());
  const today=dateKey(now);
  const current=await ensureDailyQuestion(options);
  const expectedDate=String(options.expectedDate||current.date);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(expectedDate)||expectedDate>today)
    throw new Error('daily-question-date-invalid');
  if(expectedDate!==current.date&&Math.abs(Date.parse(today+'T12:00:00Z')-Date.parse(expectedDate+'T12:00:00Z'))>30*86400000)
    throw new Error('daily-question-date-expired');
  return enqueue(async()=>{
    const date=expectedDate;
    const cache=cacheOf(options);
    const row=normalizeRow(await cache.get(rowKey(date)).catch(()=>null),date);
    if(!row.question?.text) throw new Error('daily-question-missing');
    if(options.expectedQuestionId&&String(options.expectedQuestionId)!==row.question.id)
      throw new Error('daily-question-id-mismatch');
    if(row.answers[actor]){
      if(options.offlineOperationId&&row.answers[actor].text===answer)
        return {...questionView(row,actor),alreadyAnswered:true};
      throw new Error('daily-question-already-answered');
    }
    row.answers[actor]={text:answer,answeredAt:new Date(now).toISOString()};
    await cache.set(rowKey(date),row,{
      ttl:HISTORY_TTL_SECONDS,
      tags:['rudi-daily-question'],
      name:rowKey(date),
    });
    return questionView(row,actor);
  });
}
function resetMutationQueueForTests(){mutationTail=Promise.resolve()}
module.exports={
  NAMESPACE,HISTORY_NAMESPACE,DAY_TTL_SECONDS,HISTORY_TTL_SECONDS,HISTORY_KEY,MAX_HISTORY,
  dateKey,shiftDateKey,weekStart,normalizeRow,normalizeHistory,questionView,
  ensureDailyQuestion,readDailyQuestion,readDailyQuestionCached,answerDailyQuestion,resetMutationQueueForTests,
};

