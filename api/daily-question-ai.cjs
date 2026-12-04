const QUESTION_FORMS=Object.freeze({
  "хотел": [
    "хотел",
    "хотела"
  ],
  "пригласил": [
    "пригласил",
    "пригласила"
  ],
  "решился": [
    "решился",
    "решилась"
  ],
  "рискнул": [
    "рискнул",
    "рискнула"
  ],
  "провёл": [
    "провёл",
    "провела"
  ],
  "устроил": [
    "устроил",
    "устроила"
  ],
  "предложил": [
    "предложил",
    "предложила"
  ],
  "выбрал": [
    "выбрал",
    "выбрала"
  ],
  "думал": [
    "думал",
    "думала"
  ],
  "сделал": [
    "сделал",
    "сделала"
  ],
  "мечтал": [
    "мечтал",
    "мечтала"
  ],
  "показал": [
    "показал",
    "показала"
  ],
  "попробовал": [
    "попробовал",
    "попробовала"
  ],
  "рассказал": [
    "рассказал",
    "рассказала"
  ],
  "подарил": [
    "подарил",
    "подарила"
  ],
  "заметил": [
    "заметил",
    "заметила"
  ],
  "почувствовал": [
    "почувствовал",
    "почувствовала"
  ],
  "гордился": [
    "гордился",
    "гордилась"
  ],
  "готов": [
    "готов",
    "готова"
  ],
  "рад": [
    "рад",
    "рада"
  ],
  "ним": [
    "ней",
    "ним"
  ],
  "него": [
    "неё",
    "него"
  ],
  "ему": [
    "ей",
    "ему"
  ],
  "он": [
    "она",
    "он"
  ],
  "его": [
    "её",
    "его"
  ]
});
function renderQuestionForActor(value,actor){
  const text=String(value||'');
  return text.replace(/\{([^{}]+)\}/g,(match,key)=>QUESTION_FORMS[key]?.[actor==='Диана'?1:0]||match);
}
function validQuestionTemplate(value){
  const text=String(value||'');
  if(text.length<12||text.length>220||!text.endsWith('?')||/[{}]/.test(text.replace(/\{([^{}]+)\}/g,(m,key)=>QUESTION_FORMS[key]?'':m)))return false;
  const bare=text.replace(/\{[^{}]+\}/g,'');
  // New text must use explicit tokens for personal past tense and third-person references.
  const words=bare.toLocaleLowerCase('ru-RU').match(/[а-яё]+/g)||[];
  const gendered=new Set(Object.values(QUESTION_FORMS).flat());
  if(words.some(word=>gendered.has(word)))return false;
  return true;
}
const DEFAULT_MODEL = 'openai/gpt-oss-20b';

