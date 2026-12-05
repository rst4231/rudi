const { withD1ReadCoalescing } = require('./d1-state-client.cjs');
const handleHomeNote = require('./home-note.cjs');
const { handleWalletLogo } = require('./wallet-logo.cjs');
const handleCalendarDaySummary = require('./calendar-day-summary.cjs');
const handleMeditation = require('./meditation.cjs');
const { stripStagePriceLines, compactEventTelegramRequest } = require('./event-text-sanitizer.cjs');
const { maybeSendEventImages } = require('./event-images.cjs');
const { runWithCronSecretHidden, installGlobalTelegramFetchGuard } = require('./runtime-guard.cjs');
const { resolveTelegramBotToken } = require('./products-bought.cjs');
const {
  handleTelegramTopicRequest,
  isRemovedCoupleTopicUpdate,
  sanitizeHealthPayload,
} = require('./topic-maintenance.cjs');
const { isAliceShoppingLaunch, buildAliceShoppingLaunchResponse } = require('./alice-shopping-response.cjs');
const { handleAliceSupplement } = require('./alice-supplements.cjs');
const { shouldIgnorePassiveTelegramMessage, isEmptyAliceShoppingRequest, isAliceClearIntent, markProductsRuntimeStale } = require('./products-state.cjs');
const {
  isProductsTopicUpdate, cleanAliceProductText, getAliceProductDeleteTarget, splitAliceProductItems,
  isAliceProductListQuery, buildAliceProductListResponse,
  buildAliceProductAddedResponse, buildAliceProductDeletedResponse, buildAliceNoSharedListResponse,
} = require('./products-chat.cjs');
const { isCronRequestAuthorized } = require('./cron-auth.cjs');
const { isGitHubActionsRequestAuthorized } = require('./github-actions-oidc.cjs');
const { getTopicMaintenanceCache } = require('./stateful-cache.cjs');
const { buildHealthPayload } = require('./control-plane-health.cjs');
const { createRudiStateClient } = require('./rudi-state-client.cjs');
const handlePersonalCenter = require('./personal-center-handler.cjs');
const handlePersonalCenterCron = require('./personal-center-cron-handler.cjs');
const { migrateD1ToVercel, storageMigrationStatus, rollbackStorageToD1, isMigrationAuthorized } = require('./d1-to-vercel-migration.cjs');
const { scheduleCarNoteTelegram } = require('./car-notes-telegram.cjs');
const { scheduleSmartSaveTelegram } = require('./smart-saves-telegram.cjs');
const { handleSmartHomeRequest, readSmartHomeSnapshot } = require('./smart-home-client.cjs');
const { evaluateHumidityAlert } = require('./smart-home-humidity-alert.cjs');
const { evaluateTemperatureAlert } = require('./smart-home-temperature-alert.cjs');
const { readUiPreferences } = require('./ui-preferences-store.cjs');
const { handleHabitReminderCron } = require('./habit-reminder.cjs');
const { handleWeatherRequest } = require('./weather.cjs');
const { handleBirthdayGreeting } = require('./birthday-greeting.cjs');
const { handleCarRequest } = require('./car-client.cjs');
const { handleCarDeviceRequest } = require('./car-device.cjs');
const { handleRecommendations } = require('./recommendations.cjs');
const {
  handleFeedbackCallback,
  cleanupLegacyFeedbackKeyboards,
  parseFeedbackCleanupMessageIds,
} = require('./feedback-analytics.cjs');
const { runWithPublicationContext } = require('./section-controls.cjs');
const { recordEventSourceState } = require('./event-source-state.cjs');
const {
  readProductList: readSharedProductList,
  addProducts: addSharedProducts,
  removeProductByText: removeSharedProductByText,
  clearProducts: clearSharedProducts,
} = require('./product-list-store.cjs');

let runtimeHandler;

function sanitizeStagePriceText(text) {
  return stripStagePriceLines(text);
}

