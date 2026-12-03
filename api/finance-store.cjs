const { createStrictRuntimeCache } = require('./strict-runtime-cache.cjs');
const { randomUUID, createHash } = require('node:crypto');
const categoryLimits = require('../public/finance-category-limits.js');

const NAMESPACE = 'rudi-household-finances-v1';
const TTL_SECONDS = 60 * 60 * 24 * 3650;
const STATE_KEY = 'shared';
const DEFAULT_CATEGORIES = Object.freeze([
  { id: 'default-housing', name: 'Жильё', icon: '🏠' },
  { id: 'default-transport', name: 'Транспорт', icon: '🚗' },
  { id: 'default-food', name: 'Еда', icon: '🍽️' },
  { id: 'default-entertainment', name: 'Развлечения', icon: '🎬' },
  { id: 'default-shopping', name: 'Покупки', icon: '🛍️' },
]);
const DEFAULT_CATEGORY_LABELS = Object.freeze({
  'жилье': ['Аренда','ЖКХ','Интернет','Ремонт','Мебель'],
  'транспорт': ['Бензин','Паркинг','Поезд','Самолёт','Такси'],
  'еда': ['Продукты','Кафе','Ресторан','Доставка','Кофе'],
  'развлечения': ['Кино','Подписки','Концерт','Игры','Отдых'],
  'покупки': ['Одежда','Техника','Дом','Маркетплейс','Подарки'],
});
let mutationTail = Promise.resolve();

