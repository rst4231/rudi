const test=require('node:test');
const assert=require('node:assert/strict');
const {
  monthRange,
  parseHolidayPage,
  sourceUrl,
  fetchHolidayDay,
  getHolidayCalendar,
}=require('../api/holiday-calendar.cjs');

test('holiday calendar resolves current and next Moscow month',()=>{
  const now=new Date('2026-09-21T09:00:00Z');
  assert.deepEqual(monthRange(now,'month'),{
    view:'month',year:2026,month:9,dayCount:30,monthKey:'2026-09'
  });
  assert.deepEqual(monthRange(now,'next-month'),{
    view:'next-month',year:2026,month:10,dayCount:31,monthKey:'2026-10'
  });
});

test('holiday parser keeps only the main holiday list before Orthodox section',()=>{
  const html=`
    <nav><li>Главная</li></nav>
    <h1>Какой праздник 1 октября?</h1>
    <h4>1 Октября 2026 - Четверг</h4>
    <ul>
      <li>Национальный день объятий</li>
      <li><img> Международный день пожилых людей в России</li>
      <li>День сухопутных войск</li>
      <li>Международный день музыки</li>
      <li>Всемирный день вегетарианства</li>
      <li>День кофе</li>
    </ul>
    <h3>Православные праздники 1 Октября 2026 г.:</h3>
    <ul><li>Преподобного Евмения Гортинского</li></ul>
  `;
  const rows=parseHolidayPage(html,5);
  assert.equal(rows.length,5);
  assert.ok(rows.includes('Международный день пожилых людей в России'));
  assert.ok(rows.includes('Международный день музыки'));
  assert.ok(!rows.includes('Преподобного Евмения Гортинского'));
  assert.ok(!rows.includes('Главная'));
});

test('holiday source URL follows the existing source path scheme',()=>{
  assert.equal(
    sourceUrl(1,10),
    'https://kakoysegodnyaprazdnik.com/prazdniki-1-oktyabrya.html'
  );
});

test('month result is cached and reused without refetching',async()=>{
  const state=new Map();
  const cache={
    async get(key){return state.get(key)??null},
    async set(key,value){state.set(key,value)}
  };
  let fetches=0;
  const fetchImpl=async(url)=>{
    fetches+=1;
    const day=Number(String(url).match(/prazdniki-(\d+)-/)?.[1]||1);
    return new Response(
      '<h1>Какой праздник?</h1><ul><li>Международный день теста '+day+'</li></ul><h3>Православные праздники</h3>',
      {status:200}
    );
  };
  const now=new Date('2026-09-21T09:00:00Z');
  const first=await getHolidayCalendar({now,view:'month',cache,fetchImpl,batchSize:8});
  assert.equal(first.days.length,30);
  assert.equal(fetches,30);
  const second=await getHolidayCalendar({now,view:'month',cache,fetchImpl,batchSize:8});
  assert.equal(second.cached,true);
  assert.equal(fetches,30);
});


test('December uses the spelling required by the source',()=>{
  assert.equal(sourceUrl(11,12),'https://kakoysegodnyaprazdnik.com/prazdniki-11-decabrya.html');
});

test('a redirected soft 404 never looks like a valid empty holiday date',async()=>{
  const fake=new Response('<h1>404 - Документ не найден</h1>',{status:200});
  Object.defineProperty(fake,'url',{value:'https://kakoysegodnyaprazdnik.com/404.html'});
  await assert.rejects(fetchHolidayDay(2026,12,11,{fetchImpl:async()=>fake}),/holiday-calendar-source-soft-404/);
});

test('an all-empty December cache is rebuilt and a good cache is reused',async()=>{
  const monthKey='2026-12';
  const date=day=>monthKey+'-'+String(day).padStart(2,'0');
  let saved={monthKey,complete:true,days:Array.from({length:31},(_,i)=>({date:date(i+1),items:[]}))};
  const cache={async get(){return saved},async set(_key,value){saved=value}};
  let fetches=0;
  const fetchImpl=async(url)=>{
    assert.match(url,/-decabrya\.html$/);
    fetches++;
    return new Response('<h1>Какой праздник?</h1><ul><li>Международный день танго</li></ul><h3>Православные праздники</h3>');
  };
  const opts={now:new Date('2026-12-11T04:00:00Z'),cache,fetchImpl};
  const fresh=await getHolidayCalendar(opts);
  assert.equal(fresh.cached,false);
  assert.equal(fresh.complete,true);
  assert.deepEqual(fresh.days[10].items,['Международный день танго']);
  assert.equal(fetches,31);
  assert.equal((await getHolidayCalendar(opts)).cached,true);
  assert.equal(fetches,31);
});