const nativeFetch = globalThis.fetch.bind(globalThis);
globalThis.__RUDI_RECORD_EVENT_SOURCE_STATE__ = (sourceId, dateKey, result) => recordEventSourceState(sourceId, dateKey, result);
globalThis.fetch = async function stageSafeFetch(input, init = {}) {
  const url = typeof input === 'string' || input instanceof URL ? String(input) : input?.url || '';
  if (!url.includes('api.telegram.org/')) return nativeFetch(input, init);
  let nextInit = init;
  try {
    if (typeof init.body === 'string') {
      const body = JSON.parse(init.body);
      if (typeof body?.text === 'string' && body.text.includes('Stage StandUp Club')) nextInit = { ...init, body: JSON.stringify({ ...body, text: sanitizeStagePriceText(body.text) }) };
    } else if (init.body instanceof URLSearchParams) {
      const text = init.body.get('text');
      if (typeof text === 'string' && text.includes('Stage StandUp Club')) { const body = new URLSearchParams(init.body); body.set('text', sanitizeStagePriceText(text)); nextInit = { ...init, body }; }
    }
  } catch (error) { console.error('RUDI_STAGE_PRICE_SANITIZER_ERROR', error); }
  nextInit = compactEventTelegramRequest(nextInit);
  try {
    await maybeSendEventImages(input, nextInit, {
      fetchImpl: nativeFetch,
      sendTelegram: (eventInput, eventInit) => handleTelegramTopicRequest(eventInput, eventInit, { fetchImpl: nativeFetch }),
    });
  } catch (error) {
    console.error('RUDI_EVENT_IMAGES_ERROR', String(error?.message || error));
  }
  return handleTelegramTopicRequest(input, nextInit, { fetchImpl: nativeFetch });
};
installGlobalTelegramFetchGuard();

function getRuntimeHandler() {
  if (!runtimeHandler) {
    runtimeHandler = require('../runtime/generated-runtime.cjs');
    if (typeof runtimeHandler !== 'function') throw new Error('RUDI runtime did not export a handler function');
  }
  return runtimeHandler;
}

function getMoscowDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

async function runRuntime(req, res, runtime = getRuntimeHandler()) {
  const execute = () => {
    if (req.query?.route === 'telegram' && process.env.CRON_SECRET) return runWithCronSecretHidden(() => runtime(req, res));
    return runtime(req, res);
  };
  const isDailyRoute = req.query?.route === 'daily';
  if (isDailyRoute) {
    return runWithPublicationContext({ date: getMoscowDateKey(), settings: req.rudiSettings }, execute);
  }
  return execute();
}

async function runHealthWithoutCouple(req, res) {
  if (typeof res?.json !== 'function') return runRuntime(req, res);
  const originalJson = res.json.bind(res); res.json = (payload) => originalJson(sanitizeHealthPayload(payload));
  try { return await runRuntime(req, res); } finally { res.json = originalJson; }
}