function cleanText(value,max=500){
  return String(value||'').replace(/\s+/g,' ').trim().slice(0,max);
}
function normalized(value){
  return cleanText(value,260).normalize('NFKC').toLocaleLowerCase('ru-RU').replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,' ').replace(/\s+/g,' ').trim();
}
function tokens(value){
  const stop=new Set([
    'что','как','какой','какая','какие','какое','если','для','про','вам','вас','тебе','тебя',
    'сегодня','вместе','друг','друга','больше','хотел','хотела','бы','вы','ты','мы','наш','наша',
    'ваш','ваша','один','одна','это','этот','эта','когда','где','почему','который','которая'
  ]);
  return new Set(normalized(value).split(' ').filter(word=>word.length>2&&!stop.has(word)));
}
function charNgrams(value,size=3){
  const text=' '+normalized(value)+' ';
  const result=new Set();
  for(let i=0;i<=text.length-size;i+=1) result.add(text.slice(i,i+size));
  return result;
}
function jaccard(left,right){
  if(!left.size||!right.size) return 0;
  let overlap=0;
  for(const value of left) if(right.has(value)) overlap+=1;
  return overlap/new Set([...left,...right]).size;
}
function similarQuestion(left,right){
  const a=normalized(left),b=normalized(right);
  if(!a||!b) return false;
  if(a===b) return true;
  if(a.length>24&&b.length>24&&(a.includes(b)||b.includes(a))) return true;

  const ta=tokens(a),tb=tokens(b);
  const tokenScore=jaccard(ta,tb);
  if(tokenScore>=0.45) return true;

  let overlap=0;
  for(const token of ta) if(tb.has(token)) overlap+=1;
  const smaller=Math.min(ta.size,tb.size);
  if(smaller>=3&&overlap/smaller>=0.67) return true;

  const charScore=jaccard(charNgrams(a),charNgrams(b));
  return Math.min(a.length,b.length)>=24&&charScore>=0.52;
}
function parseJsonText(text){
  const raw=String(text||'').trim().replace(/^\s*```(?:json)?\s*/i,'').replace(/\s*```\s*$/i,'').trim();
  if(!raw) throw new Error('daily-question-ai-empty');
  try{return JSON.parse(raw)}catch{throw new Error('daily-question-ai-invalid-json')}
}
function responseText(payload){return String(payload?.choices?.[0]?.message?.content||'').trim()}
function schema(){
  return {
    type:'object',
    properties:{question:{type:'string'},theme:{type:'string'}},
    required:['question','theme'],
    additionalProperties:false,
  };
}
function prompt(history=[],retry=false){
  const source=Array.isArray(history)?history:[];
  const previous=source.map(row=>cleanText(row?.question||row,220)).filter(Boolean).slice(0,300);
  const recentThemes=[...new Set(source.map(row=>cleanText(row?.theme,60)).filter(Boolean).slice(0,5))];
  return [
    'Ты создаёшь «Вопрос недели» для пары Рустама и Дианы в приложении РуДи.',
    'Сгенерируй ровно один новый вопрос на русском языке.',
    'Это не анкета и не упражнение по психологии. Вопрос должен помогать паре узнавать друг друга, обсуждать реальные желания и планы, вспоминать хорошие моменты. Обращайся на ты к одному человеку. Один смысл для обоих.',
    'Чередуй темы: конкретные совместные планы, поездки, свидания, отношения, тёплые воспоминания, забота, мечты, совместные привычки, смешные ситуации, уют дома и будущее. Избегай случайных вопросов про запахи, цвета, вымышленные титулы и бессмысленные метафоры.',
    'Не превращай каждый вопрос в серьёзную психологию. Чередуй лёгкие, тёплые, смешные и более содержательные вопросы.',
    'Не задавай вопросы о сексе, здоровье, политике, деньгах, конфликтах, ревности, травмах или других чувствительных темах.',
    'Не спрашивай то, что требует обязательного правильного ответа или вынуждает критиковать партнёра.',
    'Формулировка — один естественный вопрос, обычно 8–24 слова, заканчивается вопросительным знаком. Не используй вы, мы, я, со мной или наш: вопрос задаёт приложение, а не партнёр.',
    'Используй только следующие маркеры рода: '+Object.keys(QUESTION_FORMS).map(key=>'{'+key+'}').join(', ')+'. Они автоматически склоняются для читающего и его партнёра. Не пиши эти слова без фигурных скобок. Для остальных глаголов используй нейтральное настоящее время или инфинитив, избегай форм прошедшего времени, кратких прилагательных и гендерных местоимений без маркеров.',
    'Пример корректного формата: Куда бы ты {хотел} уехать с {ним} на несколько дней? Другой пример: Какой совместный момент тебе хочется повторить? Не копируй примеры.',
    'Новый вопрос не должен повторять прошлый вопрос ни дословно, ни по смыслу, ни простой перефразировкой.',
    retry?'Предыдущая попытка была слишком похожа на старый вопрос. Смени и тему, и саму идею вопроса.':'',
    recentThemes.length?'Не используй сейчас одну из последних тем: '+recentThemes.join(', ')+'.':'',
    previous.length?'Уже использованные вопросы, которые нельзя повторять ни дословно, ни перефразировкой: '+previous.join(' | '):'',
  ].filter(Boolean).join('\n');
}
async function generateDailyQuestion(history=[],options={}){
  const env=options.env||process.env;
  const apiKey=cleanText(options.apiKey||env.GROQ_API_KEY,500);
  if(!apiKey) throw new Error('groq-api-key-missing');
  const fetchImpl=options.fetch||global.fetch;
  if(typeof fetchImpl!=='function') throw new Error('daily-question-ai-fetch-unavailable');
  let lastError=null;
  const prior=(Array.isArray(history)?history:[])
    .map(row=>({question:cleanText(row?.question||row,220),theme:cleanText(row?.theme,60)}))
    .filter(row=>row.question);
  const recentThemes=new Set(prior.slice(0,4).map(row=>normalized(row.theme)).filter(Boolean));
  for(let attempt=0;attempt<3;attempt++){
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),Math.max(5000,Number(options.timeoutMs)||10000));
    try{
      let response;
      try{
        response=await fetchImpl('https://api.groq.com/openai/v1/chat/completions',{
          method:'POST',
          headers:{'Content-Type':'application/json','Authorization':'Bearer '+apiKey},
          signal:controller.signal,
          body:JSON.stringify({
            model:DEFAULT_MODEL,
            messages:[{role:'user',content:prompt(prior,attempt>0)}],
            reasoning_effort:'low',
            include_reasoning:false,
            temperature:0.95,
            max_completion_tokens:220,
            stream:false,
            response_format:{type:'json_schema',json_schema:{name:'rudi_daily_question',strict:true,schema:schema()}},
          }),
        });
      }catch(error){
        throw new Error(error?.name==='AbortError'?'daily-question-ai-timeout':'daily-question-ai-unavailable');
      }
      if(response.status===429)throw new Error('daily-question-ai-quota');
      if([500,502,503,504].includes(response.status))throw new Error('daily-question-ai-busy');
      if(!response.ok){
        const detail=await response.json().catch(()=>null);
        const error=new Error('daily-question-ai-provider');
        error.providerStatus=Number(response.status)||null;
        const code=String(detail?.error?.code||'');
        error.providerCode=/^[a-zA-Z0-9_-]{1,80}$/.test(code)?code:'';
        throw error;
      }
      const payload=await response.json().catch(()=>null);
      const parsed=parseJsonText(responseText(payload));
      const question=cleanText(parsed?.question,220);
      const theme=cleanText(parsed?.theme,60);
      if(question.length<12)throw new Error('daily-question-ai-too-short');
      if(!validQuestionTemplate(question))throw new Error('daily-question-ai-grammar');
      if(prior.some(row=>similarQuestion(renderQuestionForActor(question,'Рустам'),renderQuestionForActor(row.question,'Рустам'))))throw new Error('daily-question-ai-repeat');
      if(recentThemes.size&&recentThemes.has(normalized(theme)))throw new Error('daily-question-ai-theme-repeat');
      return {question,theme,model:DEFAULT_MODEL,provider:'groq'};
    }catch(error){
      lastError=error;
      if(attempt===2)throw error;
    }finally{clearTimeout(timer)}
    await new Promise(resolve=>setTimeout(resolve,250*(attempt+1)));
  }
  throw lastError||new Error('daily-question-ai-no-unique-question');
}
module.exports={QUESTION_FORMS,renderQuestionForActor,validQuestionTemplate,DEFAULT_MODEL,cleanText,normalized,tokens,charNgrams,jaccard,similarQuestion,prompt,generateDailyQuestion};
