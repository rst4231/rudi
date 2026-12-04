const crypto = require('node:crypto');
const { resolveTelegramBotToken } = require('./products-bought.cjs');
const { assertAllowedTelegramUser } = require('./rudi-access.cjs');
const { authorizeWithSession } = require('./rudi-session.cjs');
const { appendActivity } = require('./activity-journal-store.cjs');
const { createStrictRuntimeCache } = require('./strict-runtime-cache.cjs');

const BASE = 'https://api.iot.yandex.net/v1.0';
const CACHE_MS = 30000;
const YANDEX_TIMEOUT_MS = 4000;
const YANDEX_VERIFY_TIMEOUT_MS = 2000;
const YANDEX_RETRY_DELAY_MS = 200;
let cache = null;
let cacheAt = 0;
const CAMERA_STATUS_NAMESPACE = 'rudi-camera-status-v1';
const CAMERA_STATUS_TTL_SECONDS = 60 * 60 * 24 * 3650;
const CAMERA_BACKOFF_MS = 5 * 60 * 1000;
const cameraRetryAfter = new Map();

function cameraStatusCache(options = {}) {
  return options.cameraStatusCache || createStrictRuntimeCache({
    namespace: CAMERA_STATUS_NAMESPACE,
    ...(options.cacheOptions || {}),
  });
}

function isCameraDevice(device) {
  const type=String(device?.type||'').toLocaleLowerCase('ru-RU');
  const name=String(device?.name||'').toLocaleLowerCase('ru-RU');
  return /camera/.test(type)||/камера/.test(name);
}

async function observeCameraStatus(snapshot, options = {}) {
  const camera=(snapshot?.devices||[]).find(isCameraDevice);
  if(!camera?.id) return {found:false};

  const cameraId=String(camera.id);
  const retryAt=Number(cameraRetryAfter.get(cameraId)||0);
  if(retryAt>Date.now()) return {found:true,unavailable:true,retryAt:new Date(retryAt).toISOString()};
  let detail;
  try{
    detail=await yandex('/devices/'+encodeURIComponent(camera.id),{
      fetchImpl:options.fetchImpl || globalThis.fetch,
      tokenValue:options.tokenValue || '',
      retries:0,
    });
    cameraRetryAfter.delete(cameraId);
  }catch(error){
    if(isTransientYandexError(error)) cameraRetryAfter.set(cameraId,Date.now()+CAMERA_BACKOFF_MS);
    console.warn('RUDI_CAMERA_STATUS_QUERY_WARN',String(error?.message||error));
    return {found:true,unavailable:true,error:String(error?.message||error)};
  }

  const state=String(detail?.state||'').toLowerCase();
  if(!['online','offline'].includes(state)) return {found:true,state:''};

  const store=cameraStatusCache(options);
  const key='camera:'+String(camera.id);
  const previous=await store.get(key).catch(()=>null);
  await store.set(key,{state,updatedAt:new Date().toISOString()},{
    ttl:CAMERA_STATUS_TTL_SECONDS,
    tags:['rudi-camera-status'],
    name:key,
  }).catch(error=>console.warn('RUDI_CAMERA_STATUS_STORE_WARN',String(error?.message||error)));

  if(!previous?.state||previous.state===state){
    return {found:true,state,changed:false};
  }

  return {found:true,state,changed:true,previousState:previous.state};
}

function auth(raw, botToken) {
  const params = new URLSearchParams(String(raw || ''));
  const hash = String(params.get('hash') || '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(hash)) throw new Error('telegram-auth-invalid');
  params.delete('hash');

  const check = [...params.entries()]
    .sort(([a],[b]) => a.localeCompare(b))
    .map(([k,v]) => k + '=' + v)
    .join('\n');

  const secret = crypto.createHmac('sha256', 'WebAppData').update(String(botToken || '')).digest();
  const expected = crypto.createHmac('sha256', secret).update(check).digest('hex');
  if (!crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(expected, 'hex'))) {
    throw new Error('telegram-auth-invalid');
  }

  const authDate = Number(params.get('auth_date'));
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(authDate) || authDate <= 0 || now - authDate > 86400 || authDate > now + 300) {
    throw new Error('telegram-auth-expired');
  }

  let user;
  try { user = JSON.parse(params.get('user') || 'null'); }
  catch { throw new Error('telegram-user-invalid'); }
  if (!user?.id) throw new Error('telegram-user-invalid');

  return { actor: assertAllowedTelegramUser(user), user };
}

function status(error) {
  const code = String(error?.message || error || '');
  if (code.startsWith('telegram-auth') || code === 'telegram-user-invalid' || code.startsWith('rudi-session')) return 401;
  if (code === 'rudi-access-denied') return 403;
  if (code === 'yandex-iot-not-configured') return 503;
  if (code.startsWith('bad-')) return 400;
  return Number(error?.status) || 500;
}