// Shared shopping path for Alice's single commands and multi-command dialogue.
async function runAliceShoppingCommand(req,{chain=false,actor='Руди',lastAction=null,confirmation=null,confirmed=false,now=Date.now()}={}){
  const store=require('./product-list-store.cjs');
  const raw=String(req.body?.request?.command||req.body?.request?.original_utterance||'').trim();
  const cmd=raw.toLowerCase().replace(/ё/g,'е').replace(/^(?:(?:руди|алиса|пожалуйста)[,.:;\s-]+)+/u,'').trim();
  const say=(text,rest={})=>({response:{response:{text,tts:text,end_session:false}},mutation:false,...rest});
  const key=x=>store.keyOf(x).replace(/ё/g,'е');
  const validProduct=x=>typeof x==='string'&&x.length<=100&&/[\p{L}]/u.test(x)&&!/[?!.;:]/u.test(x)&&!/https?:|(?:^|\s)(?:не|завтра|послезавтра|сегодня|потом|когда|почему|зачем|кто|где|сколько|какой|какая|какие|какое|скажи|расскажи|проверь|забудь|отмена|добавь|запиши|удали|отметь|вопрос|настроение|голодание|прогулку|послание|сообщение|задачу|дело|расход|доход|заправку|заметку|вес|вишлист|календарь)(?:\s|$)/iu.test(x);
  async function apply(op,data){
    const result=await store.voiceProductChange(op,data,{now});
    if(result.conflict)return say('Список изменился. Ничего не менял. Повтори команду.');
    if(!result.changed)return say(op==='add'?'Эти продукты уже есть в списке. Ничего не добавил.':'Новых изменений нет.',{noChange:true});
    const undo=result.removed.length+result.added.length<=20?{type:'products',actor,added:result.added,removed:result.removed}:{type:'unsupported',actor};
    const msg=op==='clear'?'Очистил список покупок.':op==='delete'?'Удалил: '+result.removed.map(x=>x.text).join(', ')+'.':op==='correct'?'Исправил: '+result.added[0].text+'.':'Добавил: '+result.added.map(x=>x.text).join(', ')+'.';
    return say(msg,{mutation:true,undo});
  }
  if(confirmed&&confirmation){
    if(confirmation.actor!==actor)return say('Собеседник изменился. Операцию отменил.');
    if(confirmation.op==='clear'){
      const state=await readSharedProductList();
      if(state.version!==confirmation.version||state.items.length!==confirmation.count)return say('Список изменился. Ничего не удалил.');
      return apply('clear',{expected:state.items});
    }
    if(confirmation.op==='delete')return apply('delete',{expected:[confirmation.expected]});
    if(confirmation.op==='correct')return apply('correct',{expected:confirmation.expected,text:confirmation.text});
    if(confirmation.op==='add')return apply('add',{actor,items:confirmation.items});
    return say('Подтверждение устарело.');
  }
  if(isAliceProductListQuery(req)||/^(?:что (?:нужно|надо) купить|что у нас в списке|какие продукты купить|прочитай покупки)[.!?]*$/iu.test(cmd))
    return {response:buildAliceProductListResponse(req,await readSharedProductList()),mutation:false};
  if(/^(?:удали|убери|удалить|убрать)[.!]?$/u.test(cmd))return say('Какой продукт удалить? Назови его точное название.');
  if(/^(?:очисти|очистить|удали|убери|удалить|убрать) (?:(?:весь )?список(?: продуктов| покупок)?|все продукты|все покупки|все позиции|все)[.!]?$/u.test(cmd)){
    const state=await readSharedProductList();
    if(!state.items.length)return say('Список уже пуст.');
    return say('Очистить весь список покупок? Позиций: '+state.items.length+'. Скажи да или нет.',{confirmation:{op:'clear',actor,version:state.version,count:state.items.length}});
  }
  const correction=cmd.match(/^(?:нет[, ]+)?не (.+?)[, ]+а (.+?)[.!]?$/u)||cmd.match(/^(?:замени|исправь) (.+?) на (.+?)[.!]?$/u);
  if(correction){
    const from=correction[1].trim(),to=correction[2].trim();
    if(!validProduct(to)||lastAction?.type!=='products'||lastAction.actor!==actor)return say('Могу исправить только недавно добавленный голосом продукт. Ничего не изменил.');
    const matches=(lastAction.added||[]).filter(x=>key(x.text)===key(from));
    if(matches.length!==1)return say('Не нашёл такую позицию в последнем голосовом изменении. Ничего не изменил.');
    return say('Заменить '+matches[0].text+' на '+to+'? Скажи да или нет.',{confirmation:{op:'correct',actor,expected:matches[0],text:to}});
  }
  const deletion=getAliceProductDeleteTarget(req)||cmd.match(/^(?:вычеркни|убери|удали) (.+)$/u)?.[1];
  if(deletion){
    const target=String(deletion).replace(/\s+из (?:общего )?списка(?: продуктов| покупок)?$/iu,'').trim().replace(/[.!]$/u,'');
    if(!target||!validProduct(target))return say('Назови точное название продукта, который нужно удалить.');
    const state=await readSharedProductList(),exact=state.items.filter(x=>key(x.text)===key(target));
    if(exact.length!==1)return say('Не нашёл одну точную позицию «'+target+'». Назови ее как в списке.');
    return say('Удалить '+exact[0].text+' из покупок? Скажи да или нет.',{confirmation:{op:'delete',actor,expected:exact[0]}});
  }
  const explicitAdd=/^(?:добавь|добавить|купи|купить)(?:\s+|$)/u.test(cmd);
  if(!explicitAdd)return null;
  if(/[?]/u.test(raw)||/^(?:добавь|добавить|купи|купить)(?:\s+(?:продукты|в список(?: продуктов)?))?[.!?]*$/u.test(cmd))return say('Назови продукт, который нужно добавить.');
  const items=splitAliceProductItems(req);
  if(!items.length||items.length>12||!items.every(validProduct)||!cleanAliceProductText(req))return say('Не уверен, что это продукты. Назови их отдельно. Ничего не добавил.');
  if(items.some(x=>store.categorizeProduct(x)==='Другое'))return say('Добавить в покупки: '+items.join(', ')+'? Скажи да или нет.',{confirmation:{op:'add',actor,items}});
  return apply('add',{actor,items});
}