function cacheOf(options = {}) {
  return options.financeCache || options.cache || createStrictRuntimeCache({
    namespace: NAMESPACE,
    ...(options.cacheOptions || {}),
  });
}
function cleanActor(value) {
  const actor = String(value || '').trim();
  if (!['Рустам', 'Диана'].includes(actor)) throw new Error('finance-actor-invalid');
  return actor;
}
function cleanMonth(value) {
  const month = String(value || '').trim();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('finance-month-invalid');
  const year = Number(month.slice(0, 4));
  if (year < 2020 || year > 2100) throw new Error('finance-month-invalid');
  return month;
}
function cleanMoney(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 100000000) throw new Error('finance-amount-invalid');
  return Math.round(number * 100) / 100;
}
function cleanSignedMoney(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < -100000000 || number > 100000000) throw new Error('finance-amount-invalid');
  return Math.round(number * 100) / 100;
}
function cleanText(value, max = 140, { required = false } = {}) {
  const text = String(value || '').trim().replace(/\s+/g, ' ').slice(0, max);
  if (required && !text) throw new Error('finance-text-required');
  return text;
}
function cleanIcon(value) {
  return String(value || '').trim().slice(0, 12) || '💳';
}
function cleanCurrency(value) {
  const code = String(value || 'RUB').trim().toUpperCase();
  if (!['RUB','USD','EUR','USDT','BTC','ETH'].includes(code)) throw new Error('finance-currency-invalid');
  return code;
}
function cleanAssetAmount(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 1000000000000) throw new Error('finance-amount-invalid');
  return Math.round(number * 100000000) / 100000000;
}
function cleanWalletBalance(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < -1000000000000 || number > 1000000000000) throw new Error('finance-amount-invalid');
  return Math.round(number * 100000000) / 100000000;
}
function cleanOccurredAt(value, fallback = Date.now()) {
  const date = new Date(value || fallback);
  if (Number.isNaN(date.getTime())) throw new Error('finance-date-invalid');
  return date.toISOString();
}
function financeCategoryKey(value) {
  return String(value || '').trim().toLocaleLowerCase('ru-RU').replace(/ё/g, 'е').replace(/\s+/g, ' ');
}
function cleanExpenseLabel(value) {
  return cleanText(value, 32);
}
function defaultExpenseLabels(name) {
  return [...(DEFAULT_CATEGORY_LABELS[financeCategoryKey(name)] || [])];
}
function cleanExpenseLabels(value, name = '') {
  const raw = Array.isArray(value) ? value : [];
  const source = raw.length ? raw : defaultExpenseLabels(name);
  const out = [];
  const seen = new Set();
  for (const item of source) {
    const label = cleanExpenseLabel(item);
    const key = financeCategoryKey(label);
    if (!label || seen.has(key)) continue;
    seen.add(key);
    out.push(label);
    if (out.length >= 20) break;
  }
  return out;
}
function defaultCategories() {
  return DEFAULT_CATEGORIES.map((row) => ({ ...row, note: '', monthlyLimit: 0, currency: 'RUB', labels: cleanExpenseLabels([], row.name), archived: false, createdAt: '' }));
}
function cleanSharedItems(value = []) {
  const out = [];
  const seen = new Set();
  for (const raw of Array.isArray(value) ? value : []) {
    try {
      const title = cleanText(raw?.title, 60, { required: true });
      const fallbackId = 'shared-' + String(out.length + 1);
      const id = cleanText(raw?.id, 100) || fallbackId;
      if (seen.has(id)) continue;
      out.push({ id, title, amount: cleanMoney(raw?.amount || 0) });
      seen.add(id);
      if (out.length >= 24) break;
    } catch (_) {}
  }
  return out;
}
function splitAmounts(rent, utilities, items = []) {
  const extras = cleanSharedItems(items).reduce((sum, row) => sum + Number(row.amount || 0), 0);
  const total = Math.round((cleanMoney(rent) + cleanMoney(utilities) + extras) * 100) / 100;
  const diana = Math.round(total * 40) / 100;
  const rustam = Math.round((total - diana) * 100) / 100;
  return { total, diana, rustam };
}
function personalAmounts(income, expenses) {
  const cleanIncome = cleanMoney(income);
  const cleanExpenses = cleanMoney(expenses);
  return { income: cleanIncome, expenses: cleanExpenses, balance: Math.round((cleanIncome - cleanExpenses) * 100) / 100 };
}
function cleanObligations(value = []) {
  const out = [];
  const seen = new Set();
  for (const raw of Array.isArray(value) ? value : []) {
    try {
      const id = cleanText(raw?.id || randomUUID(), 100, { required: true });
      if (seen.has(id)) continue;
      const title = cleanText(raw?.title, 80, { required: true });
      const amount = cleanMoney(raw?.amount || 0);
      if (amount <= 0) continue;
      const day = Math.max(1, Math.min(31, Math.round(Number(raw?.day || 1))));
      const paidMonths = [];
      const paidSeen = new Set();
      for (const item of Array.isArray(raw?.paidMonths) ? raw.paidMonths : []) {
        try {
          const month = cleanMonth(item);
          if (!paidSeen.has(month)) { paidSeen.add(month); paidMonths.push(month); }
        } catch (_) {}
      }
      out.push({ id, title, amount, day, active: raw?.active !== false, paidMonths: paidMonths.slice(-48) });
      seen.add(id);
      if (out.length >= 60) break;
    } catch (_) {}
  }
  return out;
}
function cleanAnalystReport(value = {}) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const list = (items) => (Array.isArray(items) ? items : []).map((item) => cleanText(item, 500)).filter(Boolean).slice(0, 5);
  const createdAtRaw = String(source.createdAt || '').trim();
  const createdAtDate = createdAtRaw ? new Date(createdAtRaw) : null;
  return {
    summary: cleanText(source.summary, 1800),
    strengths: list(source.strengths),
    risks: list(source.risks),
    model: cleanText(source.model, 80),
    provider: cleanText(source.provider, 40),
    createdAt: createdAtDate && !Number.isNaN(createdAtDate.getTime()) ? createdAtDate.toISOString() : '',
  };
}
const HOUSING_ID='system-housing';
function housingPaidMonths(value){
 const months=[];for(const raw of Array.isArray(value)?value:[]){try{const month=cleanMonth(raw);if(!months.includes(month))months.push(month)}catch(_){}}
 return months.sort().slice(-48);
}
function planWithHousing(state,actor,month=''){
 const plan=state.plans[actor]||cleanPlan();
 const amounts=Object.fromEntries(Object.values(state.months||{}).map(row=>[row.month,splitAmounts(row.rent,row.utilities,row.items)[actor==='Диана'?'diana':'rustam']]));
 const selected=month||new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit'}).format(new Date());
 const obligations=plan.obligations.filter(row=>row.id!==HOUSING_ID);
 if(Object.keys(amounts).length)obligations.push({id:HOUSING_ID,title:'Жилье',amount:amounts[selected]||0,amountByMonth:amounts,day:plan.housingPaymentDay,active:true,paidMonths:plan.housingPaymentPaidMonths,locked:true});
 return {...plan,obligations};
}
function cleanPlan(value = {}) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const analystLastDate = /^\d{4}-\d{2}-\d{2}$/.test(String(source.analystLastDate || '')) ? String(source.analystLastDate) : '';
  const analystDailyCount = Math.min(2, Math.max(0, Math.trunc(Number(source.analystDailyCount ?? (analystLastDate && source.analystLastReport?.summary ? 1 : 0)) || 0)));

  return {
    reserve: cleanMoney(source.reserve || 0),
    weeklyLimit: cleanMoney(source.weeklyLimit ?? 0),
    goalTitle: cleanText(source.goalTitle, 80),
    goalCurrent: cleanMoney(source.goalCurrent || 0),
    goalTarget: cleanMoney(source.goalTarget || 0),
    goalDeadline: /^\d{4}-\d{2}-\d{2}$/.test(String(source.goalDeadline||'')) && !Number.isNaN(new Date(String(source.goalDeadline)+'T12:00:00').getTime()) ? String(source.goalDeadline) : '',
    goalMonthlyContribution: cleanMoney(source.goalMonthlyContribution || 0),
    expectedMonthlyIncome: source.expectedMonthlyIncome === undefined || source.expectedMonthlyIncome === null || source.expectedMonthlyIncome === '' ? null : cleanMoney(source.expectedMonthlyIncome),
    expectedIncomeDay: source.expectedIncomeDay === undefined || source.expectedIncomeDay === null || source.expectedIncomeDay === '' ? null : (Number.isInteger(Number(source.expectedIncomeDay)) && Number(source.expectedIncomeDay)>=1 && Number(source.expectedIncomeDay)<=31 ? Number(source.expectedIncomeDay) : null),
    monthlyPlanApplied: /^20\d{2}-(0[1-9]|1[0-2])$/.test(String(source.monthlyPlanApplied?.month||''))&&/^[a-f0-9]{64}$/.test(String(source.monthlyPlanApplied?.idHash||''))?{month:source.monthlyPlanApplied.month,idHash:source.monthlyPlanApplied.idHash,at:String(source.monthlyPlanApplied.at||'')}:null,
    plannedMonthlyVariableExpenses: source.plannedMonthlyVariableExpenses === undefined || source.plannedMonthlyVariableExpenses === null || source.plannedMonthlyVariableExpenses === '' ? null : cleanMoney(source.plannedMonthlyVariableExpenses),
    obligations: cleanObligations(source.obligations).filter(row=>row.id!==HOUSING_ID),
    housingPaymentDay: Number.isInteger(Number(source.housingPaymentDay))&&Number(source.housingPaymentDay)>=1&&Number(source.housingPaymentDay)<=31?Number(source.housingPaymentDay):1,
    housingPaymentPaidMonths: housingPaidMonths(source.housingPaymentPaidMonths),
    analystLastDate,
    analystDailyCount,
    analystLastReport: cleanAnalystReport(source.analystLastReport),
    updatedAt: String(source.updatedAt || ''),
  };
}
function cleanCapitalValue(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < -1000000000000 || number > 1000000000000) throw new Error('finance-amount-invalid');
  return Math.round(number * 100) / 100;
}
function cleanCapitalHistory(value = []) {
  const byDate = new Map();
  for (const raw of Array.isArray(value) ? value : []) {
    try {
      const date = String(raw?.date || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const updatedAtRaw = String(raw?.updatedAt || '').trim();
      const updatedAtDate = updatedAtRaw ? new Date(updatedAtRaw) : null;
      byDate.set(date, {
        date,
        totalRub: cleanCapitalValue(raw?.totalRub || 0),
        totalUsd: cleanCapitalValue(raw?.totalUsd || 0),
        updatedAt: updatedAtDate && !Number.isNaN(updatedAtDate.getTime()) ? updatedAtDate.toISOString() : '',
      });
    } catch (_) {}
  }
  return [...byDate.values()].sort((a, b) => String(a.date).localeCompare(String(b.date))).slice(-730);
}
function normalizeState(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const months = {};
  const rawMonths = source.months && typeof source.months === 'object' && !Array.isArray(source.months) ? source.months : {};
  for (const [rawMonth, rawRow] of Object.entries(rawMonths)) {
    let month;
    try { month = cleanMonth(rawMonth); } catch (_) { continue; }
    const row = rawRow && typeof rawRow === 'object' && !Array.isArray(rawRow) ? rawRow : {};
    let rent = 0, utilities = 0, items = [];
    try {
      rent = cleanMoney(row.rent || 0);
      utilities = cleanMoney(row.utilities || 0);
      items = cleanSharedItems(row.items);
    } catch (_) { continue; }
    const updatedAtRaw = String(row.updatedAt || '').trim();
    const updatedAtDate = updatedAtRaw ? new Date(updatedAtRaw) : null;
    months[month] = {
      month, rent, utilities, items,
      updatedAt: updatedAtDate && !Number.isNaN(updatedAtDate.getTime()) ? updatedAtDate.toISOString() : '',
      updatedBy: String(row.updatedBy || '').trim() === 'Рустам' ? 'Рустам' : '',
    };
  }

  const personal = { 'Рустам': {}, 'Диана': {} };
  const rawPersonal = source.personal && typeof source.personal === 'object' && !Array.isArray(source.personal) ? source.personal : {};
  for (const actor of Object.keys(personal)) {
    const rows = rawPersonal[actor] && typeof rawPersonal[actor] === 'object' && !Array.isArray(rawPersonal[actor]) ? rawPersonal[actor] : {};
    for (const [rawMonth, rawRow] of Object.entries(rows)) {
      let month;
      try { month = cleanMonth(rawMonth); } catch (_) { continue; }
      const row = rawRow && typeof rawRow === 'object' && !Array.isArray(rawRow) ? rawRow : {};
      let amounts;
      try { amounts = personalAmounts(row.income || 0, row.expenses || 0); } catch (_) { continue; }
      const updatedAtRaw = String(row.updatedAt || '').trim();
      const updatedAtDate = updatedAtRaw ? new Date(updatedAtRaw) : null;
      personal[actor][month] = {
        month, ...amounts,
        updatedAt: updatedAtDate && !Number.isNaN(updatedAtDate.getTime()) ? updatedAtDate.toISOString() : '',
        updatedBy: actor,
      };
    }
  }

  const plans = { 'Рустам': cleanPlan(), 'Диана': cleanPlan() };
  const rawPlans = source.plans && typeof source.plans === 'object' && !Array.isArray(source.plans) ? source.plans : {};
  for (const actor of Object.keys(plans)) {
    try { plans[actor] = cleanPlan(rawPlans[actor] || {}); } catch (_) { plans[actor] = cleanPlan(); }
  }

  const wallets = { 'Рустам': [], 'Диана': [] };
  const rawWallets = source.wallets && typeof source.wallets === 'object' && !Array.isArray(source.wallets) ? source.wallets : {};
  for (const actor of Object.keys(wallets)) {
    const rows = Array.isArray(rawWallets[actor]) ? rawWallets[actor] : [];
    const seen = new Set();
    for (const raw of rows) {
      try {
        const id = cleanText(raw?.id, 100, { required: true });
        if (seen.has(id)) continue;
        const createdAtRaw = String(raw?.createdAt || '');
        const createdAt = createdAtRaw ? new Date(createdAtRaw) : null;
        wallets[actor].push({
          id,
          name: cleanText(raw?.name, 48, { required: true }),
          icon: cleanIcon(raw?.icon || '💳'),
          currency: cleanCurrency(raw?.currency || 'RUB'),
          balance: cleanWalletBalance(raw?.balance || 0),
          cryptoPartial: raw?.cryptoPartial === true,
          cryptoSyncedAmount: Number.isFinite(Number(raw?.cryptoSyncedAmount)) && raw?.cryptoSyncedAmount !== '' && raw?.cryptoSyncedAmount != null ? cleanWalletBalance(raw.cryptoSyncedAmount) : null,
          type: raw?.type === 'credit' ? 'credit' : 'regular',
          creditLimit: cleanAssetAmount(raw?.creditLimit || 0),
          annualRate: Math.max(0, Math.min(1000, Number(raw?.annualRate || 0))),
          minimumPayment: cleanAssetAmount(raw?.minimumPayment || 0),
          archived: Boolean(raw?.archived),
          importSource: cleanText(raw?.importSource, 24),
          bankSyncFrom: /^\d{4}-\d{2}-\d{2}$/.test(String(raw?.bankSyncFrom || '')) ? String(raw.bankSyncFrom) : '',
          bankLastSyncAt: (() => { const d = raw?.bankLastSyncAt ? new Date(raw.bankLastSyncAt) : null; return d && !Number.isNaN(d.getTime()) ? d.toISOString() : ''; })(),
          createdAt: createdAt && !Number.isNaN(createdAt.getTime()) ? createdAt.toISOString() : '',
        });
        seen.add(id);
      } catch (_) {}
    }
  }

  const capitalHistory = { 'Рустам': [], 'Диана': [] };
  const rawCapitalHistory = source.capitalHistory && typeof source.capitalHistory === 'object' && !Array.isArray(source.capitalHistory) ? source.capitalHistory : {};
  for (const actor of Object.keys(capitalHistory)) {
    capitalHistory[actor] = cleanCapitalHistory(rawCapitalHistory[actor]);
  }

  const categories = { 'Рустам': [], 'Диана': [] };
  const rawCategories = source.categories && typeof source.categories === 'object' && !Array.isArray(source.categories) ? source.categories : {};
  for (const actor of Object.keys(categories)) {
    const rows = Array.isArray(rawCategories[actor]) ? rawCategories[actor] : defaultCategories();
    const seen = new Set();
    for (const raw of rows) {
      try {
        const id = cleanText(raw?.id, 100, { required: true });
        if (seen.has(id)) continue;
        const name = cleanText(raw?.name, 48, { required: true });
        const createdAtRaw = String(raw?.createdAt || '');
        const createdAt = createdAtRaw ? new Date(createdAtRaw) : null;
        categories[actor].push({
          id,
          name,
          icon: cleanIcon(raw?.icon),
          note: cleanText(raw?.note, 180),
          monthlyLimit: cleanMoney(raw?.monthlyLimit || 0),
          monthlyLimits: categoryLimits.normalize(raw?.monthlyLimits),
          currency: cleanCurrency(raw?.currency || 'RUB'),
          labels: cleanExpenseLabels(raw?.labels, name),
          archived: Boolean(raw?.archived),
          importSource: cleanText(raw?.importSource, 24),
          createdAt: createdAt && !Number.isNaN(createdAt.getTime()) ? createdAt.toISOString() : '',
        });
        seen.add(id);
      } catch (_) {}
    }
  }

  const personalExpenses = [];
  for (const raw of Array.isArray(source.personalExpenses) ? source.personalExpenses : []) {
    try {
      const actor = cleanActor(raw?.actor);
      const id = cleanText(raw?.id, 100, { required: true });
      const month = cleanMonth(raw?.month);
      const categoryId = cleanText(raw?.categoryId, 100, { required: true });
      const manualAdjustment = Boolean(raw?.manualAdjustment);
      const amount = manualAdjustment ? cleanSignedMoney(raw?.amount) : cleanMoney(raw?.amount);
      if ((!manualAdjustment && amount <= 0) || (manualAdjustment && Math.abs(amount) < 0.005) || !categories[actor].some((row) => row.id === categoryId)) continue;
      const createdAt = new Date(raw?.createdAt || Date.now());
      const updatedAt = new Date(raw?.updatedAt || raw?.createdAt || Date.now());
      const occurredAt = cleanOccurredAt(raw?.occurredAt || raw?.createdAt || Date.now());
      const rubAmount = manualAdjustment ? cleanSignedMoney(raw?.rubAmount ?? raw?.amount) : cleanMoney(raw?.rubAmount || raw?.amount);
      personalExpenses.push({
        id, actor, month, categoryId, amount,
        note: cleanText(raw?.note, 120),
        label: cleanExpenseLabel(raw?.label),
        walletId: manualAdjustment ? '' : cleanText(raw?.walletId, 100),
        sourceAmount: manualAdjustment ? 0 : cleanAssetAmount(raw?.sourceAmount || raw?.amount),
        sourceCurrency: manualAdjustment ? 'RUB' : cleanCurrency(raw?.sourceCurrency || 'RUB'),
        targetCurrency: manualAdjustment ? 'RUB' : cleanCurrency(raw?.targetCurrency || raw?.currency || 'RUB'),
        exchangeRate: manualAdjustment ? 1 : (Math.max(0, Number(raw?.exchangeRate || 1)) || 1),
        rubAmount,
        manualAdjustment,
        importKey: cleanText(raw?.importKey, 220),
        requestId: cleanText(raw?.requestId, 100),
        occurredAt,
        createdAt: Number.isNaN(createdAt.getTime()) ? new Date().toISOString() : createdAt.toISOString(),
        updatedAt: Number.isNaN(updatedAt.getTime()) ? new Date().toISOString() : updatedAt.toISOString(),
      });
    } catch (_) {}
  }

  const walletIncomes = [];
  for (const raw of Array.isArray(source.walletIncomes) ? source.walletIncomes : []) {
    try {
      const actor = cleanActor(raw?.actor);
      const id = cleanText(raw?.id, 100, { required: true });
      const month = cleanMonth(raw?.month);
      const walletId = cleanText(raw?.walletId, 100, { required: true });
      const amount = cleanAssetAmount(raw?.amount);
      if (amount <= 0 || !wallets[actor].some((row) => row.id === walletId)) continue;
      const currency = cleanCurrency(raw?.currency || wallets[actor].find((row) => row.id === walletId)?.currency || 'RUB');
      const rubAmount = cleanMoney(raw?.rubAmount || (currency === 'RUB' ? amount : 0));
      if (rubAmount <= 0) continue;
      const createdAt = new Date(raw?.createdAt || Date.now());
      const occurredAt = cleanOccurredAt(raw?.occurredAt || raw?.createdAt || Date.now());
      walletIncomes.push({
        id, actor, month, walletId, amount, currency,
        rubAmount,
        exchangeRate: Math.max(0, Number(raw?.exchangeRate || (currency === 'RUB' ? 1 : 0))) || 1,
        note: cleanText(raw?.note, 120),
        importKey: cleanText(raw?.importKey, 220),
        occurredAt,
        createdAt: Number.isNaN(createdAt.getTime()) ? new Date().toISOString() : createdAt.toISOString(),
      });
    } catch (_) {}
  }

  const walletTransfers = [];
  for (const raw of Array.isArray(source.walletTransfers) ? source.walletTransfers : []) {
    try {
      const actor = cleanActor(raw?.actor);
      const id = cleanText(raw?.id, 100, { required: true });
      const month = cleanMonth(raw?.month);
      const fromWalletId = cleanText(raw?.fromWalletId, 100, { required: true });
      const toWalletId = cleanText(raw?.toWalletId, 100, { required: true });
      if (fromWalletId === toWalletId) continue;
      const sourceWallet = wallets[actor].find((row) => row.id === fromWalletId);
      const targetWallet = wallets[actor].find((row) => row.id === toWalletId);
      if (!sourceWallet || !targetWallet) continue;
      const sourceAmount = cleanAssetAmount(raw?.sourceAmount);
      const targetAmount = cleanAssetAmount(raw?.targetAmount);
      const rubAmount = cleanMoney(raw?.rubAmount);
      if (sourceAmount <= 0 || targetAmount <= 0 || rubAmount <= 0) continue;
      const occurredAt = cleanOccurredAt(raw?.occurredAt || raw?.createdAt || Date.now());
      const createdAt = new Date(raw?.createdAt || Date.now());
      walletTransfers.push({
        id, actor, month, fromWalletId, toWalletId,
        sourceAmount, sourceCurrency: cleanCurrency(raw?.sourceCurrency || sourceWallet.currency),
        targetAmount, targetCurrency: cleanCurrency(raw?.targetCurrency || targetWallet.currency),
        sourceRate: Math.max(0, Number(raw?.sourceRate || 1)) || 1,
        targetRate: Math.max(0, Number(raw?.targetRate || 1)) || 1,
        rubAmount,
        note: cleanText(raw?.note, 120),
        importKey: cleanText(raw?.importKey, 220),
        balanceAdjustedSource: raw?.balanceAdjustedSource!==false,
        balanceAdjustedTarget: raw?.balanceAdjustedTarget!==false,
        occurredAt,
        createdAt: Number.isNaN(createdAt.getTime()) ? new Date().toISOString() : createdAt.toISOString(),
      });
    } catch (_) {}
  }

  const debts = [];
  for (const raw of Array.isArray(source.debts) ? source.debts : []) {
    try {
      const actor = cleanActor(raw?.actor);
      const direction = String(raw?.direction || '') === 'owed' ? 'owed' : String(raw?.direction || '') === 'owe' ? 'owe' : '';
      if (!direction) continue;
      const counterparty = cleanText(raw?.counterparty, 80, { required: true });
      const amount = cleanMoney(raw?.amount);
      if (amount <= 0) continue;
      const id = cleanText(raw?.id || '', 100) || randomUUID();
      const createdAt = new Date(raw?.createdAt || Date.now());
      const updatedAt = new Date(raw?.updatedAt || raw?.createdAt || Date.now());
      const payments = [];
      for (const payment of (Array.isArray(raw?.payments) ? raw.payments : []).slice(-120)) {
        try {
          const paymentAmount = cleanMoney(payment?.amount);
          if (paymentAmount <= 0) continue;
          const paymentDate = new Date(payment?.createdAt || Date.now());
          payments.push({
            id: cleanText(payment?.id || '', 100) || randomUUID(),
            amount: paymentAmount,
            createdAt: Number.isNaN(paymentDate.getTime()) ? new Date().toISOString() : paymentDate.toISOString(),
            ...(payment.cancelledAt?{cancelledAt:String(payment.cancelledAt)}:{}),
            ...(payment.archived?{archived:true}:{}),...(payment.dateOnly?{dateOnly:true}:{}),
          });
        } catch (_) {}
      }
      const paidAmount = Math.min(
        amount,
        raw?.paidAmount === undefined
          ? (Boolean(raw?.paid) ? amount : payments.filter(item=>!item.cancelledAt&&!item.archived).reduce((sum, item) => sum + Number(item.amount || 0), 0))
          : Math.max(cleanMoney(raw.paidAmount || 0),payments.filter(item=>!item.cancelledAt&&!item.archived).reduce((sum,item)=>sum+item.amount,0))
      );
      debts.push({
        id, actor, direction, counterparty, amount,
        note: cleanText(raw?.note, 140),
        paidAmount,
        payments,
        paid: paidAmount >= amount - 0.005,
        createdAt: Number.isNaN(createdAt.getTime()) ? new Date().toISOString() : createdAt.toISOString(),
        updatedAt: Number.isNaN(updatedAt.getTime()) ? new Date().toISOString() : updatedAt.toISOString(),
      });
    } catch (_) {}
  }

  return {
    initialized: Boolean(source.initialized),
    version: Math.max(0, Number(source.version || 0)),
    months, personal, plans, wallets, categories, personalExpenses, walletIncomes, walletTransfers, debts, capitalHistory,
  };
}
function expenseTotal(state, actor, month) {
  const safeActor = cleanActor(actor);
  const safeMonth = cleanMonth(month);
  return Math.round(
    (Array.isArray(state?.personalExpenses) ? state.personalExpenses : [])
      .filter((row) => row.actor === safeActor && row.month === safeMonth)
      .reduce((sum, row) => sum + Number(row.rubAmount || row.amount || 0), 0) * 100
  ) / 100;
}
function incomeTotal(state, actor, month) {
  const safeActor = cleanActor(actor);
  const safeMonth = cleanMonth(month);
  return Math.round(
    (Array.isArray(state?.walletIncomes) ? state.walletIncomes : [])
      .filter((row) => row.actor === safeActor && row.month === safeMonth)
      .reduce((sum, row) => sum + Number(row.rubAmount || 0), 0) * 100
  ) / 100;
}
function syncPersonalMonthExpenses(current, actor, month, updatedAt = new Date().toISOString()) {
  const safeActor = cleanActor(actor);
  const safeMonth = cleanMonth(month);
  const income = incomeTotal(current, safeActor, safeMonth);
  const expenses = expenseTotal(current, safeActor, safeMonth);
  return {
    ...current.personal,
    [safeActor]: {
      ...(current.personal[safeActor] || {}),
      [safeMonth]: { month: safeMonth, ...personalAmounts(income, expenses), updatedAt, updatedBy: safeActor },
    },
  };
}
function viewState(state, actor = '', month = '') {
  const normalized = normalizeState(state);
  const months = Object.values(normalized.months)
    .sort((a, b) => String(b.month).localeCompare(String(a.month)))
    .map((row) => ({ ...row, ...splitAmounts(row.rent, row.utilities, row.items) }));
  const safeActor = ['Рустам', 'Диана'].includes(String(actor || '').trim()) ? String(actor).trim() : '';
  const personalMonths = safeActor
    ? Object.values(normalized.personal[safeActor] || {})
        .map((row) => ({ ...row, ...personalAmounts(incomeTotal(normalized, safeActor, row.month), expenseTotal(normalized, safeActor, row.month)) }))
        .sort((a, b) => String(b.month).localeCompare(String(a.month)))
    : [];
  const wallets = safeActor ? [...(normalized.wallets[safeActor] || [])].filter((row) => !row.archived) : [];
  const allCategories = safeActor ? [...(normalized.categories[safeActor] || [])] : [];
  const categories = allCategories.filter((row) => !row.archived);
  const archivedCategories = allCategories.filter((row) => row.archived);
  const personalExpenses = safeActor
    ? normalized.personalExpenses.filter((row) => row.actor === safeActor).sort((a, b) => String(b.occurredAt || b.createdAt).localeCompare(String(a.occurredAt || a.createdAt)))
    : [];
  const walletIncomes = safeActor
    ? normalized.walletIncomes.filter((row) => row.actor === safeActor).sort((a, b) => String(b.occurredAt || b.createdAt).localeCompare(String(a.occurredAt || a.createdAt)))
    : [];
  const walletTransfers = safeActor
    ? normalized.walletTransfers.filter((row) => row.actor === safeActor).sort((a, b) => String(b.occurredAt || b.createdAt).localeCompare(String(a.occurredAt || a.createdAt)))
    : [];
  const debts = safeActor
    ? normalized.debts.filter((row) => row.actor === safeActor).sort((a, b) => Number(a.paid) - Number(b.paid) || String(b.updatedAt).localeCompare(String(a.updatedAt)))
    : [];
  const plan = safeActor ? planWithHousing(normalized,safeActor,month) : cleanPlan();
  const capitalHistory = safeActor ? [...(normalized.capitalHistory[safeActor] || [])] : [];
  return { initialized: normalized.initialized, version: normalized.version, months, personalMonths, wallets, categories, archivedCategories, personalExpenses, walletIncomes, walletTransfers, debts, capitalHistory, plan };
}
// Both actors share a ledger. Atomic set-if-absent arbitrates its complete
// read/modify/write across serverless instances. The lease exceeds the
// platform's 300s maximum invocation duration.
const FINANCE_MUTATION_LOCK = 'mutation-lock-v1';
const FINANCE_MUTATION_LEASE_SECONDS = 600;
async function withFinanceMutationLease(options, task) {
  const cache = cacheOf(options);
  if (typeof cache.setIfAbsent !== 'function' || typeof cache.delete !== 'function') {
    // Older explicitly injected in-memory test doubles only.
    if (options.financeCache || options.cache || options.cacheOptions?.runtimeCache) return task();
    throw new Error('finance-lock-unavailable');
  }
  const token = randomUUID();
  let deadline = 0, acquired = false;
  for (let attempt = 0; attempt < 4; attempt++) {
    deadline = Date.now() + FINANCE_MUTATION_LEASE_SECONDS * 1000;
    acquired = await cache.setIfAbsent(FINANCE_MUTATION_LOCK, { token }, {
      ttl: FINANCE_MUTATION_LEASE_SECONDS, tags: ['rudi-finance-mutation-lock'],
    });
    if (acquired) break;
    if (attempt < 3) await new Promise(resolve => setTimeout(resolve, 150 * (attempt + 1)));
  }
  if (!acquired) throw new Error('finance-busy');
  let uncertain = false;
  try { return await task(); }
  catch (error) {
    uncertain = error?.financeWriteUncertain === true;
    throw error;
  } finally {
    // After an ambiguous write, retain the lease rather than let another
    // writer race a request that may still commit remotely.
    if (!uncertain && Date.now() < deadline - 30000) {
      try {
        const owner = await cache.get(FINANCE_MUTATION_LOCK);
        if (owner?.token === token && Date.now() < deadline - 30000)
          await cache.delete(FINANCE_MUTATION_LOCK);
      } catch (error) {
        console.warn('RUDI_FINANCE_LOCK_RELEASE_WARN', String(error?.message || error));
      }
    }
  }
}
function enqueueMutation(options, task) {
  const guarded = () => withFinanceMutationLease(options, task);
  const run = mutationTail.then(guarded, guarded);
  mutationTail = run.catch(() => {});
  return run;
}
async function readFinanceState(options = {}) {
  const value = await cacheOf(options).get(STATE_KEY);
  return normalizeState(value);
}
async function writeState(next, options = {}) {
  const value = normalizeState(next);
  try {
    await cacheOf(options).set(STATE_KEY, value, {
      ttl: TTL_SECONDS, tags: ['rudi-household-finances'], name: STATE_KEY,
    });
  } catch (error) {
    const failure = error instanceof Error ? error : new Error(String(error));
    failure.financeWriteUncertain = true;
    throw failure;
  }
}
async function saveFinanceMonth(actor, month, rent, utilities, itemsOrOptions, maybeOptions = {}) {
  if (String(actor || '').trim() !== 'Рустам') throw new Error('finance-owner-only');
  const itemsProvided = Array.isArray(itemsOrOptions);
  const options = itemsProvided
    ? maybeOptions
    : (itemsOrOptions && typeof itemsOrOptions === 'object' && !Array.isArray(itemsOrOptions) ? itemsOrOptions : maybeOptions);
  const clean = { month: cleanMonth(month), rent: cleanMoney(rent), utilities: cleanMoney(utilities) };
  return enqueueMutation(options, async () => {
    const current = await readFinanceState(options);
    const items = itemsProvided ? cleanSharedItems(itemsOrOptions) : cleanSharedItems(current.months[clean.month]?.items);
    const updatedAt = new Date(options.now || Date.now()).toISOString();
    const next = normalizeState({
      ...current, initialized: true, version: current.version + 1,
      months: { ...current.months, [clean.month]: { ...clean, items, updatedAt, updatedBy: 'Рустам' } },
    });
    await writeState(next, options);
    return next;
  });
}
async function savePersonalIncome(actor, month, income, options = {}) {
  const safeActor = cleanActor(actor);
  const safeMonth = cleanMonth(month);
  const safeIncome = cleanMoney(income);
  return enqueueMutation(options, async () => {
    const current = await readFinanceState(options);
    const updatedAt = new Date(options.now || Date.now()).toISOString();
    const amounts = personalAmounts(safeIncome, expenseTotal(current, safeActor, safeMonth));
    const next = normalizeState({
      ...current, initialized: true, version: current.version + 1,
      personal: {
        ...current.personal,
        [safeActor]: {
          ...(current.personal[safeActor] || {}),
          [safeMonth]: { month: safeMonth, ...amounts, updatedAt, updatedBy: safeActor },
        },
      },
    });
    await writeState(next, options);
    return next;
  });
}
async function savePersonalMonth(actor, month, income, expenses, options = {}) {
  const safeActor = cleanActor(actor);
  const clean = { month: cleanMonth(month), ...personalAmounts(income, expenses) };
  return enqueueMutation(options, async () => {
    const current = await readFinanceState(options);
    const updatedAt = new Date(options.now || Date.now()).toISOString();
    const next = normalizeState({
      ...current, initialized: true, version: current.version + 1,
      personal: {
        ...current.personal,
        [safeActor]: { ...(current.personal[safeActor] || {}), [clean.month]: { ...clean, updatedAt, updatedBy: safeActor } },
      },
    });
    await writeState(next, options);
    return next;
  });
}
async function saveFinancePlan(actor, payload = {}, options = {}) {
  const safeActor = cleanActor(actor);
  const source = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};
  return enqueueMutation(options, async () => {
    const current = await readFinanceState(options);
    const previous = current.plans[safeActor] || cleanPlan();
    const housing=Array.isArray(source.obligations)?source.obligations.find(row=>row?.id===HOUSING_ID):null;
    const plan = cleanPlan({
      ...previous,
      ...source,
      housingPaymentDay:housing?.day??previous.housingPaymentDay,
      housingPaymentPaidMonths:housing?.paidMonths??previous.housingPaymentPaidMonths,
      obligations: source.obligations === undefined ? previous.obligations : source.obligations,
    });
    const updatedAt = new Date(options.now || Date.now()).toISOString();
    const next = normalizeState({
      ...current, initialized: true, version: current.version + 1,
      plans: { ...current.plans, [safeActor]: { ...plan, updatedAt } },
    });
    await writeState(next, options);
    return next;
  });
}