function token(override='') {
  const value = String(override || process.env.YANDEX_IOT_TOKEN || '').trim();
  if (!value) throw new Error('yandex-iot-not-configured');
  return value;
}

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, Math.max(0, Number(ms) || 0)));
}

function isTransientYandexError(error) {
  const code = Number(error?.status || 0);
  const message = String(error?.message || error || '');
  return [502,503,504].includes(code)
    || message === 'yandex-iot-timeout'
    || message === 'yandex-iot-network';
}

async function yandexOnce(path, {
  method='GET',
  body=null,
  fetchImpl=globalThis.fetch,
  timeoutMs=YANDEX_TIMEOUT_MS,
  tokenValue='',
}={}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(250, Number(timeoutMs) || YANDEX_TIMEOUT_MS));
  let response;
  try {
    response = await fetchImpl(BASE + path, {
      method,
      headers: {
        Authorization: 'Bearer ' + token(tokenValue),
        ...(body == null ? {} : { 'Content-Type':'application/json' }),
      },
      body: body == null ? undefined : JSON.stringify(body),
      cache:'no-store',
      signal:controller.signal,
    });
  } catch (cause) {
    const timedOut = controller.signal.aborted || cause?.name === 'AbortError';
    const error = new Error(timedOut ? 'yandex-iot-timeout' : 'yandex-iot-network');
    error.status = timedOut ? 504 : 503;
    throw error;
  } finally {
    clearTimeout(timer);
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.status === 'error') {
    const error = new Error('yandex-iot-error:' + String(data?.message || data?.error || response.status));
    error.status = response.status;
    throw error;
  }
  return data;
}

async function yandex(path, options={}) {
  const method = String(options.method || 'GET').toUpperCase();
  const retries = options.retries == null ? (method === 'GET' ? 1 : 0) : Math.max(0, Number(options.retries) || 0);
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await yandexOnce(path, { ...options, method });
    } catch (error) {
      lastError = error;
      if (attempt >= retries || !isTransientYandexError(error)) throw error;
      await wait(YANDEX_RETRY_DELAY_MS);
    }
  }
  throw lastError;
}

function cap(c) {
  return {
    type:String(c?.type || ''),
    parameters:c?.parameters && typeof c.parameters === 'object' ? c.parameters : {},
    state:c?.state && typeof c.state === 'object' ? c.state : null,
  };
}

// Retain explicit unavailability signals without changing healthy snapshot shapes.
function unavailableMetadata(value) {
  const result={};
  for(const key of ['online','reachable'])if(value?.[key]===false)result[key]=false;
  for(const key of ['state','status'])if(String(value?.[key]||'').toLowerCase()==='offline')result[key]='offline';
  for(const key of ['error_code','errorCode'])if(value?.[key])result[key]=String(value[key]);
  if(value?.state&&typeof value.state==='object'&&(value.state.online===false||value.state.error_code||value.state.errorCode))result.state=value.state;
  return result;
}

function prop(p) {
  return {
    ...unavailableMetadata(p),
    type:String(p?.type || ''),
    parameters:p?.parameters && typeof p.parameters === 'object' ? p.parameters : {},
    state:p?.state && typeof p.state === 'object' ? p.state : null,
  };
}

function normalize(data) {
  return {
    requestId:String(data?.request_id || ''),
    households:(Array.isArray(data?.households)?data.households:[]).map(x => ({
      id:String(x?.id||''), name:String(x?.name||''), type:String(x?.type||'')
    })),
    rooms:(Array.isArray(data?.rooms)?data.rooms:[]).map(x => ({
      id:String(x?.id||''), name:String(x?.name||''), householdId:String(x?.household_id||'')
    })),
    devices:(Array.isArray(data?.devices)?data.devices:[]).map(x => ({
      ...unavailableMetadata(x),
      id:String(x?.id||''), name:String(x?.name||''), type:String(x?.type||''),
      room:String(x?.room||''), householdId:String(x?.household_id||''),
      capabilities:(Array.isArray(x?.capabilities)?x.capabilities:[]).map(cap),
      properties:(Array.isArray(x?.properties)?x.properties:[]).map(prop),
    })),
    scenarios:(Array.isArray(data?.scenarios)?data.scenarios:[]).map(x => ({
      id:String(x?.id||''), name:String(x?.name||''), active:Boolean(x?.is_active)
    })),
  };
}

