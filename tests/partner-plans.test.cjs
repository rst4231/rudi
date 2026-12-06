const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const s=fs.readFileSync(require.resolve('../public/partner-profile.js'),'utf8'),a=s.indexOf(' function selectPartnerPlans('),b=s.indexOf(' function addPlans(',a),ctx={Intl,Date};vm.createContext(ctx);if(a>=0)vm.runInContext(s.slice(a,b),ctx);
test('partner plans use real days off and only future shared unfinished events',()=>{
 const data={work:{configured:true,days:[{date:'2026-10-23',working:true},{date:'2026-10-24',working:false}]},shared:{connected:true,days:[{date:'2026-10-23',events:[{title:'Прошло',startTime:'09:00'},{title:'Личное',startTime:'18:00',assigned:true,assignee:'rst'},{title:'Готово',allDay:true,completed:true},{title:'Вместе',startTime:'17:00',assigned:false},{title:'Скрыто',startTime:'16:00',privateLocal:true}]}]}};
 const out=ctx.selectPartnerPlans('Диана',data,new Date('2026-10-23T12:00:00Z'));assert.equal(out.dayOff,'2026-10-24');assert.equal(out.event.title,'Вместе');assert.equal(out.event.date,'2026-10-23');
});
test('missing schedule is not treated as a day off; Rustam uses the existing weekday routine',()=>{
 const now=new Date('2026-10-23T12:00:00Z');assert.equal(ctx.selectPartnerPlans('Диана',{work:{configured:false},shared:{}},now).dayOff,null);
 assert.equal(ctx.selectPartnerPlans('Рустам',{shared:{}},now).dayOff,'2026-10-24');
});
test('nearest shared event can come from the following month',()=>{
 const out=ctx.selectPartnerPlans('Диана',{shared:{days:[{date:'2026-11-02',events:[{title:'Ноябрь',allDay:true}]},{date:'2026-10-20',events:[{title:'Прошлое',allDay:true}]}]}},new Date('2026-10-31T12:00:00Z'));assert.equal(out.event.title,'Ноябрь');
});

test('tomorrow uses the Moscow calendar across a month boundary',()=>{
 const data={work:{configured:true,days:[{date:'2026-11-01',working:false}]}};
 assert.equal(ctx.selectPartnerPlans('Диана',data,new Date('2026-10-31T20:59:00Z')).dayOffTomorrow,true);
 assert.equal(ctx.selectPartnerPlans('Диана',data,new Date('2026-10-31T21:00:00Z')).dayOffTomorrow,false);
 assert.equal(ctx.selectPartnerPlans('Диана',data,new Date('2026-10-30T12:00:00Z')).dayOffTomorrow,false);
 assert.doesNotMatch(s.slice(s.indexOf(' function addPlans('),s.indexOf(' function addTaskCounts(')),/Ближайший выходной/);
});

test('partner calendar handles weekends, actual shifts, missing data and Moscow month rollover',()=>{
 const days=ctx.partnerCalendarDays('Рустам',{},'2026-12');assert.equal(days.length,31);assert.equal(days[4].working,false);assert.equal(days[6].working,true);
 const shifts=ctx.partnerCalendarDays('Диана',{work:{configured:true,days:[{date:'2026-12-01',working:false},{date:'2026-12-02',working:true}]}},'2026-12');assert.equal(shifts[0].working,false);assert.equal(shifts[1].working,true);assert.equal(shifts[2].working,null);
 assert.equal(ctx.partnerCalendarDays('Диана',{},'2028-02').length,29);
 assert.equal(ctx.partnerCalendarMonth(new Date('2026-12-31T21:00:00Z')).month,'2027-01');assert.equal(ctx.partnerCalendarMonth(new Date('2026-12-31T20:59:00Z'),1).month,'2027-01');
});

test('selected day groups private times without using their names and sorts shared tasks',()=>{
 const data={calendar:[{month:'2026-12',sharedAvailable:true,privateAvailable:true,sharedTasks:[{date:'2026-12-04',startTime:'12:00',title:'Общее'},{date:'2026-12-05',startTime:'12:00',title:'Другой день'}],privateTasks:[{date:'2026-12-04',startTime:'09:15',endTime:'10:00',title:'СЕКРЕТ'},{date:'2026-12-04',startTime:'18:00',title:'СЕКРЕТ'},{date:'2026-12-04',title:'СЕКРЕТ'}]}]};
 const out=ctx.partnerSelectedDay(data,'2026-12-04');
 assert.equal(out.groups.morning[0].title,'Личное дело');assert.equal(out.groups.morning[0].time,'09:15–10:00');assert.equal(out.groups.day[0].title,'Общее');assert.equal(out.groups.evening[0].title,'Личное дело');assert.equal(out.groups.untimed[0].title,'Личное дело');assert.doesNotMatch(JSON.stringify(out),/СЕКРЕТ|Другой день/);
});

test('partner plans cache deduplicates, stays fresh for five minutes, and retains last good on error',async()=>{
 let time=Date.parse('2026-12-04T10:00:00Z'),calls=0,fail=false;
 const map=new Map(),storage={getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
 const load=async()=>{calls++;if(fail)throw Error('offline');return {calendar:['2026-12','2027-01'].map(month=>({month,sharedAvailable:true,privateAvailable:true,sharedTasks:[],privateTasks:[{date:month+'-04',startTime:'09:00',title:'SECRET'}]}))}};
 const cache=ctx.createPartnerPlansCache('Диана',load,{storage,key:'viewer',clock:()=>time});
 await Promise.all([cache.load(),cache.load()]);assert.equal(calls,1);
 assert.equal(cache.read().stale,false);assert.doesNotMatch(map.get('viewer'),/SECRET/);
 const restored=ctx.createPartnerPlansCache('Диана',load,{storage,key:'viewer',clock:()=>time});assert.equal(restored.read().stale,false);await restored.load();assert.equal(calls,1);
 time+=300001;fail=true;const old=await cache.load();assert.equal(old.stale,true);assert.equal(calls,2);await cache.load();assert.equal(calls,2);
 cache.invalidate();assert.equal(cache.read(),null);assert.equal(map.has('viewer'),false);
 fail=false;await cache.load();assert.equal(calls,3);
 time=Date.parse('2027-01-01T10:00:00Z');assert.equal(cache.read(),null);
});


test('partner agenda retains completed flags without revealing private titles',()=>{
 const data={calendar:[{month:'2026-12',sharedAvailable:true,privateAvailable:true,sharedTasks:[{date:'2026-12-04',startTime:'09:00',title:'Готово',completed:true},{date:'2026-12-04',startTime:'10:00',title:'Еще нет'}],privateTasks:[{date:'2026-12-04',startTime:'11:00',title:'SECRET',completed:true}]}]};
 const rows=ctx.partnerSelectedDay(data,'2026-12-04').groups.morning;
 assert.deepEqual(Array.from(rows,r=>r.completed),[true,false,true]);assert.equal(rows[2].title,'Личное дело');assert.doesNotMatch(JSON.stringify(rows),/SECRET/);assert.match(s,/if\(task.completed\)row.classList.add\('is-completed'\)/);
});
