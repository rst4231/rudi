'use strict';
const Fasting=require('./fasting-store.cjs');
const Score=require('./score-store.cjs');
const Activity=require('./activity-journal-store.cjs');
function durationText(minutes){
  const n=Math.max(0,Math.round(Number(minutes)||0)),h=Math.floor(n/60),m=n%60;
  return h?h+' ч'+(m?' '+m+' мин':''):m+' мин';
}
async function runAliceFasting(actor,operation,{now=Date.now(),activeId,fasting=Fasting,score=Score,activity=Activity,notify}={}){
  const options={now};
  const who=actor==='Диана'?'Дианы':'Рустама';
  const verb=(male,female)=>actor==='Диана'?female:male;
  const record=async input=>{
    try{await activity.appendActivity(input,options)}
    catch(e){console.warn('RUDI_ALICE_FASTING_ACTIVITY_WARN',String(e?.message||e).slice(0,100))}
  };
  if(operation==='start'){
    try{
      const state=await fasting.startFasting(actor,{goalHours:14,...(activeId?{activeId}:{})},options);
      if(!state.active)return 'Голодание уже завершено.';
      await record({type:'fasting-start',actor,text:actor+' '+verb('начал','начала')+' голодание',icon:'⏱️',targetTab:'fasting',dedupeKey:'fasting-start:'+actor+':'+state.active.id,createdAt:state.active.startedAt});
      return 'Голодание у '+who+' начато на 14 часов.';
    }catch(e){if(String(e?.message)==='fasting-already-active')return 'У '+who+' уже идет голодание. Таймер не изменен.';throw e}
  }
  if(operation!=='stop')throw Error('fasting-operation-invalid');
  const before=await fasting.readFastingState(actor,options);
  if(!before.active)return 'У '+who+' нет активного голодания.';
  const id=before.active.id;
  let state;
  try{state=await fasting.stopFasting(actor,{...options,expectedActiveId:id})}
  catch(e){if(String(e?.message)==='fasting-not-active')return 'Голодание уже завершено или изменилось. Таймер не изменен.';throw e}
  const completed=(state.history||[]).find(row=>row.id===id);
  if(completed){
    const reward=fasting.fastingRewardStars(completed.durationMinutes);
    const detail=durationText(completed.durationMinutes);
    if(reward>0){
      try{
        const result=await score.awardScore(actor,reward*10,{label:'Голодание',detail:'Завершено '+detail,icon:'⏱️',dedupeKey:'score:fasting:'+actor+':'+id},options);
        if(result?.unlockedRewards?.length){
          const send=notify||require('./partner-message.js').sendShopUnlockNotification;
          if(send)await send(actor,result.unlockedRewards,options);
        }
      }catch(e){console.warn('RUDI_ALICE_FASTING_REWARD_WARN',String(e?.message||e).slice(0,100))}
    }
    await record({type:'fasting-stop',actor,text:actor+' '+verb('завершил','завершила')+' голодание: '+detail,icon:'⏱️',targetTab:'fasting',dedupeKey:'fasting-stop:'+actor+':'+id,createdAt:completed.endedAt});
    return 'Голодание у '+who+' завершено. Продолжительность '+detail+'.';
  }
  return 'Голодание у '+who+' завершено. Сессии короче часа не сохраняются в историю.';
}
module.exports={runAliceFasting,durationText};
