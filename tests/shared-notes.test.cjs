const test=require('node:test'),assert=require('node:assert/strict');
const {createHandler,validate}=require('../api/shared-notes.cjs');
function fixture(){const rows=new Map();return {getRecord:async(ns,k)=>rows.has(k)?{value:structuredClone(rows.get(k))}:null,set:async(ns,k,v)=>rows.set(k,structuredClone(v)),setIfAbsent:async(ns,k,v)=>{if(rows.has(k))return false;rows.set(k,v);return true},remove:async(ns,k)=>rows.delete(k)}}
function request(h,actor,body){let status=200,data;return h({method:'POST',actor,body},{setHeader(){},status(n){status=n;return this},json(x){data=x;return x}}).then(()=>({status,data}))}
test('both people create, read, edit and delete shared notes',async()=>{
 const h=createHandler({state:fixture(),authorize:r=>({actor:r.actor})});
 let r=await request(h,'Рустам',{operation:'save',id:'a',title:'Планы',text:'Текст',images:[]});assert.equal(r.status,200);
 r=await request(h,'Диана',{operation:'get',id:'a'});assert.equal(r.data.note.title,'Планы');
 const stamp=r.data.note.updatedAt;
 r=await request(h,'Диана',{operation:'save',id:'a',title:'Наши планы',text:'Новый текст',expectedUpdatedAt:stamp,images:['data:image/jpeg;base64,YWJj']});assert.equal(r.status,200);assert.equal(r.data.note.author,'Рустам');assert.equal(r.data.note.updatedBy,'Диана');
 let conflict=await request(h,'Рустам',{operation:'save',id:'a',title:'Устаревшее',text:'x',expectedUpdatedAt:stamp});assert.equal(conflict.status,409);
 const updated=r.data.note.updatedAt;
 assert.equal((await request(h,'Рустам',{operation:'delete',id:'a',expectedUpdatedAt:updated})).status,200);
 assert.deepEqual((await request(h,'Диана',{operation:'list'})).data.notes,[]);
 assert.equal((await request(h,'Диана',{operation:'get',id:'a'})).status,404);
 assert.equal((await request(h,'Рустам',{operation:'save',id:'a',title:'x',text:'x'})).status,409);
});
test('outsiders cannot access household notes',async()=>{const h=createHandler({state:fixture(),authorize:r=>({actor:r.actor})});assert.equal((await request(h,'Друг',{operation:'list'})).status,403)});
test('reject unsafe images, excessive attachments and empty titles',()=>{for(const images of [['data:image/svg+xml;base64,YWJj'],['https://example.com/x.png'],Array(4).fill('data:image/png;base64,YWJj')])assert.throws(()=>validate({id:'a',title:'x',text:'',images}));assert.throws(()=>validate({id:'a',title:' ',text:''}));});
test('home selection is private per authenticated actor',async()=>{const h=createHandler({state:fixture(),authorize:r=>({actor:r.actor})});await request(h,'Рустам',{operation:'home-set',id:'a',scope:'shared'});await request(h,'Диана',{operation:'home-set',id:'b',scope:'personal'});assert.deepEqual((await request(h,'Рустам',{operation:'home-get'})).data.selection,{id:'a',scope:'shared'});assert.deepEqual((await request(h,'Диана',{operation:'home-get'})).data.selection,{id:'b',scope:'personal'});});
test('failed validation does not block subsequent valid saves',async()=>{const h=createHandler({state:fixture(),authorize:r=>({actor:r.actor})});assert.equal((await request(h,'Диана',{operation:'save',id:'bad',title:'',text:''})).status,400);assert.equal((await request(h,'Рустам',{operation:'save',id:'good',title:'Работает',text:''})).status,200)});
test('expanded shared list returns complete text without embedding attachments',async()=>{const h=createHandler({state:fixture(),authorize:r=>({actor:r.actor})});const text='Полный текст '.repeat(60);await request(h,'Рустам',{operation:'save',id:'full',title:'Длинная',text,images:['data:image/jpeg;base64,YWJj']});const r=await request(h,'Диана',{operation:'list',expanded:true});assert.equal(r.data.notes[0].text,text);assert.equal(r.data.notes[0].imageCount,1);assert.deepEqual(r.data.notes[0].images,[]);});
test('editing another person’s note never transfers deletion rights',async()=>{const h=createHandler({state:fixture(),authorize:r=>({actor:r.actor})});let r=await request(h,'Рустам',{operation:'save',id:'owned',title:'Общая',text:'Первый текст'});const created=r.data.note.updatedAt;r=await request(h,'Диана',{operation:'save',id:'owned',title:'Правка',text:'Изменено Дианой',author:'Диана',expectedUpdatedAt:created});assert.equal(r.status,200);assert.equal(r.data.note.author,'Рустам');assert.equal(r.data.note.updatedBy,'Диана');const updated=r.data.note.updatedAt;const rejected=await request(h,'Диана',{operation:'delete',id:'owned',author:'Диана',expectedUpdatedAt:updated});assert.equal(rejected.status,403);assert.equal((await request(h,'Рустам',{operation:'get',id:'owned'})).data.note.text,'Изменено Дианой');assert.equal((await request(h,'Диана',{operation:'list'})).data.notes.length,1);assert.equal((await request(h,'Рустам',{operation:'delete',id:'owned',expectedUpdatedAt:updated})).status,200)});
test('Diana can delete her own note while Rustam cannot',async()=>{const h=createHandler({state:fixture(),authorize:r=>({actor:r.actor})});const r=await request(h,'Диана',{operation:'save',id:'diana',title:'Моя',text:''});assert.equal((await request(h,'Рустам',{operation:'delete',id:'diana',expectedUpdatedAt:r.data.note.updatedAt})).status,403);assert.equal((await request(h,'Диана',{operation:'delete',id:'diana',expectedUpdatedAt:r.data.note.updatedAt})).status,200)});
test('a shared note has independent reversible likes and only new partner likes notify its author',async()=>{
 const events=[],h=createHandler({state:fixture(),authorize:r=>({actor:r.actor}),appendNoteActivity:async event=>events.push(event)});
 const created=await request(h,'Диана',{operation:'save',id:'weekend',title:'Выходные',text:''});
 const stamp=created.data.note.updatedAt;
 const set=(actor,liked,id='weekend')=>request(h,actor,{operation:'like',id,liked});
 assert.equal((await set('Посторонний',true)).status,403);
 assert.equal((await set('Рустам','yes')).status,400);
 assert.equal((await set('Рустам',true,'missing')).status,404);
 assert.deepEqual((await set('Рустам',true)).data.likes,['Рустам']);
 assert.deepEqual((await set('Рустам',true)).data.likes,['Рустам']);
 assert.equal(events.length,1);
 assert.deepEqual([events[0].visibleTo,events[0].text,events[0].targetTab,events[0].targetItem],['Диана','Рустам лайкнул заметку «Выходные»','notes','weekend']);
 const note=(await request(h,'Диана',{operation:'get',id:'weekend'})).data.note;
 assert.equal(note.updatedAt,stamp);
 assert.deepEqual(note.likes,['Рустам']);
 assert.deepEqual((await set('Диана',true)).data.likes,['Рустам','Диана']);
 assert.equal(events.length,1);
 assert.deepEqual((await set('Рустам',false)).data.likes,['Диана']);
 assert.equal(events.length,1);
 const edited=await request(h,'Диана',{operation:'save',id:'weekend',title:'Выходные',text:'Планы',expectedUpdatedAt:stamp});
 assert.deepEqual(edited.data.note.likes,['Диана']);
 assert.deepEqual((await request(h,'Рустам',{operation:'list',expanded:true})).data.notes[0].likes,['Диана']);
 assert.equal((await request(h,'Диана',{operation:'delete',id:'weekend',expectedUpdatedAt:edited.data.note.updatedAt})).status,200);
 assert.equal((await set('Рустам',true)).status,404);
});