async function home(force=false, options={}) {
  if (!force && cache && Date.now() - cacheAt < CACHE_MS) return cache;
  cache = normalize(await yandex('/user/info',{
    fetchImpl:options.fetchImpl || globalThis.fetch,
    tokenValue:options.tokenValue || '',
    retries:1,
  }));
  cacheAt = Date.now();
  if(options.observeCamera!==false){
    observeCameraStatus(cache,options).catch(error=>{
      console.warn('RUDI_CAMERA_STATUS_WARN',String(error?.message||error));
    });
  }
  return cache;
}

function cleanId(value, name) {
  const id = String(value || '').trim();
  if (!/^[A-Za-z0-9_-]{8,100}$/.test(id)) throw new Error('bad-' + name);
  return id;
}

function cleanName(value) {
  return String(value || '').replace(/\s+/g,' ').trim().slice(0,80);
}

function onOffStateFromDevice(device) {
  const capability=(Array.isArray(device?.capabilities)?device.capabilities:[]).find(item=>
    item?.type === 'devices.capabilities.on_off'
    && String(item?.state?.instance || item?.parameters?.instance || '') === 'on'
    && typeof item?.state?.value === 'boolean'
  );
  return typeof capability?.state?.value === 'boolean' ? capability.state.value : null;
}

async function readDeviceOnOffState(deviceId, options={}) {
  const detail=await yandex('/devices/'+encodeURIComponent(deviceId),{
    fetchImpl:options.fetchImpl || globalThis.fetch,
    tokenValue:options.tokenValue || '',
    timeoutMs:YANDEX_VERIFY_TIMEOUT_MS,
    retries:0,
  });
  return onOffStateFromDevice(detail);
}

async function sendOnOffAction(deviceId, value, options={}) {
  return yandex('/devices/actions', {
    method:'POST',
    fetchImpl:options.fetchImpl || globalThis.fetch,
    tokenValue:options.tokenValue || '',
    timeoutMs:YANDEX_TIMEOUT_MS,
    retries:0,
    body:{devices:[{id:deviceId,actions:[{
      type:'devices.capabilities.on_off',
      state:{instance:'on',value}
    }]}]},
  });
}

function recoveredOnOffResult() {
  return {
    request_id:'',
    recovered:true,
    devices:[{capabilities:[{state:{action_result:{status:'DONE'}}}]}],
  };
}

async function switchSmartHomeDevice(deviceId, deviceName, value, actor='Рустам', options={}) {
  const id = cleanId(deviceId,'device-id');
  const name = cleanName(deviceName) || 'Устройство';
  if (typeof value !== 'boolean') throw new Error('bad-value');

  let result;
  try {
    result = await sendOnOffAction(id,value,options);
  } catch (error) {
    if (!isTransientYandexError(error)) throw error;
    console.warn('RUDI_SMART_HOME_SWITCH_RETRY',name,'first',String(error?.message||error));
    await wait(YANDEX_RETRY_DELAY_MS);

    const currentState = await readDeviceOnOffState(id,options).catch(() => null);
    if (currentState === value) {
      result = recoveredOnOffResult();
    } else {
      try {
        result = await sendOnOffAction(id,value,options);
      } catch (retryError) {
        if (!isTransientYandexError(retryError)) throw retryError;
        console.warn('RUDI_SMART_HOME_SWITCH_RETRY',name,'second',String(retryError?.message||retryError));
        await wait(YANDEX_RETRY_DELAY_MS);
        const finalState = await readDeviceOnOffState(id,options).catch(() => null);
        if (finalState === value) result = recoveredOnOffResult();
        else throw retryError;
      }
    }
  }

  const requestId = String(result?.request_id || '');
  const actionStatus = String(result?.devices?.[0]?.capabilities?.[0]?.state?.action_result?.status || '');
  let activity = null;

  if (actionStatus === 'DONE') {
    cache = null;
    cacheAt = 0;
    const female = actor === 'Диана';
    const verb = value ? (female ? 'включила' : 'включил') : (female ? 'выключила' : 'выключил');
    if(!/камера|camera/iu.test(name)){
      activity = { text:actor + ' ' + verb + ' ' + name, icon:'🏠', createdAt:new Date().toISOString() };
      const appendActivityImpl = options.appendActivityImpl || appendActivity;
      await appendActivityImpl({
        type:'smart-home',
        actor,
        text:activity.text,
        icon:activity.icon,
        targetTab:'home',
        dedupeKey:requestId ? 'smart-home:' + requestId : '',
      }).catch(error => console.warn('RUDI_SMART_HOME_ACTIVITY_WARN', String(error?.message || error)));
    }
  }

  return { requestId, status:actionStatus, activity, recovered:Boolean(result?.recovered) };
}

