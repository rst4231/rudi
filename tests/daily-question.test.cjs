const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');

const {generateDailyQuestion,similarQuestion}=require('../api/daily-question-ai.cjs');
const {
  dateKey,readDailyQuestion,answerDailyQuestion,resetMutationQueueForTests,
}=require('../api/daily-question-store.cjs');

function memoryCache(){
  const map=new Map();
  return {
    map,
    async get(key){return map.has(key)?map.get(key):null},
    async set(key,value){map.set(key,value);return true},
    async delete(key){map.delete(key);return true},
  };
}
function groqResponse(question,theme='лёгкий'){
  return {
    ok:true,status:200,
    async json(){return {choices:[{message:{content:JSON.stringify({question,theme})}}]}}
  };
}

test('semantic anti-repeat catches close paraphrases',()=>{
  assert.equal(
    similarQuestion(
      'Какое необычное место ты мечтаешь исследовать вместе со мной?',
      'Какое необычное место вы мечтаете однажды исследовать вместе?'
    ),
    true
  );
  assert.equal(
    similarQuestion(
      'Какой совместный проект вы бы начали, если бы появился свободный выходной?',
      'Если бы у вас был дополнительный выходной день только для совместных проектов, что бы вы сделали?'
    ),
    true
  );
});

test('Groq daily question retries semantic/exact repeats',async()=>{
  let calls=0;
  const history=[{question:'Куда вы больше всего хотите съездить вдвоём в следующем году?'}];
  const result=await generateDailyQuestion(history,{
    apiKey:'x',
    fetch:async()=>{
      calls++;
      return calls===1
        ?groqResponse('Куда вы больше всего хотите съездить вдвоём в следующем году?','путешествия')
        :groqResponse('Какое новое блюдо вы бы с удовольствием попробовали вместе на этой неделе?','еда');
    },
  });
  assert.equal(calls,2);
  assert.equal(result.question,'Какое новое блюдо вы бы с удовольствием попробовали вместе на этой неделе?');
  assert.equal(similarQuestion(result.question,history[0].question),false);
});

test('answers stay hidden until both answer and reset with next daily question',async()=>{
  resetMutationQueueForTests();
  const cache=memoryCache();
  let generated=0;
  const generator=async()=>({
    question:++generated===1?'Какое новое место вы хотели бы открыть вместе?':'Какой уютный вечер вы бы устроили друг другу?',
    theme:'планы',model:'test',provider:'test',
  });
  const day1=Date.parse('2026-09-26T12:00:00Z');
  const day2=Date.parse('2026-09-28T12:00:00Z');
  const common={dailyQuestionCache:cache,generateQuestion:generator};

  const initial=await readDailyQuestion('Рустам',{...common,now:day1});
  assert.equal(initial.mineAnswered,false);
  assert.equal(initial.partnerAnswered,false);
  assert.equal(initial.answers,null);

  const rustam=await answerDailyQuestion('Рустам','Поехать в Выборг.',{...common,now:day1});
  assert.equal(rustam.mineAnswered,true);
  assert.equal(rustam.partnerAnswered,false);
  assert.equal(rustam.answers,null);

  const dianaBefore=await readDailyQuestion('Диана',{...common,now:day1});
  assert.equal(dianaBefore.mineAnswered,false);
  assert.equal(dianaBefore.partnerAnswered,true);
  assert.equal(dianaBefore.answers,null);

  const together=await answerDailyQuestion('Диана','Съездить в Кронштадт.',{...common,now:day1});
  assert.equal(together.revealed,true);
  assert.equal(together.answers['Рустам'].text,'Поехать в Выборг.');
  assert.equal(together.answers['Диана'].text,'Съездить в Кронштадт.');

  const next=await readDailyQuestion('Рустам',{...common,now:day2});
  assert.notEqual(next.question.text,initial.question.text);
  assert.equal(next.mineAnswered,false);
  assert.equal(next.partnerAnswered,false);
  assert.equal(next.answers,null);
  assert.ok(await cache.get('day:'+dateKey(day1)),'previous day answers remain until delayed offline sync completes');
});