async function handler(req, res) {
  try {
    if (req.query?.route === 'year-recap') return require('./year-recap.cjs')(req,res);
    if (req.query?.route === 'cbt') return require('./cbt-handler.cjs')(req,res);
    if (req.query?.route === 'shared-notes') return require('./shared-notes.cjs')(req,res);
    if (req.query?.route === 'home-note') return handleHomeNote(req, res);
    if (req.query?.route === 'duel-game') return require('./duel-game.cjs')(req,res);
    if (req.query?.route === 'battleship-game') return require('./battleship-game.cjs')(req,res);
    if (req.query?.route === 'game-status') return require('./game-status.cjs')(req,res);
    if (req.query?.route === 'personal-center') return handlePersonalCenter(req, res);
    if (req.query?.route === 'personal-center-cron') return handlePersonalCenterCron(req, res);
    if (['retired-crypto','crypto-live-cron','crypto-live-runner','crypto-monitor-cron','crypto-signals-cron','crypto-algorithms-cron'].includes(req.query?.route)) {
      res.setHeader?.('Cache-Control','no-store');
      return res.status(410).json({ok:false,error:'feature-retired'});
    }
    if (req.query?.route === 'poster-proxy') return require('./poster-proxy.cjs')(req, res);
    if (req.query?.route === 'wallet-logo') return handleWalletLogo(req, res);
    if (req.query?.route === 'calendar-entertainment') {
      if(req.method!=='GET')return res.status(405).json({ok:false,error:'method-not-allowed'});
      try {
        const result=await require('./calendar-entertainment.cjs').month(req.query?.month);
        res.setHeader('Cache-Control','private, max-age=300');
        return res.status(200).json(result);
      }catch(error){
        console.error('RUDI_CALENDAR_ENTERTAINMENT_ERROR',String(error?.message||error));
        return res.status(503).json({ok:false,error:'calendar-entertainment-unavailable'});
      }
    }
    if (req.query?.route === 'calendar-day-summary') return handleCalendarDaySummary(req, res);
    if (req.query?.route === 'meditation') return handleMeditation(req, res);
    if (req.query?.route === 'luma-climate') return require('./luma-climate.cjs').handleLumaClimate(req, res);
    if (req.query?.route === 'smart-home') return handleSmartHomeRequest(req, res);
    if (req.query?.route === 'smart-home-humidity-cron') {
      const authorized = isCronRequestAuthorized(req) || await isGitHubActionsRequestAuthorized(req, {
        audience: 'rudi-smart-home-humidity',
        workflowRef: 'rst4231/rudi/.github/workflows/smart-home-humidity-alert.yml@refs/heads/main',
      });
      if (!authorized) {
        console.warn('RUDI_HUMIDITY_CRON_UNAUTHORIZED');
        return res.status(401).json({ ok: false, error: 'unauthorized-cron' });
      }
      try {
        const snapshot = await readSmartHomeSnapshot(true, {
          env: process.env,
          fetchImpl: globalThis.fetch,
          observeCamera: false,
        });
        const preferenceReads = new Map();
        const readClimatePreferences = (actor, options) => {
          if (!preferenceReads.has(actor)) preferenceReads.set(actor, readUiPreferences(actor, options));
          return preferenceReads.get(actor);
        };
        const result = await evaluateHumidityAlert(snapshot, {
          readUiPreferencesImpl: readClimatePreferences,
          env: process.env,
          fetchImpl: globalThis.fetch,
        });
        console.log('RUDI_HUMIDITY_CRON_RESULT', JSON.stringify({
          humidity: result.humidity,
          sent: result.sent,
          skipped: result.skipped,
        }));
        const temperatureAlert = await evaluateTemperatureAlert(snapshot, {
          readUiPreferencesImpl: readClimatePreferences,
          env: process.env,
          fetchImpl: globalThis.fetch,
        });
        console.log('RUDI_TEMPERATURE_CRON_RESULT', JSON.stringify({
          temperature: temperatureAlert.temperature,
          condition: temperatureAlert.condition,
          sent: temperatureAlert.sent,
          skipped: temperatureAlert.skipped,
        }));
        return res.status(200).json({ ok: true, ...result, temperatureAlert });
      } catch (error) {
        console.error('RUDI_HUMIDITY_CRON_ERROR', String(error?.message || error));
        return res.status(500).json({ ok: false, error: 'humidity-check-failed' });
      }
    }
    if (req.query?.route === 'shared-task-reminders-cron') {
      if (req.method !== 'GET') return res.status(405).json({ok:false,error:'method-not-allowed'});
      const authorized=await isGitHubActionsRequestAuthorized(req,{
        audience:'rudi-shared-task-reminders',
        workflowRef:'rst4231/rudi/.github/workflows/shared-task-reminders.yml@refs/heads/main'
      });
      if(!authorized)return res.status(401).json({ok:false,error:'unauthorized-cron'});
      try{
        const {runSharedTaskReminders}=require('./shared-task-reminders.cjs');
        const result=await runSharedTaskReminders();
        return res.status(result.ok?200:503).json(result);
      }catch(error){
        console.error('RUDI_SHARED_TASK_CRON_ERROR',String(error?.message||error));
        return res.status(503).json({ok:false,error:'shared-task-reminder-failed'});
      }
    }
    if (req.query?.route === 'habit-reminder-cron') return handleHabitReminderCron(req, res);
    if (req.query?.route === 'weather') return handleWeatherRequest(req, res);
    if (req.query?.route === 'birthday-greeting') return handleBirthdayGreeting(req, res);
    if (req.query?.route === 'car') return handleCarRequest(req, res);
    if (req.query?.route === 'car-device') return handleCarDeviceRequest(req, res);
    if (req.query?.route === 'uni-mileage') return require('./car-uni-mileage.cjs').handleUniMileageRequest(req,res);
    if (req.query?.route === 'recommendations') return handleRecommendations(req, res);
    if (req.query?.route === 'telegram') {
      if (await require('./telegram-light.cjs').handle(req,{token:resolveTelegramBotToken(process.env),fetchImpl:nativeFetch,env:process.env})) return res.status(200).json({ok:true,handled:'telegram-light'});
      if (await handleFeedbackCallback(req, { token: resolveTelegramBotToken(process.env), fetchImpl: nativeFetch, env: process.env })) {
        return res.status(200).json({ ok: true, handled: 'feedback' });
      }
      if (isRemovedCoupleTopicUpdate(req)) return res.status(200).json({ ok: true, ignored: 'removed-couple-topic' });
      if (isProductsTopicUpdate(req)) {
        return res.status(200).json({ ok: true, ignored: 'products-topic-silent' });
      }
      if (scheduleCarNoteTelegram(req, { token: resolveTelegramBotToken(process.env), fetchImpl: nativeFetch, env: process.env })) return res.status(200).json({ ok: true, handled: 'car-note', pending: true });
      if (scheduleSmartSaveTelegram(req, { token: resolveTelegramBotToken(process.env), fetchImpl: nativeFetch, env: process.env })) return res.status(200).json({ ok: true, handled: 'smart-save', pending: true });
      if (shouldIgnorePassiveTelegramMessage(req)) return res.status(200).json({ ok: true, ignored: 'passive-chat-message' });
      return await runRuntime(req, res);
    }

    if (req.query?.route === 'alice-shopping') {
      const supplementResponse = await handleAliceSupplement(req,{shoppingAction:runAliceShoppingCommand});
      if (supplementResponse) return res.status(200).json(supplementResponse);
      if (isEmptyAliceShoppingRequest(req)||isAliceShoppingLaunch(req)||req.body?.request?.type!=='SimpleUtterance') return res.status(200).json(buildAliceShoppingLaunchResponse(req));
      const text='Не смог распознать просьбу. Ничего не изменил. Спроси о покупках, календаре или другой функции Руди.';
      return res.status(200).json({response:{text,tts:text,end_session:false},version:req.body?.version||'1.0'});
    }

    if (req.query?.route === 'daily') {
      if (!isCronRequestAuthorized(req)) return res.status(401).json({ ok: false, error: 'unauthorized-cron' });
      let runtimeResult; try { runtimeResult = await runRuntime(req, res); } finally { markProductsRuntimeStale(); }
      return runtimeResult;
    }
    if (req.query?.route === 'storage-migrate') {
      if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ok:false,error:'method-not-allowed'});
      if (!isMigrationAuthorized(req,process.env)) return res.status(404).json({ok:false,error:'not-found'});
      try {
        const operation=String(req.query?.operation||'migrate').trim();
        if(operation==='status') return res.status(200).json({ok:true,...await storageMigrationStatus({env:process.env})});
        if(operation==='rollback') return res.status(200).json({ok:true,marker:await rollbackStorageToD1({env:process.env})});
        const migration=await migrateD1ToVercel({env:process.env,fetchImpl:nativeFetch,force:String(req.query?.force||'')==='1'});
        console.info('RUDI_D1_TO_VERCEL_MIGRATION',JSON.stringify({status:migration.status,source:migration.source?.rows,destination:migration.destination?.rows,checks:migration.checks}));
        return res.status(migration.status==='complete'||migration.status==='already-complete'?200:500).json({ok:true,migration});
      } catch (error) {
        console.error('RUDI_D1_TO_VERCEL_MIGRATION_ERROR',String(error?.message||error),JSON.stringify(error?.detail||null));
        return res.status(500).json({ok:false,error:String(error?.message||'migration-failed'),detail:error?.detail||null});
      }
    }
    if (req.query?.route === 'storage-health') {
      if (req.method !== 'GET') return res.status(405).json({ ok: false, error: 'method-not-allowed' });
      try {
        const health = await createRudiStateClient({ env: process.env, fetchImpl: nativeFetch }).health();
        return res.status(health?.ok ? 200 : 503).json({
          ok:Boolean(health?.ok),storage:health?.storage||'',phase:health?.phase||'',primary:health?.primary||''
        });
      } catch (error) {
        console.error('RUDI_STORAGE_HEALTH_ERROR', String(error?.message || error));
        return res.status(503).json({ ok: false, error: 'rudi-storage-unavailable' });
      }
    }
    if (req.query?.route === 'health') {
      if (String(req.query?.cleanupFeedback || '') === '1') {
        const explicitMessageIds = parseFeedbackCleanupMessageIds(req.query?.messageIds);
        const feedbackCleanup = await cleanupLegacyFeedbackKeyboards({
          token: resolveTelegramBotToken(process.env),
          fetchImpl: nativeFetch,
          env: process.env,
          force: explicitMessageIds.length > 0,
          messageIds: explicitMessageIds,
        });
        return res.status(200).json({ ok: true, feedbackCleanup });
      }
      return res.status(200).json(await buildHealthPayload());
    }
    return await runRuntime(req, res);
  } catch (error) {
    console.error('RUDI_RUNTIME_ERROR', error);
    if (!res.headersSent) return res.status(500).json({ ok: false, error: String(error?.message || error) });
  }
}

module.exports = withD1ReadCoalescing(handler);
module.exports.runRuntime = runRuntime;
module.exports.runHealthWithoutCouple = runHealthWithoutCouple;
module.exports.sanitizeStagePriceText = sanitizeStagePriceText;
