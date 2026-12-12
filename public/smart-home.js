(() => {
  const tg = window.Telegram?.WebApp;
  const API = '/api/index?route=smart-home';
  const HOME_STALE_MS = 5 * 60 * 1000;
  const state = { loading:false, lastLoadedAt:0, data:null, actor:'', expandedVacuumIds:new Set(), pendingIds:new Set() };
  const controlsOffline=()=>window.__rudiNetworkReachable===true?false:
    navigator.onLine===false||document.body?.dataset?.offlineMode==='1';
  const offlineControlMessage='Офлайн-режим: показаны последние данные, управление недоступно';
  function lockOfflineControl(button){
    if(!button)return button;
    if(controlsOffline()){
      button.disabled=true;
      button.title='Недоступно без интернета';
      button.setAttribute('aria-disabled','true');
    }else{
      button.removeAttribute('aria-disabled');
    }
    return button;
  }
  function updateOfflineControls(){
    const tile=document.getElementById('smartHomeTile');
    if(!tile)return;
    const offline=controlsOffline();
    tile.classList.toggle('is-offline',offline);
    if(state.data){
      // Re-render when online/offline changes so formerly disabled buttons
      // can become active again without restarting RUDI.
      renderDevices(state.data);
      renderScenarios(state.data);
    }
    if(offline)setStatus(offlineControlMessage,'offline');
    setUpdated();
  }


  function onOff(device){
    return (device?.capabilities || []).find(cap =>
      cap?.type === 'devices.capabilities.on_off' &&
      typeof cap?.state?.value === 'boolean'
    ) || null;
  }

  function property(device, instance){
    const item=(device?.properties||[]).find(row=>row?.parameters?.instance===instance);
    return item?.state?.value;
  }

  function capability(device,type,instance){
    return (device?.capabilities||[]).find(cap=>
      cap?.type===type &&
      String(cap?.state?.instance||cap?.parameters?.instance||'')===String(instance||'')
    ) || null;
  }

  function speedLabel(value){
    return ({fast:'Быстрый',medium:'Средний',slow:'Медленный',min:'Минимальный'})[String(value||'')] || String(value||'');
  }

  async function api(operation,payload={}){
    if(operation!=='list'&&controlsOffline()){
      const error=new Error('smart-home-offline-control-disabled');
      error.offline=true;
      throw error;
    }
    const response=await fetch(API,{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({initData:tg?.initData||'',operation,...payload}),
      cache:'no-store'
    });
    const data=await response.json().catch(()=>({}));
    if(!response.ok||!data.ok) throw new Error(data.error||'smart-home-request-failed');
    return data;
  }

  function setStatus(text,kind=''){
    const node=document.getElementById('smartHomeStatus');
    if(!node)return;
    node.textContent=String(text||'');
    node.className='smart-home-status'+(kind?' is-'+kind:'');
    node.hidden=!node.textContent;
    const summaryStatus=document.getElementById('smartHomeSummaryStatus');
    if(summaryStatus){
      summaryStatus.textContent=['error','offline'].includes(kind)?node.textContent:'';
      summaryStatus.hidden=!summaryStatus.textContent;
    }
    setUpdated();
  }

  function isAudioDevice(device){
    const type=String(device?.type||'').toLowerCase();
    const name=String(device?.name||'').toLowerCase();
    return /headphone|smart[_-]?speaker|speaker|audio/.test(type)
      || /наушник/.test(name);
  }

  function isHiddenForActor(device,data){
    if(isAudioDevice(device)) return true;
    if(String(data?.actor||'')!=='Диана') return false;
    const name=String(device?.name||'').trim().toLowerCase();
    return name==='камера' || name==='переключатель';
  }

  function visibleDevices(data){
    return (Array.isArray(data?.devices)?data.devices:[]).filter(device=>!isHiddenForActor(device,data));
  }

  function deviceUnavailable(device){
    return device?.online===false||device?.reachable===false||device?.state==='offline'||device?.status==='offline'
      ||device?.state?.online===false||Boolean(device?.error_code||device?.errorCode||device?.state?.error_code||device?.state?.errorCode)
      ||(device?.capabilities||[]).some(cap=>Boolean(cap?.state?.error_code||cap?.state?.errorCode));
  }

  function batteryLevel(device){
    const raw=property(device,'battery_level');
    if(raw===null||raw===undefined||raw===''||typeof raw==='boolean')return null;
    const n=Number(raw);
    return Number.isFinite(n)&&n>=0&&n<=100?n:null;
  }

  function lowBatteryDevices(data){
    return visibleDevices(data).filter(device=>batteryLevel(device)!==null&&batteryLevel(device)<10)
      .sort((a,b)=>batteryLevel(a)-batteryLevel(b));
  }
  function syncSmartHomeBatteryBadge(data){
    const title=document.getElementById('smartHomeTitle');
    if(!title)return;
    let badge=document.getElementById('smartHomeBatteryBadge');
    if(!badge){
      badge=document.createElement('span');
      badge.id='smartHomeBatteryBadge';
      badge.className='smart-home-battery-badge';
      badge.hidden=true;
      title.appendChild(badge);
    }
    const low=lowBatteryDevices(data);
    badge.textContent=low.length?String(Math.min(low.length,99)):'';
    badge.hidden=low.length===0;
    badge.setAttribute('aria-label',low.length===1?'У одного устройства заряд ниже 10%':'У '+low.length+' устройств заряд ниже 10%');
    badge.title=low.length?low.map(device=>String(device.name||'Устройство')).join(', '):'';
  }

  function setUpdated(){
    clearTimeout(state.staleTimer);
    const node=document.getElementById('smartHomeUpdated');
    if(node){const count=visibleDevices(state.data).length,mod10=count%10,mod100=count%100,word=mod10===1&&mod100!==11?'устройство':mod10>=2&&mod10<=4&&(mod100<12||mod100>14)?'устройства':'устройств';node.textContent=count+' '+word+' · Обновлено только что';}
    const summary=document.getElementById('smartHomeSummaryUpdated');
    if(summary){
      const age=Date.now()-state.lastLoadedAt;
      const failed=document.getElementById('smartHomeStatus')?.classList.contains('is-error');
      const stale=controlsOffline()||failed||age>=HOME_STALE_MS;
      const time=state.lastLoadedAt?new Date(state.lastLoadedAt).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'}):'';
      summary.textContent=!state.data?'Нет данных об устройствах':(stale?'Последние данные · ':'Обновлено · ')+time;
      const pageUpdated=document.getElementById('smartHomePageUpdated');
      if(pageUpdated)pageUpdated.textContent=summary.textContent;
      if(state.data&&!stale)state.staleTimer=setTimeout(setUpdated,Math.max(1,HOME_STALE_MS-age));
    }
  }

  function openSmartHome(){
    window.RUDI_NAVIGATE_TO_TAB?.('smart-home',{scroll:true});
  }

  function summaryChip(device,{battery=false,active=false}={}){
    const chip=document.createElement('span');
    chip.className='smart-home-summary-chip'+(battery?' is-battery':'')+(active?' is-active':'');
    const name=document.createElement('span');
    name.textContent=String(device.name||'Устройство')+(battery?' · '+Math.round(batteryLevel(device))+'%':'');
    chip.appendChild(name);
    if(active){
      const dot=document.createElement('span');
      dot.className='smart-home-summary-dot';
      dot.setAttribute('role','img');
      dot.setAttribute('aria-label','Включено');
      chip.appendChild(dot);
    }
    return chip;
  }

  function renderSummary(data){
    const visible=visibleDevices(data),active=visible.filter(device=>!deviceUnavailable(device)&&onOff(device)?.state?.value===true);
    const low=lowBatteryDevices(data),unavailable=visible.filter(deviceUnavailable);
    const fill=(id,items,options)=>{
      const root=document.getElementById(id);if(!root)return;
      root.replaceChildren();
      items.slice(0,3).forEach(device=>root.appendChild(summaryChip(device,options)));
      if(items.length>3){const more=document.createElement('button');more.type='button';more.className='smart-home-summary-more';more.textContent='Ещё '+(items.length-3);more.addEventListener('click',openSmartHome);root.appendChild(more)}
    };
    fill('smartHomeActiveDevices',active,{active:true});
    const activeRow=document.getElementById('smartHomeActiveRow');
    if(activeRow)activeRow.hidden=!active.length;
    fill('smartHomeLowBattery',low,{battery:true});fill('smartHomeUnavailable',unavailable,{});
    for(const [id,items] of [['smartHomeLowBatteryRow',low],['smartHomeUnavailableRow',unavailable],['smartHomeAttention',low]]){
      const node=document.getElementById(id);if(node)node.hidden=!items.length;
    }
    const attention=document.getElementById('smartHomeAttentionList');
    if(attention){attention.replaceChildren();low.forEach(device=>attention.appendChild(summaryChip(device,{battery:true})))}
    setUpdated();
  }

  function roomGroups(data){
    const rooms=new Map((data?.rooms||[]).map(room=>[room.id,room.name||'Без комнаты']));
    const homes=new Map((data?.households||[]).map(home=>[home.id,home]));
    const groups=new Map();

    for(const device of visibleDevices(data)){
      const home=homes.get(device.householdId);
      const room=rooms.get(device.room)||(home?.type==='households.types.portable'?'Портативные':'Без комнаты');
      if(!groups.has(room))groups.set(room,[]);
      groups.get(room).push(device);
    }

    return [...groups.entries()].sort(([a],[b])=>{
      if(a==='Портативные')return 1;
      if(b==='Портативные')return -1;
      return a.localeCompare(b,'ru');
    });
  }

  function prependActivity(activity){
    if(!activity?.text)return;
    const list=document.getElementById('homeActivityList');
    const empty=document.getElementById('homeActivityEmpty');
    if(!list)return;

    const row=document.createElement('button');
    row.type='button';
    row.className='home-activity-row';

    const icon=document.createElement('span');
    icon.className='home-activity-icon';
    icon.textContent=activity.icon||'🏠';

    const copy=document.createElement('span');
    copy.className='home-activity-copy';
    const text=document.createElement('strong');
    text.textContent=activity.text;
    const time=document.createElement('time');
    time.textContent='Только что';
    copy.append(text,time);

    const arrow=document.createElement('span');
    arrow.className='home-activity-arrow';
    arrow.textContent='›';

    row.append(icon,copy,arrow);
    list.prepend(row);
    while(list.children.length>6)list.lastElementChild?.remove();
    if(empty)empty.hidden=true;
  }

  async function toggleDevice(device,button,cap){
    const next=!Boolean(cap.state.value);
    if(controlsOffline()){updateOfflineControls();return}
    if(button.disabled||deviceUnavailable(device)||state.pendingIds.has(device.id))return;
    state.pendingIds.add(device.id);
    button.disabled=true;
    button.classList.add('is-busy');

    try{
      const result=await api('switch',{
        deviceId:device.id,
        deviceName:device.name,
        value:next
      });
      if(result.status&&result.status!=='DONE') throw new Error('action-not-done');

      cap.state.value=next;
      renderDevices(state.data);
      prependActivity(result.activity);
      setStatus(device.name+' '+(next?'включён':'выключен'),'success');
      try{tg?.HapticFeedback?.notificationOccurred?.('success')}catch(_){}
    }catch(_){
      button.disabled=false;
      button.classList.remove('is-busy');
      setStatus('Не удалось изменить состояние '+device.name,'error');
      try{tg?.HapticFeedback?.notificationOccurred?.('error')}catch(_){}
    }finally{
      state.pendingIds.delete(device.id);
    }
  }

  async function runCapability(device,cap,value,control){
    if(controlsOffline()){updateOfflineControls();return}
    if(!cap||control?.disabled||deviceUnavailable(device))return;
    if(control){
      control.disabled=true;
      control.classList.add('is-busy');
    }
    try{
      const result=await api('capability',{
        deviceId:device.id,
        deviceName:device.name,
        capabilityType:cap.type,
        instance:cap.state?.instance||cap.parameters?.instance,
        value
      });
      if(result.status&&result.status!=='DONE') throw new Error('action-not-done');
      if(!cap.state)cap.state={instance:cap.parameters?.instance||''};
      cap.state.value=value;
      renderDevices(state.data);
      prependActivity(result.activity);
      setStatus(device.name+': команда выполнена','success');
      try{tg?.HapticFeedback?.selectionChanged?.()}catch(_){}
    }catch(_){
      if(control){
        control.disabled=false;
        control.classList.remove('is-busy');
      }
      setStatus('Не удалось изменить режим '+device.name,'error');
      try{tg?.HapticFeedback?.notificationOccurred?.('error')}catch(_){}
    }
  }

  function deviceArt(device){
    const type=String(device?.type||'').toLowerCase();
    const name=String(device?.name||'').toLowerCase();

    if(/vacuum/.test(type)||/пылесос/.test(name)){
      return '<svg class="smart-home-device-svg is-vacuum" viewBox="0 0 120 92" aria-hidden="true"><ellipse cx="60" cy="54" rx="43" ry="24" fill="currentColor" opacity=".12"/><ellipse cx="60" cy="44" rx="38" ry="23" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="47" cy="39" r="5" fill="none" stroke="currentColor" stroke-width="3"/><path d="M29 52c17 8 45 9 62 0" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><path d="M26 68l-8 6M94 68l8 6" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>';
    }
    if(/camera/.test(type)||/камера/.test(name)){
      return '<svg class="smart-home-device-svg is-camera" viewBox="0 0 120 92" aria-hidden="true"><rect x="28" y="24" width="64" height="42" rx="11" fill="currentColor" opacity=".08"/><rect x="28" y="24" width="64" height="42" rx="11" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="60" cy="45" r="12" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="60" cy="45" r="4" fill="currentColor"/><path d="M49 67h22l5 10H44l5-10Z" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/></svg>';
    }
    if(/switch/.test(type)||/переключатель/.test(name)){
      return '<svg class="smart-home-device-svg is-switch" viewBox="0 0 120 92" aria-hidden="true"><rect x="33" y="14" width="54" height="64" rx="13" fill="currentColor" opacity=".10"/><rect x="35" y="12" width="50" height="62" rx="13" fill="none" stroke="currentColor" stroke-width="3"/><path d="M46 44h28" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><circle cx="60" cy="44" r="8" fill="none" stroke="currentColor" stroke-width="3"/></svg>';
    }
    if(/socket/.test(type)||/розет/.test(name)){
      return '<svg class="smart-home-device-svg is-socket" viewBox="0 0 120 92" aria-hidden="true"><rect x="36" y="14" width="48" height="55" rx="12" fill="currentColor" opacity=".10"/><rect x="38" y="12" width="44" height="54" rx="12" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="52" cy="39" r="3.5" fill="currentColor"/><circle cx="68" cy="39" r="3.5" fill="currentColor"/><path d="M60 48v8" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>';
    }
    if(/light/.test(type)||/лента|торшер|свет/.test(name)){
      return '<svg class="smart-home-device-svg is-light" viewBox="0 0 120 92" aria-hidden="true"><path d="M60 13v11M37 26l8 8M83 26l-8 8" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><path d="M42 51c0-12 8-21 18-21s18 9 18 21c0 7-4 11-9 15H51c-5-4-9-8-9-15Z" fill="currentColor" opacity=".12"/><path d="M42 51c0-12 8-21 18-21s18 9 18 21c0 7-4 11-9 15H51c-5-4-9-8-9-15Z" fill="none" stroke="currentColor" stroke-width="3"/><path d="M52 74h16" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>';
    }
    if(/sensor/.test(type)||/датчик/.test(name)){
      return '<svg class="smart-home-device-svg is-sensor" viewBox="0 0 120 92" aria-hidden="true"><rect x="30" y="15" width="60" height="58" rx="15" fill="currentColor" opacity=".10"/><rect x="32" y="13" width="56" height="58" rx="15" fill="none" stroke="currentColor" stroke-width="3"/><path d="M48 45h24" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><circle cx="60" cy="31" r="5" fill="none" stroke="currentColor" stroke-width="3"/></svg>';
    }
    return '<svg class="smart-home-device-svg is-generic" viewBox="0 0 120 92" aria-hidden="true"><rect x="31" y="14" width="58" height="58" rx="15" fill="currentColor" opacity=".10"/><rect x="33" y="12" width="54" height="58" rx="15" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="60" cy="41" r="10" fill="none" stroke="currentColor" stroke-width="3"/><path d="M52 74h16" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>';
  }

  function deviceStatusText(device,power){
    const name=String(device?.name||'').toLowerCase();
    const battery=property(device,'battery_level');
    const temp=property(device,'temperature');
    const humidity=property(device,'humidity');
    const parts=[];

    if(Number.isFinite(Number(temp))) parts.push(Number(temp).toFixed(1)+'°C');
    if(Number.isFinite(Number(humidity))) parts.push(Math.round(Number(humidity))+'%');

    if(deviceUnavailable(device))parts.push('Нет связи');
    else if(power){
      if(/камера/.test(name)) parts.push(power.state.value?'Онлайн':'Выключено');
      else if(/пылесос/.test(name)) parts.push(power.state.value?'Включён':'Выключен');
      else parts.push(power.state.value?'Включено':'Выключено');
    }

    if(battery!==null&&battery!==undefined&&battery!==''&&Number.isFinite(Number(battery))&&Number(battery)>=0&&Number(battery)<=100) parts.push('Батарея '+Math.round(Number(battery))+'%');
    return parts;
  }

  function deviceCard(device){
    const card=document.createElement('article');
    card.className='smart-home-device-card';
    const unavailable=deviceUnavailable(device);
    card.classList.toggle('is-unavailable',unavailable);
    if(lowBatteryDevices({devices:[device]}).length){
      card.classList.add('is-battery-low');
      card.setAttribute('aria-label',(device.name||'Устройство')+': низкий заряд батареи');
    }

    const speed=capability(device,'devices.capabilities.mode','work_speed');
    const modes=Array.isArray(speed?.parameters?.modes)?speed.parameters.modes:[];
    const hasSpeeds=Boolean(speed&&modes.length);
    const deviceId=String(device?.id||'');
    const expanded=hasSpeeds&&state.expandedVacuumIds.has(deviceId);
    if(hasSpeeds){
      card.classList.add('is-vacuum');
      card.classList.toggle('is-expanded',expanded);
      card.setAttribute('role','button');
      card.setAttribute('tabindex','0');
      card.setAttribute('aria-expanded',expanded?'true':'false');
    }

    const row=document.createElement('div');
    row.className='smart-home-device-row';

    const visual=document.createElement('div');
    visual.className='smart-home-device-visual';
    visual.innerHTML=deviceArt(device);

    const copy=document.createElement('div');
    copy.className='smart-home-device-card-copy';

    const titleRow=document.createElement('div');
    titleRow.className='smart-home-device-title-row';
    const title=document.createElement('strong');
    title.textContent=device.name||'Устройство';
    titleRow.appendChild(title);

    const power=onOff(device);
    if(power){
      const indicator=document.createElement('span');
      indicator.className='smart-home-state-dot '+(unavailable?'is-unavailable':power.state.value?'is-on':'is-off');
      indicator.setAttribute('aria-label',unavailable?'Нет связи':power.state.value?'Включено':'Выключено');
      indicator.title=unavailable?'Нет связи':power.state.value?'Включено':'Выключено';
      titleRow.appendChild(indicator);
    }

    const meta=document.createElement('span');
    meta.className='smart-home-device-meta';
    const parts=deviceStatusText(device,power);
    meta.textContent=parts.join(' · ');
    meta.hidden=!parts.length;
    copy.append(titleRow,meta);

    const actions=document.createElement('div');
    actions.className='smart-home-device-actions';

    if(power){
      const button=document.createElement('button');
      button.type='button';
      button.className='smart-home-power-icon '+(power.state.value?'is-on':'is-off');
      button.setAttribute('aria-label',(power.state.value?'Выключить ':'Включить ')+(device.name||'устройство'));
      button.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v9"/><path d="M6.6 6.6a7 7 0 1 0 10.8 0"/></svg>';
      button.addEventListener('click',event=>{
        event.stopPropagation();
        if(hasSpeeds) state.expandedVacuumIds.add(deviceId);
        toggleDevice(device,button,power);
      });
      actions.appendChild(lockOfflineControl(button));
    }

    const pause=capability(device,'devices.capabilities.toggle','pause');
    if(pause){
      const button=document.createElement('button');
      button.type='button';
      button.className='smart-home-pause-icon '+(pause.state?.value?'is-on':'is-off');
      button.setAttribute('aria-label',pause.state?.value?'Продолжить уборку':'Поставить уборку на паузу');
      button.innerHTML=pause.state?.value
        ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 5 11 7-11 7V5Z"/></svg>'
        : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14"/></svg>';
      button.addEventListener('click',event=>{
        event.stopPropagation();
        state.expandedVacuumIds.add(deviceId);
        runCapability(device,pause,!Boolean(pause.state?.value),button);
      });
      actions.appendChild(lockOfflineControl(button));
    }

    row.append(visual,copy,actions);
    card.appendChild(row);

    if(hasSpeeds){
      const controls=document.createElement('div');
      controls.className='smart-home-speed-control';
      controls.hidden=!expanded;

      const head=document.createElement('div');
      head.className='smart-home-speed-head';
      const label=document.createElement('span');
      label.className='smart-home-speed-label';
      label.textContent='Скорость уборки';
      const current=document.createElement('span');
      current.className='smart-home-speed-current';
      current.textContent=speedLabel(speed.state?.value);
      head.append(label,current);

      const options=document.createElement('div');
      options.className='smart-home-speed-options';

      for(const mode of modes){
        const value=String(mode?.value||'');
        if(!value)continue;
        const button=document.createElement('button');
        button.type='button';
        button.className='smart-home-speed-option'+(String(speed.state?.value||'')===value?' is-active':'');
        button.textContent=speedLabel(value);
        button.addEventListener('click',event=>{
          event.stopPropagation();
          state.expandedVacuumIds.add(deviceId);
          runCapability(device,speed,value,button);
        });
        options.appendChild(lockOfflineControl(button));
      }

      controls.append(head,options);
      card.appendChild(controls);

      const toggleExpanded=()=>{
        if(state.expandedVacuumIds.has(deviceId)) state.expandedVacuumIds.delete(deviceId);
        else state.expandedVacuumIds.add(deviceId);
        renderDevices(state.data);
      };
      card.addEventListener('click',toggleExpanded);
      card.addEventListener('keydown',event=>{
        if(event.target!==card) return;
        if(event.key==='Enter'||event.key===' '){
          event.preventDefault();
          toggleExpanded();
        }
      });
    }

    if(unavailable)card.querySelectorAll('button').forEach(button=>{button.disabled=true;button.title='Устройство недоступно'});
    return card;
  }

  // Keep the live device object when a background read reports identical data. Device
  // controls update their owned capability optimistically, so their references must stay valid.
  function reuseUnchangedDevices(previous,received){
    if(!Array.isArray(previous?.devices)||!Array.isArray(received?.devices))return received;
    const before=new Map(previous.devices.filter(device=>device?.id).map(device=>[device.id,device]));
    return {...received,devices:received.devices.map(device=>{
      const old=before.get(device?.id);
      return old&&(old===device||JSON.stringify(old)===JSON.stringify(device))?old:device;
    })};
  }

  const roomRenderState=new WeakMap();
  function syncSmartHomeChildren(root,nodes){
    const wanted=new Set(nodes);
    for(const child of [...root.children])if(!wanted.has(child))child.remove();
    let cursor=root.firstElementChild;
    for(const node of nodes){
      if(node===cursor)cursor=cursor.nextElementSibling;
      else root.insertBefore(node,cursor);
    }
  }

  function renderDevices(data){
    renderSummary(data);
    const root=document.getElementById('smartHomeRooms');
    if(!root)return;
    syncSmartHomeBatteryBadge(data);
    const offline=controlsOffline();
    const tile=document.getElementById('smartHomeTile');
    tile?.classList.toggle('is-offline',offline);
    if(offline)setStatus(offlineControlMessage,'offline');
    const before=roomRenderState.get(root);
    const rooms=before?.actor===state.actor?before.rooms:new Map();
    const entries=new Map();
    for(const [room,devices] of roomGroups(data)){
      const old=rooms.get(room);
      let section,list,count;
      if(old&&old.section.parentElement===root){
        ({section,list,count}=old);
      }else{
        section=document.createElement('section');
        section.className='smart-home-room';
        const head=document.createElement('div');
        head.className='smart-home-room-head';
        const title=document.createElement('strong');
        title.textContent=room;
        count=document.createElement('span');
        const group=document.createElement('div');
        group.className='smart-home-room-title';
        group.append(title,count);
        head.appendChild(group);
        list=document.createElement('div');
        list.className='smart-home-device-list';
        section.append(head,list);
      }
      const label='('+devices.length+')';
      if(count.textContent!==label)count.textContent=label;
      const low=new Set(lowBatteryDevices({devices}));
      const sorted=devices.slice().sort((a,b)=>Number(low.has(b))-Number(low.has(a))||String(a.name||'').localeCompare(String(b.name||''),'ru'));
      const cards=new Map(),nodes=[];
      for(const device of sorted){
        const id=String(device?.id||'');
        const expanded=state.expandedVacuumIds.has(id);
        const snapshot=JSON.stringify(device);
        const prior=id&&old?.cards.get(id);
        const card=prior?.device===device&&prior.expanded===expanded&&prior.offline===offline&&prior.snapshot===snapshot
          ?prior.card:deviceCard(device);
        if(id)cards.set(id,{device,expanded,offline,snapshot,card});
        nodes.push(card);
      }
      syncSmartHomeChildren(list,nodes);
      entries.set(room,{section,list,count,cards});
    }
    syncSmartHomeChildren(root,[...entries.values()].map(entry=>entry.section));
    roomRenderState.set(root,{actor:state.actor,rooms:entries});
  }

  // Calendar-based seasons approximate the Russian indoor comfort standards.
  function indoorClimateSeason(at=new Date()){
    let month;
    try{month=Number(new Intl.DateTimeFormat('en-US',{timeZone:'Europe/Moscow',month:'numeric'}).format(at))}
    catch(_){month=at.getMonth()+1}
    return month>=5&&month<=9?'warm':'cold';
  }
  function indoorClimateNumber(value,type){
    if(value===null||value===undefined||value==='')return null;
    const n=Number(value);
    if(!Number.isFinite(n))return null;
    if(type==='humidity'&&(n<0||n>100))return null;
    if(type==='temperature'&&(n<-30||n>60))return null;
    return n;
  }
  function assessIndoorClimate(type,value,at=new Date()){
    const raw=indoorClimateNumber(value,type);
    if(raw===null)return null;
    if(type==='humidity'){
      if(raw<30)return {label:'Сухо',level:'alert'};
      if(raw<=50)return {label:'Норма',level:'normal'};
      if(raw<=60)return {label:'Влажновато',level:'caution'};
      return {label:'Слишком влажно',level:'alert'};
    }
    if(type==='temperature'){
      const n=Number(raw.toFixed(1)),warm=indoorClimateSeason(at)==='warm';
      const minimum=warm?20:18,low=warm?22:20,high=warm?25:22,maximum=warm?28:25;
      if(n<minimum)return {label:'Холодно',level:'alert'};
      if(n<low)return {label:'Прохладно',level:'caution'};
      if(n<=high)return {label:'Норма',level:'normal'};
      if(n<=maximum)return {label:'Тепловато',level:'caution'};
      return {label:'Жарко',level:'alert'};
    }
    return null;
  }
  function renderIndoorClimateAssessment(id,assessment){
    const node=document.getElementById(id);
    if(!node)return;
    const label=assessment?.label||'',className='smart-home-climate-assessment'+(assessment?' is-'+assessment.level:'');
    if(node.textContent!==label)node.textContent=label;
    if(node.className!==className)node.className=className;
    if(node.hidden!==!assessment)node.hidden=!assessment;
  }

  function renderClimate(data){
    const climate=(data?.devices||[]).find(device=>
      (device.properties||[]).some(row=>row?.parameters?.instance==='temperature')
    );

    const temp=property(climate,'temperature');
    const humidity=property(climate,'humidity');
    const battery=property(climate,'battery_level');

    const tempNode=document.getElementById('smartHomeTemperature');
    const humidityNode=document.getElementById('smartHomeHumidity');
    const humidityHint=document.getElementById('smartHomeHumidityHint');

    const validTemp=indoorClimateNumber(temp,'temperature');
    const validHumidity=indoorClimateNumber(humidity,'humidity');
    const setText=(node,value)=>{if(node&&node.textContent!==value)node.textContent=value};
    setText(tempNode,validTemp===null?'—':validTemp.toFixed(1)+'°C');
    setText(humidityNode,validHumidity===null?'—':Math.round(validHumidity)+'%');
    setText(humidityHint,'Влажность');
    renderIndoorClimateAssessment('smartHomeTemperatureAssessment',assessIndoorClimate('temperature',validTemp));
    renderIndoorClimateAssessment('smartHomeHumidityAssessment',assessIndoorClimate('humidity',validHumidity));
    for(const name of ['Temperature','Humidity','TemperatureAssessment','HumidityAssessment']){
      const source=document.getElementById('smartHome'+name),target=document.getElementById('smartHomePage'+name);
      if(source&&target){
        setText(target,source.textContent);
        if(target.className!==source.className)target.className=source.className;
        if(target.hidden!==source.hidden)target.hidden=source.hidden;
      }
    }
  }

  async function runScenario(scenario,button){
    if(controlsOffline()){updateOfflineControls();return}
    if(button.disabled)return;
    button.disabled=true;
    const old=button.textContent;
    button.textContent='Запускаю…';

    try{
      await api('scenario',{scenarioId:scenario.id});
      button.textContent='Запущено';
      setStatus('Сценарий «'+scenario.name+'» запущен','success');
      setTimeout(()=>{button.textContent=old;button.disabled=controlsOffline()||!scenario.active},1000);
    }catch(_){
      button.textContent='Ошибка';
      setStatus('Не удалось запустить сценарий','error');
      setTimeout(()=>{button.textContent=old;button.disabled=controlsOffline()||!scenario.active},1000);
    }
  }

  function renderScenarios(data){
    const wrap=document.getElementById('smartHomeScenarios');
    const list=document.getElementById('smartHomeScenarioList');
    if(!wrap||!list)return;

    list.replaceChildren();
    const scenarios=String(data?.actor||'')==='Рустам' && Array.isArray(data?.scenarios)
      ? data.scenarios
      : [];
    wrap.hidden=!scenarios.length;

    for(const scenario of scenarios){
      const button=document.createElement('button');
      button.type='button';
      button.className='smart-home-scenario';
      button.disabled=controlsOffline()||!scenario.active;
      button.textContent=scenario.name;
      button.addEventListener('click',()=>runScenario(scenario,button));
      list.appendChild(lockOfflineControl(button));
    }
  }

  function renderWeather(value){
    const weather=document.getElementById('smartHomeWeather');
    const text=document.getElementById('smartHomeWeatherText');
    if(weather)weather.textContent=value?.temperature!=null?Math.round(Number(value.temperature))+'°C':'—';
    if(text)text.textContent=value?.text||'Погода недоступна';
    for(const name of ['Weather','WeatherText']){
      const source=document.getElementById('smartHome'+name),target=document.getElementById('smartHomePage'+name);
      if(source&&target)target.textContent=source.textContent;
    }
  }

  async function loadWeather(){
    try{
      const data=await window.RUDI_WEATHER.get();
      const c=data.current||{};
      const labels={
        0:'Ясно',1:'Преимущественно ясно',2:'Облачно',3:'Пасмурно',
        45:'Туман',48:'Туман',51:'Морось',53:'Морось',55:'Морось',
        61:'Дождь',63:'Дождь',65:'Сильный дождь',
        71:'Снег',73:'Снег',75:'Сильный снег',
        80:'Ливень',81:'Ливень',82:'Сильный ливень',95:'Гроза'
      };
      const value={
        at:data.fetchedAt,
        temperature:Number(c.temperature_2m),
        text:(data.stale?'Сохранённый прогноз · ':'')+(labels[c.weather_code]||'Погода')+((Number(c.rain||0)>0||Number(c.precipitation||0)>0)?' · осадки':'')
      };
      renderWeather(value);
    }catch(_){
      renderWeather(null);
    }
  }

  async function loadHome({force=false,silent=false}={}){
    if(!document.body.classList.contains('auth-ok'))return;
    const actor=String(document.body?.dataset?.rudiActor||'');
    if(!['Рустам','Диана'].includes(actor))return;
    if(state.actor!==actor){
      state.actor=actor;state.data=null;state.lastLoadedAt=0;
      renderSummary(null);renderClimate(null);syncSmartHomeBatteryBadge(null);
      document.getElementById('smartHomeRooms')?.replaceChildren();
      document.getElementById('smartHomeScenarioList')?.replaceChildren();
    }
    if(state.loading)return;
    if(!force&&state.data&&Date.now()-state.lastLoadedAt<HOME_STALE_MS){
      renderClimate(state.data);
      renderDevices(state.data);
      return;
    }

    state.loading=true;
    const refreshButtons=['smartHomeRefresh','smartHomePageRefresh'].map(id=>document.getElementById(id)).filter(Boolean);
    refreshButtons.forEach(button=>{button.classList.add('is-loading');button.disabled=true});
    if(!silent)setStatus('Обновляю устройства…');

    try{
      const received=await api('list',{force});
      if(actor!==String(document.body?.dataset?.rudiActor||''))return;
      state.data=reuseUnchangedDevices(state.data,received);
      state.lastLoadedAt=Date.now();
      renderClimate(state.data);
      renderDevices(state.data);
      renderScenarios(state.data);
      setUpdated();
      setStatus('');
    }catch(error){
      if(actor!==String(document.body?.dataset?.rudiActor||''))return;
      // Keep the last known devices and readings visible after a network failure.
      if(state.data){
        renderClimate(state.data);
        renderDevices(state.data);
        renderScenarios(state.data);
      }
      if(controlsOffline()){
        setStatus(offlineControlMessage,'offline');
      }else if(String(error?.message||'').includes('yandex-iot-not-configured')){
        setStatus('Умный дом ещё не подключён к production','muted');
      }else{
        setStatus('Не удалось обновить умный дом','error');
      }
    }finally{
      state.loading=false;
      refreshButtons.forEach(button=>{button.classList.remove('is-loading');button.disabled=false});
    }
  }

  function candidates(devices,actor){const seen=new Set();return (Array.isArray(devices)?devices:[]).filter(d=>{const name=String(d?.name||'').toLowerCase().replace(/ё/g,'е'),type=String(d?.type||'');if(!/^[A-Za-z0-9_-]{8,100}$/.test(d?.id||'')||seen.has(d.id)||!name||!d.capabilities?.some(c=>c.type==='devices.capabilities.on_off'))return false;if(/камера|camera|наушник|колонка|обогрев|увлажнител|кондиционер|вентилятор|пылесос|чайник|холодильник|телевизор|сервер|роутер|стиральн|бойлер|утюг|печь|микроволнов|насос|аквариум/u.test(name)||actor==='Диана'&&name.trim()==='переключатель')return false;if(!/^devices\.types\.(?:light|switch|socket)(?:\.|$)/.test(type))return false;seen.add(d.id);return true})}
  function suggested(d){return /^devices\.types\.light(?:\.|$)/.test(d.type)||/(?:^|[^а-яa-z])(?:свет|освещение|подсветка|торшер|люстра|лампа|лампочка|светильник|бра|ночник|лента)(?=$|[^а-яa-z])/u.test(d.name.toLowerCase().replace(/ё/g,'е'))}
  function mountTelegramLightMenu(){
    const anchor=document.getElementById('homeSettingsPanel');if(!anchor||document.getElementById('smartHomeTelegramLight'))return;
    const group=document.createElement('section');group.className='settings-group';
    const groupTitle=document.createElement('div');groupTitle.className='settings-group-title';groupTitle.textContent='Telegram';
    const panel=document.createElement('details');panel.id='smartHomeTelegramLight';panel.className='rudi-telegram-settings';
    const title=document.createElement('summary');title.textContent='Кнопки Telegram';
    const body=document.createElement('div');body.className='smart-home-telegram-light-body';panel.append(title,body);group.append(groupTitle,panel);anchor.append(group);
    let epoch=0;
    panel.addEventListener('toggle',async()=>{
      const ticket=++epoch;if(!panel.open)return;const actor=String(document.body.dataset.rudiActor||'');body.textContent='Загружаю настройки…';
      try{
        const [saved,snapshot]=await Promise.all([api('telegram-light-settings'),state.data&&state.actor===actor&&Date.now()-state.lastLoadedAt<HOME_STALE_MS?Promise.resolve(state.data):api('list',{force:false})]);
        if(ticket!==epoch||actor!==document.body.dataset.rudiActor)return;
        body.replaceChildren();const tip=document.createElement('p');tip.textContent='Выбери освещение для текстовых команд. Остальные кнопки работают и без выбранного света.';body.append(tip);
        const rows=candidates(snapshot?.devices,actor),chosen=new Set(Array.isArray(saved.ids)?saved.ids:rows.filter(suggested).map(x=>x.id));
        for(const d of rows){const row=document.createElement('label'),check=document.createElement('input');check.type='checkbox';check.checked=chosen.has(d.id);check.value=d.id;row.append(check,document.createTextNode(d.name));body.append(row)}
        const order=document.createElement('div');order.className='rudi-telegram-order';const heading=document.createElement('p');heading.textContent='Выбери до 8 кнопок. Стрелками меняй порядок.';body.append(heading,order);let keys=Array.isArray(saved.keys)?saved.keys.slice():[];const options=saved.buttons||[];function drawKeys(){order.replaceChildren();for(const key of [...keys,...options.map(x=>x[0]).filter(k=>!keys.includes(k))]){const item=options.find(x=>x[0]===key);if(!item)continue;const row=document.createElement('div');row.style.cssText='display:flex;align-items:center;gap:8px;margin:6px 0';const label=document.createElement('label'),check=document.createElement('input');check.type='checkbox';check.checked=keys.includes(key);check.disabled=!check.checked&&keys.length>=8;check.onchange=()=>{keys=check.checked?[...keys,key]:keys.filter(x=>x!==key);drawKeys()};label.append(check,document.createTextNode(item[1]));label.style.flex='1';row.append(label);if(check.checked){for(const [dir,txt] of [[-1,'↑'],[1,'↓']]){const b=document.createElement('button');b.type='button';b.textContent=txt;b.setAttribute('aria-label',dir<0?'Выше':'Ниже');b.disabled=keys.indexOf(key)+dir<0||keys.indexOf(key)+dir>=keys.length;b.onclick=()=>{const i=keys.indexOf(key),j=i+dir;[keys[i],keys[j]]=[keys[j],keys[i]];drawKeys()};row.append(b)}}order.append(row)}}drawKeys();const aliases=document.createElement('textarea');aliases.rows=3;aliases.maxLength=1800;aliases.placeholder='Пример: погаси лампы=off';aliases.value=saved.aliases||'';const hint=document.createElement('p');hint.textContent='Свои фразы (необязательно), по одной на строку: фраза=код. Коды: '+options.map(x=>x[0]).join(', ');body.append(hint,aliases);const partner=document.createElement('input');partner.type='checkbox';partner.checked=false;const partnerRow=document.createElement('label');partnerRow.append(partner,document.createTextNode('Подключить также партнёру'));body.append(partnerRow);
        const status=document.createElement('p');status.setAttribute('role','status');const b=document.createElement('button');b.type='button';b.className='rudi-telegram-connect';b.textContent='Подключить кнопки';b.disabled=controlsOffline();
        b.onclick=async()=>{if(actor!==document.body.dataset.rudiActor)return;const ids=[...body.querySelectorAll('input:checked')].filter(x=>x!==partner&&!order.contains(x)).map(x=>x.value);b.disabled=true;status.textContent='Подключаю…';try{const result=await api('telegram-light-enable',{deviceIds:ids,connectPartner:partner.checked,keys,aliases:aliases.value});if(ticket!==epoch||actor!==document.body.dataset.rudiActor)return;status.textContent='Кнопки отправлены: '+(result.sent||[]).join(', ')+(partner.checked&&(result.sent||[]).length<2?'. Партнёру нужно подключиться отдельно.':'')+((result.menuCleared||[]).length<(result.sent||[]).length?'. Не удалось обновить стандартное меню Telegram.':'')}catch(e){if(ticket===epoch)status.textContent=String(e.message).includes('webhook-unknown')?'Нужно проверить адрес webhook бота.':'Не удалось подключить. Попробуй ещё раз.'}finally{b.disabled=controlsOffline()}};
        body.append(b,status);
      }catch(_){if(ticket===epoch)body.textContent='Не удалось загрузить настройки кнопок.'}
    });
    new MutationObserver(()=>{epoch++;panel.open=false;body.replaceChildren()}).observe(document.body,{attributes:true,attributeFilter:['data-rudi-actor']});
  }
  function start(){
    if(state.started)return;state.started=true;
    mountTelegramLightMenu();
    window.addEventListener('rudi:app-tab-change',()=>{if(document.body.dataset.appTab==='settings')mountTelegramLightMenu()});
    window.addEventListener('rudi:auth-ready',mountTelegramLightMenu);
    document.getElementById('smartHomeRefresh')?.addEventListener('click',()=>loadHome({force:true}));
    document.getElementById('smartHomePageRefresh')?.addEventListener('click',()=>loadHome({force:true}));
    for(const id of ['smartHomePageOpen','smartHomeTitleOpen']){
      document.getElementById(id)?.addEventListener('click',openSmartHome);
    }
    document.getElementById('smartHomePageBack')?.addEventListener('click',()=>window.RUDI_GO_BACK?.('home'));
    loadWeather();

    let attempts=0;
    const waitForAuth=()=>{
      attempts++;
      if(document.body.classList.contains('auth-ok')){
        loadHome();
        return;
      }
      if(attempts<50)setTimeout(waitForAuth,250);
    };
    waitForAuth();
    window.addEventListener('rudi:auth-ready',()=>loadHome({silent:true}));

    let hiddenAt=0;
    document.addEventListener('visibilitychange',()=>{
      if(document.visibilityState==='hidden'){
        hiddenAt=Date.now();
        return;
      }
      if(hiddenAt&&Date.now()-state.lastLoadedAt>HOME_STALE_MS){
        loadHome({silent:true});
      }
      hiddenAt=0;
    });
  }

  window.addEventListener('rudi:weather-city-change',()=>{if(document.body.classList.contains('auth-ok'))void loadWeather()});
  window.addEventListener('offline',updateOfflineControls);
  window.addEventListener('rudi:app-tab-change',setUpdated);
  window.addEventListener('online',()=>{
    updateOfflineControls();
    if(!controlsOffline())void loadHome({force:true,silent:true});
  });
  for(const event of ['rudi-home-network-recovered','rudi-transactions-network-recovered'])
    window.addEventListener(event,updateOfflineControls);
  const offlineObserver=new MutationObserver(updateOfflineControls);
  offlineObserver.observe(document.body,{attributes:true,attributeFilter:['data-offline-mode']});
  window.RUDI_SMART_HOME={refresh:()=>loadHome({force:true,silent:true}),assessClimate:assessIndoorClimate};

  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});
  else start();
})();
