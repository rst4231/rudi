const {createMonthlyWeatherService}=require('./weather-months.cjs');
const URL = 'https://api.open-meteo.com/v1/forecast?latitude=59.9386&longitude=30.3141&current=temperature_2m,apparent_temperature,weather_code,precipitation,rain&hourly=precipitation_probability,precipitation,rain,temperature_2m,apparent_temperature,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_min,temperature_2m_max,precipitation_sum,sunrise,sunset,wind_speed_10m_max,precipitation_probability_max&forecast_days=16&timezone=Europe%2FMoscow';
const FRESH = 15 * 60 * 1000;
const MAX_AGE = 2 * 60 * 60 * 1000;
function valid(data) {
  const daily = data?.daily;
  const numericKeys = ['temperature_2m_min', 'temperature_2m_max', 'precipitation_sum'];
  const sunKeys = ['time', 'sunrise', 'sunset'];
  const days = Array.isArray(daily?.time) ? daily.time.length : 0;
  return Number.isFinite(data?.current?.temperature_2m) && Number.isFinite(data?.current?.weather_code)
    && days > 0
    && numericKeys.every(key => Array.isArray(daily?.[key]) && daily[key].length === days && daily[key].every(Number.isFinite))
    && sunKeys.every(key => Array.isArray(daily?.[key]) && daily[key].length === days && daily[key].every(value => typeof value === 'string' && value.length > 0));
}
function normalizeForecast(data){
  const daily=data?.daily||{},hourly=data?.hourly||{};
  const required=['temperature_2m_min','temperature_2m_max','precipitation_sum'];
  const validDays=(Array.isArray(daily.time)?daily.time:[]).map((date,index)=>({date,index})).filter(({date,index})=>
    typeof date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&required.every(key=>Number.isFinite(daily[key]?.[index]))&&
    (!Array.isArray(daily.weather_code)||Number.isFinite(daily.weather_code[index]))&&
    ['sunrise','sunset'].every(key=>typeof daily[key]?.[index]==='string'&&daily[key][index].length>0));
  const dates=new Set(validDays.map(item=>item.date));
  const mapArrays=(source,indices)=>Object.fromEntries(Object.entries(source).map(([key,value])=>[key,Array.isArray(value)?indices.map(index=>value[index]):value]));
  const hours=(Array.isArray(hourly.time)?hourly.time:[]).map((time,index)=>({time,index})).filter(({time,index})=>
    typeof time==='string'&&dates.has(time.slice(0,10))&&
    ['temperature_2m','apparent_temperature','weather_code','wind_speed_10m','precipitation_probability','precipitation','rain']
      .every(key=>!Array.isArray(hourly[key])||Number.isFinite(hourly[key][index])));
  return {...data,daily:mapArrays(daily,validDays.map(item=>item.index)),hourly:mapArrays(hourly,hours.map(item=>item.index))};
}
function createWeatherService({fetchImpl = globalThis.fetch, now = Date.now, timeoutMs = 6000, latitude = 59.9386, longitude = 30.3141} = {}) {
  let cached = null, flight = null;
  return async function getWeather() {
    if (cached && now() - cached.fetchedAt < FRESH) return cached;
    if (flight) return flight;
    flight = (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetchImpl(URL.replace('latitude=59.9386&longitude=30.3141','latitude='+latitude+'&longitude='+longitude), {signal: controller.signal});
        if (!response.ok) throw new Error('Weather provider unavailable');
        const data = normalizeForecast(await response.json());
        if (!valid(data)) throw new Error('Invalid forecast');
        cached = {current: data.current, hourly: data.hourly || {}, daily: data.daily, fetchedAt: now(), stale: false};
        return cached;
      } catch (error) {
        if (cached && now() - cached.fetchedAt <= MAX_AGE) return {...cached, stale: true};
        throw error;
      } finally { clearTimeout(timer); }
    })();
    try { return await flight; } finally { flight = null; }
  };
}
const getWeather = createWeatherService();
const CITIES={spb:{latitude:59.9386,longitude:30.3141},murino:{latitude:60.0479,longitude:30.452},moscow:{latitude:55.7558,longitude:37.6173},belgorod:{latitude:50.5954,longitude:36.5873},bali:{latitude:-8.65,longitude:115.2167},bangkok:{latitude:13.7563,longitude:100.5018},antalya:{latitude:36.8969,longitude:30.7133},cairo:{latitude:30.0444,longitude:31.2357}};
const weatherServices={spb:getWeather},monthlyServices={};
for(const [city,coordinates] of Object.entries(CITIES)){
 if(city!=='spb')weatherServices[city]=createWeatherService(coordinates);
 monthlyServices[city]=createMonthlyWeatherService(coordinates);
}
async function handleWeatherRequest(req, res) {
  if (req.method !== 'GET') { res.setHeader('Allow', 'GET'); return res.status(405).json({error: 'Method not allowed'}); }
  try {
    const monthly=req.query?.range==='months',city=req.query?.city||'spb';
    if(!Object.hasOwn(CITIES,city))return res.status(400).json({error:'Unknown weather city'});
    const data = await (monthly?monthlyServices[city]():weatherServices[city]());
    res.setHeader('Cache-Control', data.stale ? 'no-store' : monthly?'public, max-age=60, s-maxage=3600':'public, max-age=60, s-maxage=600');
    return res.status(200).json(data);
  } catch (_) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(503).json({error: 'Weather temporarily unavailable'});
  }
}
module.exports = {createMonthlyWeatherService, createWeatherService, getWeather, getMonthlyWeather:monthlyServices.spb, handleWeatherRequest, normalizeForecast};