async function runSmartHomeCapability(deviceId, deviceName, capabilityType, instance, value, actor='Рустам') {
  const id = cleanId(deviceId,'device-id');
  const name = cleanName(deviceName) || 'Устройство';
  capabilityType = String(capabilityType || '');
  instance = String(instance || '');

  const allowed =
    (capabilityType === 'devices.capabilities.mode' && instance === 'work_speed') ||
    (capabilityType === 'devices.capabilities.toggle' && instance === 'pause');
  if (!allowed) throw new Error('bad-capability');

  let nextValue = value;
  if (instance === 'pause') {
    if (typeof nextValue !== 'boolean') throw new Error('bad-value');
  } else {
    nextValue = String(nextValue || '');
    if (!new Set(['fast','medium','slow','min']).has(nextValue)) throw new Error('bad-value');
  }

  const result = await yandex('/devices/actions', {
    method:'POST',
    body:{devices:[{id,actions:[{
      type:capabilityType,
      state:{instance,value:nextValue}
    }]}]},
  });

  const requestId = String(result?.request_id || '');
  const actionStatus = String(result?.devices?.[0]?.capabilities?.[0]?.state?.action_result?.status || '');
  let activity = null;

  if (actionStatus === 'DONE') {
    cache = null;
    cacheAt = 0;
    const female = actor === 'Диана';
    let text = '';
    if (instance === 'pause') {
      const verb = nextValue
        ? (female ? 'поставила' : 'поставил')
        : (female ? 'продолжила' : 'продолжил');
      text = actor + ' ' + verb + ' уборку · ' + name;
    } else {
      const labels = {fast:'быстрый',medium:'средний',slow:'медленный',min:'минимальный'};
      const verb = female ? 'выбрала' : 'выбрал';
      text = actor + ' ' + verb + ' ' + labels[nextValue] + ' режим для ' + name;
    }
    activity = {text,icon:'🏠',createdAt:new Date().toISOString()};
    await appendActivity({
      type:'smart-home',
      actor,
      text:activity.text,
      icon:activity.icon,
      targetTab:'home',
      dedupeKey:requestId ? 'smart-home:' + requestId : '',
    }).catch(error => console.warn('RUDI_SMART_HOME_ACTIVITY_WARN', String(error?.message || error)));
  }

  return { requestId, status:actionStatus, activity };
}

async function handleSmartHomeRequest(req, res) {
  res.setHeader('Cache-Control','no-store, no-cache, must-revalidate, max-age=0');
  if (req.method !== 'POST') return res.status(405).json({ok:false,error:'method-not-allowed'});

  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  let session;
  try {
    const botToken = resolveTelegramBotToken(process.env);
    session = authorizeWithSession(
      req,
      body.initData,
      (value) => auth(value, botToken),
      { botToken }
    );
  } catch (error) {
    return res.status(status(error)).json({ok:false,error:String(error?.message || error)});
  }

  const operation = String(body.operation || 'list');
  try {
    if (operation === 'list') {
      return res.status(200).json({ok:true,actor:session.actor,...await home(Boolean(body.force),{
        env:process.env,
        fetchImpl:globalThis.fetch,
      })});
    }

    if (operation === 'telegram-light-settings' || operation === 'telegram-light-enable') return require('./telegram-light.cjs').setup(req,res,session);

    if (operation === 'switch') {
      const result = await switchSmartHomeDevice(body.deviceId, body.deviceName, body.value, session.actor);
      return res.status(200).json({ok:true,...result});
    }

    if (operation === 'capability') {
      const result = await runSmartHomeCapability(
        body.deviceId,
        body.deviceName,
        body.capabilityType,
        body.instance,
        body.value,
        session.actor
      );
      return res.status(200).json({ok:true,...result});
    }

    if (operation === 'scenario') {
      if (session.actor !== 'Рустам') {
        return res.status(403).json({ok:false,error:'smart-home-scenarios-forbidden'});
      }
      const scenarioId = cleanId(body.scenarioId,'scenario-id');
      const result = await yandex('/scenarios/' + encodeURIComponent(scenarioId) + '/actions',{method:'POST'});
      cache = null;
      cacheAt = 0;
      return res.status(200).json({ok:true,requestId:String(result?.request_id || '')});
    }

    return res.status(400).json({ok:false,error:'bad-operation'});
  } catch (error) {
    console.error('RUDI_SMART_HOME_ERROR', session.actor, operation, String(error?.message || error));
    return res.status(status(error)).json({ok:false,error:String(error?.message || error)});
  }
}

module.exports = {
  handleSmartHomeRequest,
  readSmartHomeSnapshot: home,
  switchSmartHomeDevice,
  runSmartHomeCapability,
  isCameraDevice,
  observeCameraStatus,
  yandex,
  isTransientYandexError,
  readDeviceOnOffState,
};
