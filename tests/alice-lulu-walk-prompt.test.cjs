'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const {handleAliceSupplement}=require('../api/alice-supplements.cjs');

function dialogue(){
  let state=null, number=0;
  const writes=[];
  const dialogCache={
    get:async()=>state,
    set:async(_key,value)=>{state=structuredClone(value);},
    delete:async()=>{state=null;}
  };
  const walkAction=async(actor,toilet)=>{writes.push({actor,...toilet});};
  const say=async raw=>(await handleAliceSupplement({body:{
    version:'1.0',
    session:{new:number===0,session_id:'lulu-walk-test',message_id:number++,skill_id:'test',application:{application_id:'test'}},
    request:{type:'SimpleUtterance',original_utterance:raw,command:raw}
  }},{env:{},dialogCache,walkAction})).response.text;
  return {say,writes};
}

test('the Alice walk command asks the short question and still accepts both outcomes',async()=>{
  const {say,writes}=dialogue();
  await say('');
  await say('Рустам');
  assert.equal(await say('Алиса, отметь прогулку с Лулу'),'Она писала или какала?');
  assert.equal(await say('не расслышал'),'Она писала или какала?');
  assert.equal(writes.length,0);
  assert.match(await say('писала и какала'),/Прогулка Лулу отмечена/);
  assert.deepEqual(writes,[{actor:'Рустам',peed:true,pooped:true}]);
});

test('bare walk command works and keeps single-outcome and no-outcome behavior',async()=>{
  const {say,writes}=dialogue();
  await say('');
  await say('Диана');
  assert.equal(await say('отметь прогулку'),'Она писала или какала?');
  assert.match(await say('какала'),/Прогулка Лулу отмечена/);
  assert.deepEqual(writes,[{actor:'Диана',peed:false,pooped:true}]);
  assert.equal(await say('отметь прогулку с Лулу'),'Она писала или какала?');
  assert.match(await say('писала'),/Прогулка Лулу отмечена/);
  assert.deepEqual(writes[1],{actor:'Диана',peed:true,pooped:false});
  assert.equal(await say('отметь прогулку'),'Она писала или какала?');
  assert.match(await say('ни то ни другое'),/Отменил/);
  assert.equal(writes.length,2);
});