async function applyMonthlyFinancePlan(actor,payload={},options={}){
 const safeActor=cleanActor(actor),month=cleanMonth(payload.month),id=String(payload.id||''),idHash=createHash('sha256').update(id).digest('hex');
 return enqueueMutation(options, async()=>{
  const current=await readFinanceState(options),previous=current.plans[safeActor]||cleanPlan();
  if(previous.monthlyPlanApplied?.month===month&&previous.monthlyPlanApplied?.idHash===idHash)return current;
  const proposal=require('../public/finance-monthly-plan-core.js').build({...viewState(current,safeActor),actor:safeActor},options.now||Date.now(),options);
  if(proposal.month!==month||proposal.id!==id)throw Error('finance-monthly-plan-stale');
  if(!proposal.canApply)throw Error('finance-monthly-plan-empty');
  const byId=new Map(proposal.categories.filter(row=>!row.locked&&row.limit!==null).map(row=>[row.id,cleanMoney(row.limit)]));
  const next=normalizeState({...current,initialized:true,version:current.version+1,
   categories:{...current.categories,[safeActor]:current.categories[safeActor].map(row=>byId.has(row.id)?{...row,monthlyLimits:{...row.monthlyLimits,[month]:byId.get(row.id)}}:row)},
   plans:{...current.plans,[safeActor]:{...previous,monthlyPlanApplied:{month,idHash,at:new Date(options.now||Date.now()).toISOString()}}}});
  await writeState(next,options);return next;
 });
}
async function setFinanceObligationPaid(actor,id,month,paid,options={}){
  const safeActor=cleanActor(actor);
  const safeId=cleanText(id,100,{required:true});
  const safeMonth=cleanMonth(month);
  if(typeof paid!=='boolean')throw new Error('finance-operation-invalid');
  return enqueueMutation(options, async()=>{
    const current=await readFinanceState(options);
    const plan=current.plans[safeActor]||cleanPlan();
    if(safeId===HOUSING_ID){
      if(!current.months[safeMonth])throw new Error('finance-obligation-not-found');
      const months=new Set(plan.housingPaymentPaidMonths);if(paid)months.add(safeMonth);else months.delete(safeMonth);
      const next=normalizeState({...current,initialized:true,version:current.version+1,plans:{...current.plans,[safeActor]:{...plan,housingPaymentPaidMonths:[...months],updatedAt:new Date(options.now||Date.now()).toISOString()}}});
      await writeState(next,options);return next;
    }
    if(!plan.obligations.some(row=>row.id===safeId&&row.active!==false))throw new Error('finance-obligation-not-found');
    const obligations=plan.obligations.map(row=>{
      if(row.id!==safeId)return row;
      const months=new Set(row.paidMonths||[]);
      if(paid)months.add(safeMonth);else months.delete(safeMonth);
      return {...row,paidMonths:[...months].sort().slice(-48)};
    });
    const next=normalizeState({...current,initialized:true,version:current.version+1,
      plans:{...current.plans,[safeActor]:{...plan,obligations,updatedAt:new Date(options.now||Date.now()).toISOString()}}});
    await writeState(next,options);
    return next;
  });
}
async function saveWallet(actor, payload = {}, options = {}) {
  const safeActor = cleanActor(actor);
  const name = cleanText(payload.name, 48, { required: true });
  const icon = cleanIcon(payload.icon || '💳');
  const currency = cleanCurrency(payload.currency || 'RUB');
  const balance = cleanWalletBalance(payload.balance || 0);
  const type = payload.type === 'credit' ? 'credit' : 'regular';
  const creditLimit = type === 'credit' ? cleanAssetAmount(payload.creditLimit || 0) : 0;
  const annualRateRaw = Number(payload.annualRate || 0); if (!Number.isFinite(annualRateRaw) || annualRateRaw < 0 || annualRateRaw > 1000) throw new Error('finance-rate-invalid');
  const annualRate = type === 'credit' ? Math.round(annualRateRaw * 100) / 100 : 0;
  const minimumPayment = type === 'credit' ? cleanAssetAmount(payload.minimumPayment || 0) : 0;
  if (type === 'credit' && creditLimit <= 0) throw new Error('finance-credit-limit-invalid'); if (type === 'credit' && balance < -creditLimit) throw new Error('finance-wallet-insufficient');
  const requestedId = cleanText(payload.id, 100);
  return enqueueMutation(options, async () => {
    const current = await readFinanceState(options);
    const rows = current.wallets[safeActor] || [];
    const id = requestedId || cleanText(options.id || randomUUID(), 100, { required: true });
    const existing = rows.find((row) => row.id === id);
    const now = new Date(options.now || Date.now()).toISOString();
    const bankSyncFromRaw = payload.bankSyncFrom === undefined ? existing?.bankSyncFrom : payload.bankSyncFrom;
    const bankSyncFrom = /^\d{4}-\d{2}-\d{2}$/.test(String(bankSyncFromRaw || '')) ? String(bankSyncFromRaw) : '';
    const bankLastSyncRaw = payload.bankLastSyncAt === undefined ? existing?.bankLastSyncAt : payload.bankLastSyncAt;
    const bankLastSyncDate = bankLastSyncRaw ? new Date(bankLastSyncRaw) : null;
    const row = {
      id, name, icon, currency, balance, type, creditLimit, annualRate, minimumPayment, archived: false,
      importSource: cleanText(payload.importSource === undefined ? existing?.importSource : payload.importSource, 24),
      bankSyncFrom,
      bankLastSyncAt: bankLastSyncDate && !Number.isNaN(bankLastSyncDate.getTime()) ? bankLastSyncDate.toISOString() : '',
      createdAt: existing?.createdAt || now,
    };
    const wallets = existing ? rows.map((item) => item.id === id ? row : item) : rows.concat(row);
    const next = normalizeState({
      ...current, initialized: true, version: current.version + 1,
      wallets: { ...current.wallets, [safeActor]: wallets },
    });
    await writeState(next, options);
    return next;
  });
}
async function deleteWallet(actor, id, options = {}) {
  const safeActor = cleanActor(actor);
  const cleanId = cleanText(id, 100, { required: true });
  return enqueueMutation(options, async () => {
    const current = await readFinanceState(options);
    const rows = current.wallets[safeActor] || [];
    if (!rows.some((row) => row.id === cleanId && !row.archived)) throw new Error('finance-wallet-not-found');
    const referenced = current.personalExpenses.some((row) => row.actor === safeActor && row.walletId === cleanId)
      || current.walletIncomes.some((row) => row.actor === safeActor && row.walletId === cleanId)
      || current.walletTransfers.some((row) => row.actor === safeActor && (row.fromWalletId === cleanId || row.toWalletId === cleanId));
    const wallets = referenced
      ? rows.map((row) => row.id === cleanId ? { ...row, archived: true } : row)
      : rows.filter((row) => row.id !== cleanId);
    const next = normalizeState({
      ...current, initialized: true, version: current.version + 1,
      wallets: { ...current.wallets, [safeActor]: wallets },
    });
    await writeState(next, options);
    return next;
  });
}
async function reorderWallets(actor, ids = [], options = {}) {
  const safeActor = cleanActor(actor);
  const cleanIds = Array.isArray(ids) ? [...new Set(ids.map((id) => cleanText(id, 100)).filter(Boolean))] : [];
  return enqueueMutation(options, async () => {
    const current = await readFinanceState(options);
    const rows = current.wallets[safeActor] || [];
    const visible = rows.filter((row) => !row.archived);
    const archived = rows.filter((row) => row.archived);
    const byId = new Map(visible.map((row) => [row.id, row]));
    const ordered = [];
    for (const id of cleanIds) {
      const row = byId.get(id);
      if (!row) continue;
      ordered.push(row);
      byId.delete(id);
    }
    for (const row of visible) if (byId.has(row.id)) ordered.push(row);
    const next = normalizeState({
      ...current, initialized: true, version: current.version + 1,
      wallets: { ...current.wallets, [safeActor]: ordered.concat(archived) },
    });
    await writeState(next, options);
    return next;
  });
}
async function saveWalletIncome(actor, payload = {}, options = {}) {
  const safeActor=cleanActor(actor),editId=cleanText(payload.id,100);
  const walletId=cleanText(payload.walletId,100,{required:true});
  const amount=cleanAssetAmount(payload.amount);
  if(amount<=0)throw new Error('finance-amount-invalid');
  const rubAmount=cleanMoney(payload.rubAmount);
  if(rubAmount<=0)throw new Error('finance-rate-invalid');
  const occurredAt=cleanOccurredAt(payload.occurredAt,options.now||Date.now());
  const month=cleanMonth(payload.month);
  const exchangeRate=Math.max(0,Number(payload.exchangeRate||0));
  if(!exchangeRate)throw new Error('finance-rate-invalid');
  const note=cleanText(payload.note,120);
  return enqueueMutation(options, async()=>{
    const current=await readFinanceState(options);
    // Deduplicate replays inside the shared lease, not only in the HTTP handler.
    if (!editId && options.id && current.walletIncomes.some(row =>
      row.actor === safeActor && row.id === String(options.id))) return current;
    const existing=editId?current.walletIncomes.find(row=>row.id===editId&&row.actor===safeActor):null;
    if(editId&&!existing)throw new Error('finance-wallet-income-not-found');
    if(existing&&walletId!==existing.walletId)throw new Error('finance-wallet-income-wallet-locked');
    const rows=current.wallets[safeActor]||[];
    const wallet=rows.find(row=>row.id===walletId&&(!row.archived||Boolean(existing)));
    if(!wallet)throw new Error('finance-wallet-not-found');
    const currency=cleanCurrency(payload.currency||wallet.currency);
    if(currency!==wallet.currency)throw new Error('finance-wallet-currency-mismatch');
    const now=new Date(options.now||Date.now()).toISOString();
    // Only credit or debit the difference from the previously recorded income.
    const delta=amount-Number(existing?.amount||0);
    const nextWallets=rows.map(row=>row.id===walletId?{...row,balance:cleanWalletBalance(Number(row.balance||0)+delta)}:row);
    const incomeRow={
      ...(existing||{}),
      id:existing?.id||cleanText(options.id||randomUUID(),100,{required:true}),
      actor:safeActor,month,walletId,amount,currency,rubAmount,exchangeRate,
      note,importKey:existing?.importKey||cleanText(payload.importKey,220),
      occurredAt,createdAt:existing?.createdAt||now,updatedAt:now
    };
    const walletIncomes=existing?current.walletIncomes.map(row=>row.id===editId&&row.actor===safeActor?incomeRow:row):current.walletIncomes.concat(incomeRow);
    let next=normalizeState({...current,initialized:true,version:current.version+1,wallets:{...current.wallets,[safeActor]:nextWallets},walletIncomes});
    for(const m of new Set([month,existing?.month].filter(Boolean)))next=normalizeState({...next,personal:syncPersonalMonthExpenses(next,safeActor,m,now)});
    await writeState(next,options);
    return next;
  });
}
async function deleteWalletIncome(actor, id, options = {}) {
  const safeActor = cleanActor(actor);
  const cleanId = cleanText(id, 100, { required: true });
  return enqueueMutation(options, async () => {
    const current = await readFinanceState(options);
    const found = current.walletIncomes.find((row) => row.id === cleanId && row.actor === safeActor);
    if (!found) throw new Error('finance-wallet-income-not-found');
    const rows = current.wallets[safeActor] || [];
    if (!rows.some((row) => row.id === found.walletId)) throw new Error('finance-wallet-not-found');
    const now = new Date(options.now || Date.now()).toISOString();
    const nextWallets = rows.map((row) => row.id === found.walletId
      ? { ...row, balance: cleanWalletBalance(Number(row.balance || 0) - Number(found.amount || 0)) }
      : row);
    const base = normalizeState({
      ...current,
      version: current.version + 1,
      wallets: { ...current.wallets, [safeActor]: nextWallets },
      walletIncomes: current.walletIncomes.filter((row) => row.id !== cleanId),
    });
    const next = normalizeState({ ...base, personal: syncPersonalMonthExpenses(base, safeActor, found.month, now) });
    await writeState(next, options);
    return next;
  });
}
async function saveWalletTransfer(actor, payload = {}, options = {}) {
  const safeActor = cleanActor(actor);
  const fromWalletId = cleanText(payload.fromWalletId, 100, { required: true });
  const toWalletId = cleanText(payload.toWalletId, 100, { required: true });
  if (fromWalletId === toWalletId) throw new Error('finance-transfer-same-wallet');
  const sourceAmount = cleanAssetAmount(payload.sourceAmount);
  const targetAmount = cleanAssetAmount(payload.targetAmount);
  const rubAmount = cleanMoney(payload.rubAmount);
  if (sourceAmount <= 0 || targetAmount <= 0 || rubAmount <= 0) throw new Error('finance-amount-invalid');
  const sourceRate = Math.max(0, Number(payload.sourceRate || 0));
  const targetRate = Math.max(0, Number(payload.targetRate || 0));
  if (!sourceRate || !targetRate) throw new Error('finance-rate-invalid');
  const occurredAt = cleanOccurredAt(payload.occurredAt);
  const month = cleanMonth(payload.month);
  const note = cleanText(payload.note, 120);
  return enqueueMutation(options, async () => {
    const current = await readFinanceState(options);
    const rows = current.wallets[safeActor] || [];
    const sourceWallet = rows.find((row) => row.id === fromWalletId && !row.archived);
    const targetWallet = rows.find((row) => row.id === toWalletId && !row.archived);
    if (!sourceWallet || !targetWallet) throw new Error('finance-wallet-not-found');
    const sourceNextBalance = Number(sourceWallet.balance || 0) - sourceAmount;
    if (sourceWallet.type === 'credit') { if (Number(sourceWallet.creditLimit || 0) <= 0 || sourceNextBalance < -Number(sourceWallet.creditLimit || 0) - 1e-12) throw new Error('finance-wallet-insufficient'); }
    else if (Number(sourceWallet.balance || 0) + 1e-12 < sourceAmount) throw new Error('finance-wallet-insufficient');
    const sourceCurrency = cleanCurrency(payload.sourceCurrency || sourceWallet.currency);
    const targetCurrency = cleanCurrency(payload.targetCurrency || targetWallet.currency);
    if (sourceCurrency !== sourceWallet.currency || targetCurrency !== targetWallet.currency) throw new Error('finance-wallet-currency-mismatch');
    const now = new Date(options.now || Date.now()).toISOString();
    const nextWallets = rows.map((row) => {
      if (row.id === fromWalletId) return { ...row, balance: cleanWalletBalance(sourceNextBalance) };
      if (row.id === toWalletId) return { ...row, balance: cleanWalletBalance(Number(row.balance || 0) + targetAmount) };
      return row;
    });
    const transfer = {
      id: cleanText(options.id || randomUUID(), 100, { required: true }),
      actor: safeActor, month, fromWalletId, toWalletId,
      sourceAmount, sourceCurrency, targetAmount, targetCurrency,
      sourceRate, targetRate, rubAmount, note, occurredAt, createdAt: now,
    };
    const next = normalizeState({
      ...current, initialized: true, version: current.version + 1,
      wallets: { ...current.wallets, [safeActor]: nextWallets },
      walletTransfers: current.walletTransfers.concat(transfer),
    });
    await writeState(next, options);
    return next;
  });
}
async function deleteWalletTransfer(actor, id, options = {}) {
  const safeActor = cleanActor(actor);
  const cleanId = cleanText(id, 100, { required: true });
  return enqueueMutation(options, async () => {
    const current = await readFinanceState(options);
    const found = current.walletTransfers.find((row) => row.id === cleanId && row.actor === safeActor);
    if (!found) throw new Error('finance-transfer-not-found');
    const rows = current.wallets[safeActor] || [];
    if (!rows.some((row) => row.id === found.fromWalletId) || !rows.some((row) => row.id === found.toWalletId)) throw new Error('finance-wallet-not-found');
    const nextWallets = rows.map((row) => {
      if (row.id === found.fromWalletId && found.balanceAdjustedSource!==false) return { ...row, balance: cleanWalletBalance(Number(row.balance || 0) + Number(found.sourceAmount || 0)) };
      if (row.id === found.toWalletId && found.balanceAdjustedTarget!==false) return { ...row, balance: cleanWalletBalance(Number(row.balance || 0) - Number(found.targetAmount || 0)) };
      return row;
    });
    const next = normalizeState({
      ...current, version: current.version + 1,
      wallets: { ...current.wallets, [safeActor]: nextWallets },
      walletTransfers: current.walletTransfers.filter((row) => row.id !== cleanId),
    });
    await writeState(next, options);
    return next;
  });
}