test('daily question row and history are durable and generation uses a cross-instance lock',()=>{
  const strict=fs.readFileSync(path.join(root,'api','strict-runtime-cache.cjs'),'utf8');
  const store=fs.readFileSync(path.join(root,'api','daily-question-store.cjs'),'utf8');
  assert.match(strict+store,/['"]rudi-daily-question-v1['"]/);
  assert.match(strict+store,/['"]rudi-daily-question-history-v1['"]/);
  assert.match(strict+store,/async setIfAbsent\(/);
  assert.match(store,/generation-lock:/);
  assert.match(store,/cache\.setIfAbsent/);
});

test('answer reward is 0.3 stars with one dedupe key per actor and date',()=>{
  const api=fs.readFileSync(path.join(root,'api','partner-message.js'),'utf8');
  assert.match(api,/awardScoreSafe\(actor,3,/);
  assert.match(api,/score:daily-question:'\+actor\+':'\+view\.date/);
});

test('daily question card is directly after message by default and supports collapse plus drag persistence',()=>{
  const html=fs.readFileSync(path.join(root,'public','index.html'),'utf8');
  const app=fs.readFileSync(path.join(root,'public','app.js'),'utf8');
  const partner=html.indexOf('data-home-tile="partner"');
  const question=html.indexOf('data-home-tile="daily-question"');
  const quick=html.indexOf('data-home-tile="quick-access"');
  assert.ok(partner>=0&&question>partner&&quick>question);
  assert.match(app,/['"]partner['"],['"]daily-question['"]/);
  assert.match(app,/selector:'#dailyQuestionTile',key:'daily-question'/);
  assert.match(app,/function setupDailyQuestionDrag\(\)/);
  assert.match(app,/saveHomeOrder\(\)/);
});


test('daily answer sends partner a Telegram notice without exposing the answer',()=>{
  const api=fs.readFileSync(path.join(root,'api','partner-message.js'),'utf8');
  assert.match(api,/sendDailyQuestionAnswerNotification\(actor,options\)/);
  const start=api.indexOf('function dailyQuestionAnswerNotificationText');
  const end=api.indexOf('async function sendDailyQuestionAnswerNotification',start);
  const helper=api.slice(start,end);
  assert.match(helper,/Сам ответ скрыт/);
  assert.doesNotMatch(helper,/body\.answer|answers\[|\.text/);
});


test('daily question UI clears old answers when a new question is rendered',()=>{
  const app=fs.readFileSync(path.join(root,'public','app.js'),'utf8');
  assert.match(app,/const renderKey=String\(data\?\.date\|\|''\)\+'\|'\+String\(data\?\.question\?\.id\|\|data\?\.question\?\.text\|\|''\)/);
  assert.match(app,/if\(questionChanged\)\{[\s\S]*?rustamAnswer\.textContent='';[\s\S]*?dianaAnswer\.textContent='';[\s\S]*?answers\.hidden=true/);
  assert.match(app,/answers\.hidden=true;\s*rustamAnswer\.textContent='';\s*dianaAnswer\.textContent='';/);
});

test('queued answer is attached to its original question and replay is idempotent',async()=>{
  resetMutationQueueForTests();
  const cache=memoryCache(),history=memoryCache();
  const first=Date.parse('2026-10-14T12:00:00Z');
  const second=Date.parse('2026-10-15T12:00:00Z');
  const common={dailyQuestionCache:cache,dailyQuestionHistoryCache:history,
    generateQuestion:async()=>({question:'Что бы вы сделали вместе?',theme:'планы',model:'test',provider:'test'})};
  const q=await readDailyQuestion('Рустам',{...common,now:first});
  const opts={...common,now:second,expectedDate:q.date,expectedQuestionId:q.question.id,offlineOperationId:'op-1'};
  await readDailyQuestion('Рустам',{...common,now:second});
  const saved=await answerDailyQuestion('Рустам','Всё получится',{...opts});
  assert.equal(saved.date,q.date);
  const retry=await answerDailyQuestion('Рустам','Всё получится',{...opts});
  assert.equal(retry.alreadyAnswered,true);
  await assert.rejects(()=>answerDailyQuestion('Рустам','Другой ответ',{...opts}),/daily-question-already-answered/);
  await assert.rejects(()=>answerDailyQuestion('Диана','Неправильный вопрос',{...opts,expectedQuestionId:'wrong'}),/daily-question-id-mismatch/);
  const other=await answerDailyQuestion('Диана','Сходить в парк',{...opts,offlineOperationId:'op-2'});
  assert.equal(other.revealed,true);
  assert.equal((await readDailyQuestion('Рустам',{...common,now:second})).mineAnswered,true);
});



test('weekly question shares one identity and renders correct Russian gender',async()=>{
 const {renderQuestionForActor,validQuestionTemplate}=require('../api/daily-question-ai.cjs');
 const {weekStart,questionView}=require('../api/daily-question-store.cjs');
 const template='Куда бы ты {хотел} уехать с {ним}?';
 assert.ok(validQuestionTemplate(template));assert.equal(renderQuestionForActor(template,'Рустам'),'Куда бы ты хотел уехать с ней?');assert.equal(renderQuestionForActor(template,'Диана'),'Куда бы ты хотела уехать с ним?');
 assert.equal(validQuestionTemplate('Куда бы ты хотел уехать с ним?'),false);assert.equal(validQuestionTemplate('Куда бы ты {unknown} уехать?'),false);
 const row={date:'2026-12-04',question:{id:'shared',text:template},answers:{}};
 const a=questionView(row,'Рустам'),b=questionView(row,'Диана');assert.equal(a.question.id,b.question.id);assert.notEqual(a.question.text,b.question.text);assert.equal(a.answers,null);
 assert.equal(weekStart('2026-12-06'),'2026-11-30');assert.equal(weekStart('2026-12-07'),'2026-12-07');
});
