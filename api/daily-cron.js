const { isCronRequestAuthorized } = require('./cron-auth.cjs');
const { runDailyOrchestrator } = require('./daily-orchestrator.cjs');
const { recordDailyCronState } = require('./daily-cron-state.cjs');
const { finalizeOutstandingForAll } = require('./habit-rules.cjs');

const DAILY_CRON_TIMEOUT_MS = 270000;
function withTimeout(promise, timeoutMs = DAILY_CRON_TIMEOUT_MS) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('daily-cron-timeout')), Math.max(1000, Number(timeoutMs) || DAILY_CRON_TIMEOUT_MS));
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function recordStateSafe(state) {
  // Retry the identical status, not the job.
  for (let attempt=0;attempt<2;attempt++) {
    try { return await recordDailyCronState(state); }
    catch (error) {
      console.error('RUDI_DAILY_CRON_STATE_ERROR', String(error?.message || error));
    }
  }
  return null;
}

// Do not end the serverless response before persisting the terminal status.
function createBufferedCronResponse(res) {
  const headers = new Map();
  let kind = '', body;
  const response = {
    statusCode: 200, headersSent: false, writableEnded: false,
    status(code) { this.statusCode = code; return this; },
    setHeader(name, value) { headers.set(String(name).toLowerCase(), { name, value }); return this; },
    getHeader(name) { return headers.get(String(name).toLowerCase())?.value; },
    removeHeader(name) { headers.delete(String(name).toLowerCase()); },
    json(value) { kind='json'; body=value; this.headersSent=true; this.writableEnded=true; return this; },
    send(value) { kind='send'; body=value; this.headersSent=true; this.writableEnded=true; return this; },
    end(value) { kind='end'; body=value; this.headersSent=true; this.writableEnded=true; return this; },
  };
  return {
    response,
    flush(fallback, failed=false) {
      for (const {name,value} of headers.values()) res.setHeader?.(name,value);
      const status = failed && response.statusCode < 400 ? 503 : response.statusCode;
      const target = res.status(status);
      if (kind === 'send' && typeof target.send === 'function') return target.send(body);
      if (kind === 'end' && typeof target.end === 'function') return target.end(body);
      return target.json(kind ? body : fallback);
    },
  };
}

async function handler(req, res) {
  const startedAt = new Date();
  const authorized = isCronRequestAuthorized(req);
  if (!authorized) {
    console.warn('RUDI_DAILY_CRON_UNAUTHORIZED');
    return res.status(401).json({ ok: false, error: 'unauthorized-cron' });
  }
  const initial = await recordStateSafe({
    status: 'started',
    authorized: true,
    startedAt,
    finishedAt: null,
  });
  if (!initial) return res.status(503).json({ ok:false, error:'daily-cron-state-unavailable' });
  const buffered = createBufferedCronResponse(res);

  try {
    const work = (async () => {
      try {
        const habitFinalization=await finalizeOutstandingForAll();
        console.log('RUDI_HABIT_DAILY_FINALIZATION', JSON.stringify(habitFinalization));
      } catch (error) {
        console.error('RUDI_HABIT_DAILY_FINALIZATION_ERROR', String(error?.message || error));
      }
      return runDailyOrchestrator(req, buffered.response);
    })();
    const result = await withTimeout(work);
    const failed = buffered.response.statusCode >= 400 || result?.runtime?.ok === false || Boolean(result?.failures?.length);
    const error = failed ? (result?.failures?.map(row => row.section+': '+row.error).join('; ') || 'daily-runtime-failed') : null;
    const terminal = await recordStateSafe({
      status: failed ? 'failed' : 'completed',
      authorized: true,
      startedAt,
      finishedAt: new Date(),
      error,
    });
    if (!terminal) return res.status(503).json({ok:false,error:'daily-cron-final-state-unavailable'});
    return buffered.flush(result?.runtime || result, failed);
  } catch (error) {
    await recordStateSafe({
      status: 'failed',
      authorized: true,
      startedAt,
      finishedAt: new Date(),
      error: String(error?.message || error),
    });
    console.error('RUDI_DAILY_CRON_ERROR', String(error?.message || error));
    return res.status(503).json({ok:false,error:'daily-cron-failed'});
  }
}

module.exports = handler;
module.exports.recordStateSafe = recordStateSafe;
module.exports.withTimeout = withTimeout;
module.exports.createBufferedCronResponse = createBufferedCronResponse;
module.exports.DAILY_CRON_TIMEOUT_MS = DAILY_CRON_TIMEOUT_MS;