async function saveExpenseCategory(actor, payload = {}, options = {}) {
  const safeActor = cleanActor(actor);
  const name = cleanText(payload.name, 48, { required: true });
  const icon = cleanIcon(payload.icon);
  const currency = cleanCurrency(payload.currency || 'RUB');
  return enqueueMutation(options, async () => {
    const current = await readFinanceState(options);
    const rows = current.categories[safeActor] || [];
    const normalizedName = financeCategoryKey(name);
    const existing = rows.find((row) => financeCategoryKey(row.name) === normalizedName);
    if (existing && !existing.archived) throw new Error('finance-category-duplicate');
    if (existing && existing.archived) {
      const categories = rows.map((row) => row.id === existing.id ? { ...row, archived: false, icon, monthlyLimit: cleanMoney(payload.monthlyLimit || row.monthlyLimit || 0), currency } : row);
      const next = normalizeState({
        ...current, initialized: true, version: current.version + 1,
        categories: { ...current.categories, [safeActor]: categories },
      });
      await writeState(next, options);
      return next;
    }
    const row = {
      id: cleanText(options.id || randomUUID(), 100, { required: true }),
      name, icon, note: '', monthlyLimit: cleanMoney(payload.monthlyLimit || 0), currency, labels: cleanExpenseLabels(payload.labels, name), archived: false,
      createdAt: new Date(options.now || Date.now()).toISOString(),
    };
    const next = normalizeState({
      ...current, initialized: true, version: current.version + 1,
      categories: { ...current.categories, [safeActor]: rows.concat(row) },
    });
    await writeState(next, options);
    return next;
  });
}
async function updateExpenseCategory(actor, payload = {}, options = {}) {
  const safeActor = cleanActor(actor);
  const id = cleanText(payload.id, 100, { required: true });
  return enqueueMutation(options, async () => {
    const current = await readFinanceState(options);
    const rows = current.categories[safeActor] || [];
    const found = rows.find((row) => row.id === id);
    if (!found) throw new Error('finance-category-not-found');
    const limitMonth = payload.limitMonth === undefined ? '' : cleanMonth(payload.limitMonth);
    const name = cleanText(payload.name ?? found.name, 48, { required: true });
    const normalizedName = financeCategoryKey(name);
    if (rows.some((row) => row.id !== id && !row.archived && financeCategoryKey(row.name) === normalizedName)) {
      throw new Error('finance-category-duplicate');
    }
    const categories = rows.map((row) => row.id === id ? {
      ...row,
      name,
      icon: cleanIcon(payload.icon ?? row.icon),
      note: cleanText(payload.note ?? row.note, 180),
      monthlyLimit: limitMonth ? row.monthlyLimit : cleanMoney(payload.monthlyLimit ?? row.monthlyLimit ?? 0),
      monthlyLimits: limitMonth && payload.monthlyLimit !== undefined
        ? { ...row.monthlyLimits, [limitMonth]: cleanMoney(payload.monthlyLimit) }
        : row.monthlyLimits,
      currency: cleanCurrency(payload.currency ?? row.currency ?? 'RUB'),
      labels: payload.labels === undefined ? cleanExpenseLabels(row.labels, name) : cleanExpenseLabels(payload.labels, name),
    } : row);
    const now = new Date(options.now || Date.now()).toISOString();
    let adjustedMonth = '';
    let personalExpenses = current.personalExpenses;
    if (payload.spent !== undefined && payload.month !== undefined) {
      adjustedMonth = cleanMonth(payload.month);
      const targetSpent = cleanMoney(payload.spent);
      const isTargetRow = (row) => row.actor === safeActor && row.month === adjustedMonth && row.categoryId === id;
      const existingAdjustment = current.personalExpenses.find((row) => isTargetRow(row) && row.manualAdjustment);
      const baseSpent = Math.round(current.personalExpenses
        .filter((row) => isTargetRow(row) && !row.manualAdjustment)
        .reduce((sum, row) => sum + Number(row.rubAmount ?? row.amount ?? 0), 0) * 100) / 100;
      const delta = Math.round((targetSpent - baseSpent) * 100) / 100;
      personalExpenses = current.personalExpenses.filter((row) => !(isTargetRow(row) && row.manualAdjustment));
      if (Math.abs(delta) >= 0.005) {
        personalExpenses = personalExpenses.concat({
          id: existingAdjustment?.id || randomUUID(),
          actor: safeActor,
          month: adjustedMonth,
          categoryId: id,
          amount: delta,
          note: 'Ручная корректировка итога',
          label: 'Корректировка',
          walletId: '',
          sourceAmount: 0,
          sourceCurrency: 'RUB',
          targetCurrency: 'RUB',
          exchangeRate: 1,
          rubAmount: delta,
          manualAdjustment: true,
          importKey: '',
          occurredAt: existingAdjustment?.occurredAt || now,
          createdAt: existingAdjustment?.createdAt || now,
          updatedAt: now,
        });
      }
    }
    let next = normalizeState({
      ...current, initialized: true, version: current.version + 1,
      categories: { ...current.categories, [safeActor]: categories },
      personalExpenses,
    });
    if (adjustedMonth) {
      next = normalizeState({ ...next, personal: syncPersonalMonthExpenses(next, safeActor, adjustedMonth, now) });
    }
    await writeState(next, options);
    return next;
  });
}
async function addExpenseCategoryLabel(actor, id, label, options = {}) {
  const safeActor = cleanActor(actor);
  const cleanId = cleanText(id, 100, { required: true });
  const cleanLabel = cleanExpenseLabel(label);
  if (!cleanLabel) throw new Error('finance-label-invalid');
  return enqueueMutation(options, async () => {
    const current = await readFinanceState(options);
    const rows = current.categories[safeActor] || [];
    const found = rows.find((row) => row.id === cleanId && !row.archived);
    if (!found) throw new Error('finance-category-not-found');
    const labels = cleanExpenseLabels([...(found.labels || []), cleanLabel], found.name);
    const categories = rows.map((row) => row.id === cleanId ? { ...row, labels } : row);
    const next = normalizeState({
      ...current, initialized: true, version: current.version + 1,
      categories: { ...current.categories, [safeActor]: categories },
    });
    await writeState(next, options);
    return next;
  });
}
async function archiveExpenseCategory(actor, id, options = {}) {
  const safeActor = cleanActor(actor);
  const cleanId = cleanText(id, 100, { required: true });
  return enqueueMutation(options, async () => {
    const current = await readFinanceState(options);
    const rows = current.categories[safeActor] || [];
    if (!rows.some((row) => row.id === cleanId && !row.archived)) throw new Error('finance-category-not-found');
    const next = normalizeState({
      ...current,
      initialized: true,
      version: current.version + 1,
      categories: {
        ...current.categories,
        [safeActor]: rows.map((row) => row.id === cleanId ? { ...row, archived: true } : row),
      },
    });
    await writeState(next, options);
    return next;
  });
}
async function reorderExpenseCategories(actor, ids = [], options = {}) {
  const safeActor = cleanActor(actor);
  const cleanIds = Array.isArray(ids) ? [...new Set(ids.map((id) => cleanText(id, 100)).filter(Boolean))] : [];
  return enqueueMutation(options, async () => {
    const current = await readFinanceState(options);
    const rows = current.categories[safeActor] || [];
    const visible = rows.filter((row) => !row.archived);
    const archived = rows.filter((row) => row.archived);
    const byId = new Map(visible.map((row) => [row.id, row]));
    const ordered = [];
    for (const id of cleanIds) {
      const row = byId.get(id);
      if (!row) continue;
      ordered.push(row);
      byId.delete(id);
    }
    for (const row of visible) if (byId.has(row.id)) ordered.push(row);
    const next = normalizeState({
      ...current,
      initialized: true,
      version: current.version + 1,
      categories: { ...current.categories, [safeActor]: ordered.concat(archived) },
    });
    await writeState(next, options);
    return next;
  });
}
async function deleteExpenseCategory(actor, id, options = {}) {
  const safeActor = cleanActor(actor);
  const cleanId = cleanText(id, 100, { required: true });
  return enqueueMutation(options, async () => {
    const current = await readFinanceState(options);
    const rows = current.categories[safeActor] || [];
    if (!rows.some((row) => row.id === cleanId)) throw new Error('finance-category-not-found');

    const removedExpenses = current.personalExpenses.filter((row) => row.actor === safeActor && row.categoryId === cleanId);
    const affectedMonths = [...new Set(removedExpenses.map((row) => row.month))];
    const refundByWallet = new Map();
    for (const row of removedExpenses) {
      if (!row.walletId || Number(row.sourceAmount || 0) <= 0) continue;
      refundByWallet.set(row.walletId, (refundByWallet.get(row.walletId) || 0) + Number(row.sourceAmount || 0));
    }
    const wallets = {
      ...current.wallets,
      [safeActor]: (current.wallets[safeActor] || []).map((wallet) => refundByWallet.has(wallet.id)
        ? { ...wallet, balance: cleanWalletBalance(Number(wallet.balance || 0) + Number(refundByWallet.get(wallet.id) || 0)) }
        : wallet),
    };

    const now = new Date(options.now || Date.now()).toISOString();
    let next = normalizeState({
      ...current,
      initialized: true,
      version: current.version + 1,
      wallets,
      categories: { ...current.categories, [safeActor]: rows.filter((row) => row.id !== cleanId) },
      personalExpenses: current.personalExpenses.filter(
        (row) => !(row.actor === safeActor && row.categoryId === cleanId)
      ),
    });
    for (const month of affectedMonths) {
      next = normalizeState({ ...next, personal: syncPersonalMonthExpenses(next, safeActor, month, now) });
    }
    await writeState(next, options);
    return next;
  });
}
async function savePersonalExpense(actor, payload = {}, options = {}) {
  const safeActor = cleanActor(actor);
  const editId = cleanText(payload.id, 100);
  const requestId = cleanText(payload.requestId, 100);
  const month = cleanMonth(payload.month);
  const categoryId = cleanText(payload.categoryId, 100, { required: true });
  const amount = cleanMoney(payload.amount);
  if (amount <= 0) throw new Error('finance-amount-invalid');
  const note = cleanText(payload.note, 120);
  const label = cleanExpenseLabel(payload.label);
  const occurredAt = cleanOccurredAt(payload.occurredAt, options.now || Date.now());
  const walletId = cleanText(payload.walletId, 100);
  const sourceAmount = cleanAssetAmount(payload.sourceAmount ?? amount);
  const sourceCurrency = cleanCurrency(payload.sourceCurrency || 'RUB');
  const exchangeRate = Number(payload.exchangeRate ?? 1);
  if (sourceAmount <= 0) throw new Error('finance-amount-invalid');
  if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) throw new Error('finance-rate-invalid');

  return enqueueMutation(options, async () => {
    const current = await readFinanceState(options);
    // Retry after a lost response must never debit the wallet a second time.
    if (!editId && requestId && current.personalExpenses.some(row =>
      row.actor === safeActor && row.requestId === requestId && !row.manualAdjustment
    )) return current;
    const existing = editId
      ? current.personalExpenses.find((row) => row.actor === safeActor && row.id === editId && !row.manualAdjustment)
      : null;
    if (editId && !existing) throw new Error('finance-expense-not-found');

    const category = (current.categories[safeActor] || []).find((row) => row.id === categoryId && !row.archived);
    if (!category) throw new Error('finance-category-not-found');
    const targetCurrency = cleanCurrency(payload.targetCurrency || category.currency || 'RUB');
    if (targetCurrency !== cleanCurrency(category.currency || 'RUB')) throw new Error('finance-wallet-currency-mismatch');
    const rubAmount = cleanMoney(
      payload.rubAmount ?? (targetCurrency === 'RUB' ? amount : sourceCurrency === 'RUB' ? sourceAmount : 0)
    );
    if (rubAmount <= 0) throw new Error('finance-rate-invalid');

    const now = new Date(options.now || Date.now()).toISOString();
    let walletRows = [...(current.wallets[safeActor] || [])];

    const externalBalanceExpense = Boolean(existing?.importKey && /^(ozon|crypto):/.test(String(existing.importKey)));
    if (!externalBalanceExpense && existing?.walletId && Number(existing.sourceAmount || 0) > 0) {
      const oldWallet = walletRows.find((row) => row.id === existing.walletId);
      if (oldWallet) {
        const refunded = cleanWalletBalance(Number(oldWallet.balance || 0) + Number(existing.sourceAmount || 0));
        walletRows = walletRows.map((row) => row.id === oldWallet.id ? { ...row, balance: refunded } : row);
      }
    }

    if (walletId && !externalBalanceExpense) {
      const wallet = walletRows.find((row) => row.id === walletId);
      if (!wallet) throw new Error('finance-wallet-not-found');
      if (wallet.currency !== sourceCurrency) throw new Error('finance-wallet-currency-mismatch');
      const nextBalanceRaw = Number(wallet.balance || 0) - sourceAmount;
      if (wallet.type === 'credit' && (Number(wallet.creditLimit || 0) <= 0 || nextBalanceRaw < -Number(wallet.creditLimit || 0) - 1e-9)) {
        throw new Error('finance-wallet-insufficient');
      }
      const nextBalance = cleanWalletBalance(nextBalanceRaw);
      walletRows = walletRows.map((row) => row.id === walletId ? { ...row, balance: nextBalance } : row);
    }

    const wallets = { ...current.wallets, [safeActor]: walletRows };
    const row = {
      ...(existing || {}),
      id: existing?.id || cleanText(options.id || randomUUID(), 100, { required: true }),
      actor: safeActor, month, categoryId, amount, note, label,
      walletId, sourceAmount, sourceCurrency, targetCurrency, exchangeRate,
      rubAmount, importKey: existing?.importKey || '', requestId: existing?.requestId || requestId,
      occurredAt, createdAt: existing?.createdAt || now, updatedAt: now,
    };
    const personalExpenses = existing
      ? current.personalExpenses.map((item) => item.actor === safeActor && item.id === existing.id ? row : item)
      : current.personalExpenses.concat(row);

    let next = normalizeState({
      ...current, initialized: true, version: current.version + 1,
      wallets, personalExpenses,
    });
    const affectedMonths = new Set([month, existing?.month].filter(Boolean));
    for (const affectedMonth of affectedMonths) {
      next = normalizeState({ ...next, personal: syncPersonalMonthExpenses(next, safeActor, affectedMonth, now) });
    }
    await writeState(next, options);
    return next;
  });
}
async function importPersonalExpenses(actor, payloadRows = [], options = {}) {
  const safeActor = cleanActor(actor);
  const payload = Array.isArray(payloadRows) ? { rows: payloadRows } : (payloadRows && typeof payloadRows === 'object' ? payloadRows : {});
  const rows = Array.isArray(payload.rows) ? payload.rows.slice(0, 5000) : [];
  const hasCurrentCategories = Array.isArray(payload.currentCategories);
  const hasCurrentWallets = Array.isArray(payload.currentWallets);
  const currentCategoryNames = hasCurrentCategories ? payload.currentCategories.slice(0, 300) : [];
  const currentWalletRows = hasCurrentWallets ? payload.currentWallets.slice(0, 100) : [];
  const importSource = cleanText(payload.importSource || 'coinkeeper', 24) || 'coinkeeper';
  const requestedWalletId = cleanText(payload.walletId, 100);
  return enqueueMutation(options, async () => {
    const current = await readFinanceState(options);
    const now = new Date(options.now || Date.now()).toISOString();
    const categories = [...(current.categories[safeActor] || [])];
    const categoryMap = new Map(categories.map((row) => [financeCategoryKey(row.name), row]));
    const currentCategoryKeys = new Set(currentCategoryNames.map((name) => financeCategoryKey(cleanText(name, 48))).filter(Boolean));
    const existingKeys = new Set(
      current.personalExpenses.filter((row) => row.actor === safeActor && row.importKey).map((row) => row.importKey)
    );
    const added = [];
    const affectedMonths = new Set();
    const createdCategories = [];
    const createdWallets = [];
    let duplicates = 0, skipped = 0, entityChanges = 0;

    if (hasCurrentCategories) {
      for (let index = 0; index < categories.length; index++) {
        const row = categories[index];
        const managedByImport = row.importSource === importSource || (importSource === 'coinkeeper' && String(row.id || '').startsWith('default-'));
        if (!managedByImport) continue;
        const key = financeCategoryKey(row.name);
        const archived = !currentCategoryKeys.has(key);
        const nextImportSource = currentCategoryKeys.has(key) ? importSource : row.importSource;
        if (row.archived !== archived || row.importSource !== nextImportSource) {
          categories[index] = { ...row, archived, importSource: nextImportSource };
          categoryMap.set(key, categories[index]);
          entityChanges++;
        }
      }
      for (const rawName of currentCategoryNames) {
        const name = cleanText(rawName, 48);
        if (!name) continue;
        const key = financeCategoryKey(name);
        let category = categoryMap.get(key);
        if (!category) {
          category = { id: randomUUID(), name, icon: '💳', note: '', monthlyLimit: 0, currency: 'RUB', archived: false, importSource, createdAt: now };
          categories.push(category); categoryMap.set(key, category); createdCategories.push(name); entityChanges++;
        } else if (category.archived || category.importSource !== importSource) {
          const updated = { ...category, archived: false, importSource: category.importSource || importSource };
          categories[categories.findIndex((row) => row.id === category.id)] = updated;
          categoryMap.set(key, updated); entityChanges++;
        }
      }
    }

    let wallets = [...(current.wallets[safeActor] || [])];
    if (hasCurrentWallets) {
      const currentWalletKeys = new Set();
      const normalizedCurrentWallets = [];
      for (const raw of currentWalletRows) {
        try {
          const name = cleanText(raw?.name, 48, { required: true });
          const currency = cleanCurrency(raw?.currency || 'RUB');
          const balance = cleanAssetAmount(raw?.balance || 0);
          const key = financeCategoryKey(name) + '|' + currency;
          if (currentWalletKeys.has(key)) continue;
          currentWalletKeys.add(key); normalizedCurrentWallets.push({ name, currency, balance, key });
        } catch (_) {}
      }
      wallets = wallets.map((wallet) => {
        if (wallet.importSource !== importSource) return wallet;
        const key = financeCategoryKey(wallet.name) + '|' + wallet.currency;
        const archived = !currentWalletKeys.has(key);
        if (wallet.archived !== archived) { entityChanges++; return { ...wallet, archived }; }
        return wallet;
      });
      for (const raw of normalizedCurrentWallets) {
        const existingIndex = wallets.findIndex((wallet) => financeCategoryKey(wallet.name) + '|' + wallet.currency === raw.key);
        if (existingIndex >= 0) {
          const existing = wallets[existingIndex];
          const nextWallet = { ...existing, name: raw.name, currency: raw.currency, balance: raw.balance, archived: false, importSource: existing.importSource || importSource };
          if (JSON.stringify(existing) !== JSON.stringify(nextWallet)) entityChanges++;
          wallets[existingIndex] = nextWallet;
        } else {
          wallets.push({ id: randomUUID(), name: raw.name, icon: '💳', currency: raw.currency, balance: raw.balance, archived: false, importSource, bankSyncFrom: '', bankLastSyncAt: '', createdAt: now });
          createdWallets.push(raw.name); entityChanges++;
        }
      }
    }

    const linkedWallet = requestedWalletId ? wallets.find((wallet) => wallet.id === requestedWalletId && !wallet.archived) : null;
    const linkedWalletId = linkedWallet?.id || '';

    for (const raw of rows) {
      try {
        const categoryName = cleanText(raw?.categoryName, 48, { required: true });
        const categoryKey = financeCategoryKey(categoryName);
        const amount = cleanMoney(raw?.amount);
        if (amount <= 0) { skipped++; continue; }
        const month = cleanMonth(raw?.month);
        const occurredAt = cleanOccurredAt(raw?.occurredAt);
        const importKey = cleanText(raw?.importKey, 220, { required: true });
        if (existingKeys.has(importKey)) { duplicates++; continue; }

        let category = categoryMap.get(categoryKey);
        if (!category) {
          const archived = hasCurrentCategories && !currentCategoryKeys.has(categoryKey);
          category = {
            id: randomUUID(), name: categoryName, icon: cleanIcon(raw?.icon || '💳'), note: '',
            monthlyLimit: 0, currency: 'RUB', archived, importSource, createdAt: now,
          };
          categories.push(category); categoryMap.set(categoryKey, category);
          if (!archived) createdCategories.push(categoryName);
          entityChanges++;
        } else if (category.importSource === importSource && hasCurrentCategories) {
          const archived = !currentCategoryKeys.has(categoryKey);
          if (category.archived !== archived) {
            const updated = { ...category, archived };
            categories[categories.findIndex((row) => row.id === category.id)] = updated;
            category = updated; categoryMap.set(categoryKey, updated); entityChanges++;
          }
        }

        const rawWalletId = cleanText(raw?.walletId, 100);
        const expenseWallet = rawWalletId
          ? wallets.find((wallet) => wallet.id === rawWalletId && !wallet.archived)
          : linkedWallet;
        added.push({
          id: randomUUID(), actor: safeActor, month, categoryId: category.id, amount,
          note: cleanText(raw?.note, 120), walletId: expenseWallet?.id || linkedWalletId,
          sourceAmount: cleanAssetAmount(raw?.sourceAmount || amount),
          sourceCurrency: cleanCurrency(raw?.sourceCurrency || expenseWallet?.currency || linkedWallet?.currency || 'RUB'),
          targetCurrency: 'RUB', exchangeRate: Math.max(0, Number(raw?.exchangeRate || 1)) || 1,
          rubAmount: amount, importKey, occurredAt, createdAt: now, updatedAt: now,
        });
        existingKeys.add(importKey); affectedMonths.add(month);
      } catch (_) { skipped++; }
    }

    let next = normalizeState({
      ...current, initialized: true,
      version: current.version + (added.length || entityChanges ? 1 : 0),
      wallets: { ...current.wallets, [safeActor]: wallets },
      categories: { ...current.categories, [safeActor]: categories },
      personalExpenses: current.personalExpenses.concat(added),
    });
    for (const month of affectedMonths) next = normalizeState({ ...next, personal: syncPersonalMonthExpenses(next, safeActor, month, now) });
    if (added.length || entityChanges) await writeState(next, options);
    return { state: next, result: { imported: added.length, duplicates, skipped, createdCategories, createdWallets } };
  });
}
async function deletePersonalExpense(actor, id, options = {}) {
  const safeActor = cleanActor(actor);
  const cleanId = cleanText(id, 100, { required: true });
  return enqueueMutation(options, async () => {
    const current = await readFinanceState(options);
    const found = current.personalExpenses.find((row) => row.id === cleanId && row.actor === safeActor);
    if (!found) throw new Error('finance-expense-not-found');
    const now = new Date(options.now || Date.now()).toISOString();
    let wallets = current.wallets;
    const externalBalanceExpense = Boolean(found.importKey && /^(ozon|crypto):/.test(String(found.importKey)));
    if (!externalBalanceExpense && found.walletId && Number(found.sourceAmount || 0) > 0) {
      const rows = current.wallets[safeActor] || [];
      if (rows.some((row) => row.id === found.walletId)) {
        wallets = {
          ...current.wallets,
          [safeActor]: rows.map((row) => row.id === found.walletId
            ? { ...row, balance: cleanWalletBalance(Number(row.balance || 0) + Number(found.sourceAmount || 0)) }
            : row),
        };
      }
    }
    const clearAdjustment = !found.manualAdjustment;
    const base = normalizeState({
      ...current, version: current.version + 1, wallets,
      personalExpenses: current.personalExpenses.filter((row) => {
        if (row.id === cleanId) return false;
        if (clearAdjustment && row.manualAdjustment && row.actor === safeActor && row.month === found.month && row.categoryId === found.categoryId) return false;
        return true;
      }),
    });
    const next = normalizeState({ ...base, personal: syncPersonalMonthExpenses(base, safeActor, found.month, now) });
    await writeState(next, options);
    return next;
  });
}
async function saveDebt(actor, payload = {}, options = {}) {
  const safeActor = cleanActor(actor);
  const direction = String(payload.direction || '');
  if (!['owe', 'owed'].includes(direction)) throw new Error('finance-debt-direction-invalid');
  const counterparty = cleanText(payload.counterparty, 80, { required: true });
  const amount = cleanMoney(payload.amount);
  if (amount <= 0) throw new Error('finance-amount-invalid');
  const note = cleanText(payload.note, 140);
  return enqueueMutation(options, async () => {
    const current = await readFinanceState(options);
    const now = new Date(options.now || Date.now()).toISOString();
    const id = cleanText(payload.id, 100) || (options.id || randomUUID());
    const existing = current.debts.find((row) => row.id === id);
    if (existing && existing.actor !== safeActor) throw new Error('finance-debt-owner-invalid');
    const paidAmount = Math.max(Number(existing?.paidAmount||0),(existing?.payments||[]).filter(item=>!item.cancelledAt&&!item.archived).reduce((sum,item)=>sum+Number(item.amount||0),0));
    if(amount+0.005<paidAmount)throw new Error('finance-amount-invalid');
    const chosenDate=payload.createdDate===undefined?(existing?.createdAt||now):String(payload.createdDate);
    if(payload.createdDate!==undefined&&(!/^\d{4}-\d{2}-\d{2}$/.test(chosenDate)||Number.isNaN(Date.parse(chosenDate+'T12:00:00+03:00'))||new Date(chosenDate+'T12:00:00Z').toISOString().slice(0,10)!==chosenDate))throw new Error('finance-date-invalid');
    const row = {
      id, actor: safeActor, direction, counterparty, amount, note,
      paidAmount,
      payments: Array.isArray(existing?.payments) ? existing.payments : [],
      paid: paidAmount >= amount - 0.005,
      createdAt: payload.createdDate===undefined?chosenDate:new Date(chosenDate+'T12:00:00+03:00').toISOString(),
      updatedAt: now,
    };
    const debts = current.debts.filter((item) => item.id !== id).concat(row);
    const next = normalizeState({ ...current, initialized: true, version: current.version + 1, debts });
    await writeState(next, options);
    return next;
  });
}
async function payDebt(actor, id, amount, options = {}) {
  const safeActor = cleanActor(actor);
  const cleanId = cleanText(id, 100, { required: true });
  const requestedAmount = cleanMoney(amount);
  if (requestedAmount <= 0) throw new Error('finance-amount-invalid');
  return enqueueMutation(options, async () => {
    const current = await readFinanceState(options);
    const found = current.debts.find((row) => row.id === cleanId);
    if (!found || found.actor !== safeActor) throw new Error('finance-debt-not-found');
    const remaining = Math.max(0, Number(found.amount || 0) - Number(found.paidAmount || 0));
    if (remaining <= 0) return current;
    const applied = Math.min(remaining, requestedAmount);
    const now = new Date(options.now || Date.now()).toISOString();
    const payment = { id: cleanText(options.id || randomUUID(), 100, { required: true }), amount: applied, createdAt: now };
    const paidAmount = Math.min(Number(found.amount || 0), Number(found.paidAmount || 0) + applied);
    const debts = current.debts.map((row) => row.id === cleanId ? {
      ...row,
      paidAmount,
      payments: [...(Array.isArray(row.payments) ? row.payments : []), payment].slice(-120),
      paid: paidAmount >= Number(row.amount || 0) - 0.005,
      updatedAt: now,
    } : row);
    const next = normalizeState({ ...current, version: current.version + 1, debts });
    await writeState(next, options);
    return next;
  });
}
async function deleteDebt(actor, id, options = {}) {
  const safeActor = cleanActor(actor);
  const cleanId = cleanText(id, 100, { required: true });
  return enqueueMutation(options, async () => {
    const current = await readFinanceState(options);
    const found = current.debts.find((row) => row.id === cleanId);
    if (!found || found.actor !== safeActor) throw new Error('finance-debt-not-found');
    const next = normalizeState({ ...current, version: current.version + 1, debts: current.debts.filter((row) => row.id !== cleanId) });
    await writeState(next, options);
    return next;
  });
}
async function toggleDebt(actor, id, paid, options = {}) {
  const safeActor = cleanActor(actor);
  const cleanId = cleanText(id, 100, { required: true });
  return enqueueMutation(options, async () => {
    const current = await readFinanceState(options);
    const found = current.debts.find((row) => row.id === cleanId);
    if (!found || found.actor !== safeActor) throw new Error('finance-debt-not-found');
    const now = new Date(options.now || Date.now()).toISOString();
    const markPaid = Boolean(paid);
    if(found.paid===markPaid)return current;
    const payments=[...(found.payments||[])];let paidAmount=Number(found.paidAmount||0);
    if(markPaid){const remaining=Math.max(0,Number(found.amount)-paidAmount);if(remaining>0)payments.push({id:randomUUID(),amount:remaining,createdAt:now});paidAmount=Number(found.amount);}
    else{const index=payments.findLastIndex(payment=>!payment.cancelledAt&&!payment.archived);if(index>=0){paidAmount=Math.max(0,paidAmount-Number(payments[index].amount));payments[index]={...payments[index],cancelledAt:now};}else paidAmount=0;}
    const debts=current.debts.map(row=>row.id===cleanId?{...row,paidAmount,payments,paid:markPaid,updatedAt:now}:row);
    const next = normalizeState({ ...current, version: current.version + 1, debts });
    await writeState(next, options);
    return next;
  });
}
async function recordCapitalSnapshot(actor, payload = {}, options = {}) {
  const safeActor = cleanActor(actor);
  const date = String(payload.date || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('finance-date-invalid');
  const totalRub = cleanCapitalValue(payload.totalRub);
  const totalUsd = cleanCapitalValue(payload.totalUsd);
  return enqueueMutation(options, async () => {
    const current = await readFinanceState(options);
    const rows = current.capitalHistory[safeActor] || [];
    const existing = rows.find((row) => row.date === date);
    const now = new Date(options.now || Date.now()).toISOString();
    const previousUpdatedAt = existing?.updatedAt ? new Date(existing.updatedAt).getTime() : 0;
    const ageMs = previousUpdatedAt > 0 ? Date.now() - previousUpdatedAt : Infinity;
    const sameValue = existing
      && Math.abs(Number(existing.totalRub || 0) - totalRub) < 0.01
      && Math.abs(Number(existing.totalUsd || 0) - totalUsd) < 0.01;
    if (sameValue || (existing && ageMs >= 0 && ageMs < 60 * 60 * 1000 && payload.force !== true)) return current;
    const snapshot = { date, totalRub, totalUsd, updatedAt: now };
    const history = cleanCapitalHistory(rows.filter((row) => row.date !== date).concat(snapshot));
    const next = normalizeState({
      ...current,
      initialized: true,
      version: current.version + 1,
      capitalHistory: { ...current.capitalHistory, [safeActor]: history },
    });
    await writeState(next, options);
    return next;
  });
}

// Only a verified server-side crypto integration may update a linked wallet.
async function syncLinkedWalletBalance(actor, walletId, usdValue, options = {}) {
  const safeActor = cleanActor(actor);
  if (safeActor !== 'Рустам') throw new Error('crypto-owner-only');
  const cleanId = cleanText(walletId, 100, { required: true });
  const balance = cleanWalletBalance(usdValue);
  if (balance < 0) throw new Error('crypto-balance-invalid');
  return enqueueMutation(options, async () => {
    const current = await readFinanceState(options);
    const rows = current.wallets[safeActor] || [];
    const wallet = rows.find(row => row.id === cleanId && !row.archived);
    if (!wallet) throw new Error('crypto-wallet-not-found');
    if (wallet.type !== 'regular') throw new Error('crypto-wallet-credit-unsupported');
    const partial = options.partial === true;
    // A partial Uniswap valuation must not replace a manually-entered higher
    // amount or a wallet which changed since the last automatic sync.
    if (partial) {
      const wasSynced = wallet.cryptoSyncedAmount !== null && Math.abs(Number(wallet.balance) - wallet.cryptoSyncedAmount) < 0.000001;
      if (!wasSynced && Number(wallet.balance) > balance) return current;
    }
    if (Math.abs(Number(wallet.balance) - balance) < 1e-8 && Boolean(wallet.cryptoPartial) === partial) return current;
    const wallets = rows.map(row => row.id === cleanId
      ? { ...row, balance, cryptoPartial: partial, cryptoSyncedAmount: balance } : row);
    const next = normalizeState({ ...current, initialized: true, version: current.version + 1,
      wallets: { ...current.wallets, [safeActor]: wallets } });
    await writeState(next, options);
    return next;
  });
}


function cryptoOperationKey(walletId,operationId){
  const wallet=cleanText(walletId,100,{required:true});
  const op=cleanText(operationId,200,{required:true});
  return 'crypto:'+createHash('sha256').update(wallet+'|'+op).digest('hex');
}
function cryptoOperationMonth(date){
  const d=new Date(date);
  if(Number.isNaN(d.getTime()))throw Error('finance-date-invalid');
  const fields=new Intl.DateTimeFormat('en-US',{year:'numeric',month:'2-digit',timeZone:'Europe/Moscow'}).formatToParts(d);
  const parts=Object.fromEntries(fields.map(f=>[f.type,f.value]));
  return cleanMonth(parts.year+'-'+parts.month);
}
// API transactions already moved funds at the provider. Classification changes
// the finance ledger, never re-debits an API-connected balance.
async function classifyCryptoOperation(actor,payload={},options={}){
  const safeActor=cleanActor(actor);
  if(safeActor!=='Рустам')throw Error('crypto-owner-only');
  const walletId=cleanText(payload.walletId,100,{required:true});
  const operationId=cleanText(payload.operationId,200,{required:true});
  const key=payload.allocationKey||cryptoOperationKey(walletId,operationId);
  if(!/^crypto:[a-f0-9]{64}$/.test(key))throw Error('crypto-allocation-key-invalid');
  const mode=String(payload.mode||''),direction=String(payload.direction||'');
  if(!['transfer','expense'].includes(mode))throw Error('crypto-allocation-mode-invalid');
  if(!['send','receive'].includes(direction)||(mode==='expense'&&direction!=='send'))
    throw Error('crypto-allocation-direction-invalid');
  const targetWalletId=cleanText(payload.targetWalletId,100);
  const categoryId=cleanText(payload.categoryId,100);
  // USDT transfers to a USD/USDT wallet are valued directly from the
  // verified on-chain/exchange amount. The RUB value is only accounting data.
  const autoAmount=payload.autoAmount===true;
  const usdtAmount=autoAmount?cleanAssetAmount(payload.assetAmount):null;
  if(autoAmount&&(mode!=='transfer'||String(payload.assetSymbol||'').toUpperCase()!=='USDT'||!(usdtAmount>0)))
    throw Error('crypto-auto-amount-unsupported');
  const occurredAt=cleanOccurredAt(payload.occurredAt,options.now||Date.now());
  const month=cryptoOperationMonth(occurredAt),note=cleanText(payload.note,120);
  const rates=payload.rates||{};
  const apiIds=new Set(Array.isArray(payload.apiWalletIds)?payload.apiWalletIds:[]);
  if(!apiIds.has(walletId))throw Error('crypto-wallet-not-found');
  return enqueueMutation(options, async()=>{
    const current=await readFinanceState(options);
    const walletRows=current.wallets[safeActor]||[];
    const source=walletRows.find(w=>w.id===walletId&&!w.archived);
    const destination=walletRows.find(w=>w.id===targetWalletId&&!w.archived);
    const category=(current.categories[safeActor]||[]).find(c=>c.id===categoryId&&!c.archived);
    if(!source)throw Error('finance-wallet-not-found');
    if(mode==='transfer'&&(!destination||destination.id===source.id))throw Error('finance-wallet-not-found');
    if(mode==='expense'&&!category)throw Error('finance-category-not-found');
    const rate=currency=>{
      const n=currency==='RUB'?1:Number(rates[currency]);
      if(!Number.isFinite(n)||n<=0)throw Error('finance-rate-invalid');
      return n;
    };
    if(autoAmount){
      const selected=direction==='send'?destination:source;
      if(!selected||!['USD','USDT'].includes(selected.currency))throw Error('crypto-auto-amount-unsupported');
    }
    const rubAmount=autoAmount
      ?cleanMoney(usdtAmount*rate('USDT'))
      :cleanMoney(payload.rubAmount);
    if(rubAmount<=0)throw Error('finance-amount-invalid');
    let wallets=[...walletRows];
    function adjust(id,delta){
      const w=wallets.find(x=>x.id===id);
      if(!w)throw Error('finance-wallet-not-found');
      const value=Number(w.balance||0)+delta;
      if(!Number.isFinite(value)||value>1e12||value<-(Number(w.creditLimit||0)||0)-1e-8)
        throw Error('finance-wallet-insufficient');
      wallets=wallets.map(x=>x.id===id?{...x,balance:cleanWalletBalance(value)}:x);
    }
    const oldExpense=current.personalExpenses.find(r=>r.actor===safeActor&&r.importKey===key);
    const oldTransfer=current.walletTransfers.find(r=>r.actor===safeActor&&r.importKey===key);
    if(oldExpense&&oldTransfer)throw Error('crypto-allocation-duplicate-invalid');
    if(oldExpense&&oldExpense.walletId!==source.id)throw Error('crypto-allocation-source-invalid');
    if(oldTransfer&&![oldTransfer.fromWalletId,oldTransfer.toWalletId].includes(source.id))
      throw Error('crypto-allocation-source-invalid');
    if(oldTransfer){
      if(oldTransfer.balanceAdjustedSource)adjust(oldTransfer.fromWalletId,oldTransfer.sourceAmount);
      if(oldTransfer.balanceAdjustedTarget)adjust(oldTransfer.toWalletId,-oldTransfer.targetAmount);
    }
    const personalExpenses=current.personalExpenses.filter(r=>r.actor!==safeActor||r.importKey!==key);
    const walletTransfers=current.walletTransfers.filter(r=>r.actor!==safeActor||r.importKey!==key);
    const now=new Date(options.now||Date.now()).toISOString(),id='crypto-op-'+key.slice(7,47);
    const allocation={mode,key,rubAmount,note,direction};
    if(mode==='expense'){
      const amount=cleanMoney(rubAmount/rate(category.currency));
      const sourceAmount=cleanAssetAmount(rubAmount/rate(source.currency));
      if(amount<=0||sourceAmount<=0)throw Error('finance-amount-invalid');
      personalExpenses.push({
        id,actor:safeActor,month,categoryId:category.id,amount,note,label:'',
        walletId:source.id,sourceAmount,sourceCurrency:source.currency,
        targetCurrency:category.currency,exchangeRate:rate(source.currency)/rate(category.currency),
        rubAmount,manualAdjustment:false,importKey:key,requestId:key.slice(0,100),
        occurredAt,createdAt:oldExpense?.createdAt||now,updatedAt:now,
      });
      allocation.categoryId=category.id;
    }else{
      const from=direction==='send'?source:destination,to=direction==='send'?destination:source;
      const convertedAmount=currency=>autoAmount&&['USD','USDT'].includes(currency)
        ?cleanAssetAmount(usdtAmount*rate('USDT')/rate(currency))
        :cleanAssetAmount(rubAmount/rate(currency));
      const sourceAmount=convertedAmount(from.currency);
      const targetAmount=convertedAmount(to.currency);
      if(sourceAmount<=0||targetAmount<=0)throw Error('finance-amount-invalid');
      const balanceAdjustedSource=!apiIds.has(from.id),balanceAdjustedTarget=!apiIds.has(to.id);
      if(balanceAdjustedSource)adjust(from.id,-sourceAmount);
      if(balanceAdjustedTarget)adjust(to.id,targetAmount);
      walletTransfers.push({
        id,actor:safeActor,month,fromWalletId:from.id,toWalletId:to.id,
        sourceAmount,sourceCurrency:from.currency,targetAmount,targetCurrency:to.currency,
        sourceRate:rate(from.currency),targetRate:rate(to.currency),rubAmount,note,
        importKey:key,balanceAdjustedSource,balanceAdjustedTarget,
        occurredAt,createdAt:oldTransfer?.createdAt||now,
      });
      allocation.targetWalletId=destination.id;
      if(autoAmount){
        allocation.autoAmount=true;
        allocation.assetAmount=usdtAmount;
        allocation.assetSymbol='USDT';
        allocation.targetAmount=targetAmount;
        allocation.targetCurrency=to.currency;
      }
    }
    let next=normalizeState({...current,initialized:true,version:current.version+1,
      wallets:{...current.wallets,[safeActor]:wallets},personalExpenses,walletTransfers});
    for(const m of new Set([oldExpense?.month,month].filter(Boolean))){
      next=normalizeState({...next,personal:syncPersonalMonthExpenses(next,safeActor,m,now)});
    }
    await writeState(next,options);
    return {state:next,allocation};
  });
}

function resetMutationQueueForTests() { mutationTail = Promise.resolve(); }

module.exports = {
  NAMESPACE, TTL_SECONDS, DEFAULT_CATEGORIES, DEFAULT_CATEGORY_LABELS, cleanMonth, cleanMoney, cleanSignedMoney, cleanAssetAmount, cleanWalletBalance, cleanCurrency, cleanExpenseLabel, cleanExpenseLabels, cleanObligations, cleanPlan, cleanCapitalHistory, cleanSharedItems, splitAmounts, personalAmounts,
  normalizeState, viewState, expenseTotal, incomeTotal, readFinanceState, saveFinanceMonth, savePersonalMonth, savePersonalIncome,
  saveFinancePlan, applyMonthlyFinancePlan, setFinanceObligationPaid, saveWallet, deleteWallet, reorderWallets, saveWalletIncome, deleteWalletIncome, saveWalletTransfer, deleteWalletTransfer, saveExpenseCategory, updateExpenseCategory, addExpenseCategoryLabel, archiveExpenseCategory, reorderExpenseCategories, deleteExpenseCategory, savePersonalExpense, importPersonalExpenses, deletePersonalExpense,
  saveDebt, payDebt, deleteDebt, toggleDebt, recordCapitalSnapshot, syncLinkedWalletBalance, cryptoOperationKey, classifyCryptoOperation, resetMutationQueueForTests,
};

