'use strict';

// Dzienny raport PV i magazynu na Discord (webhook). Tylko czyste funkcje i jedna wysyłka;
// harmonogram siedzi w server.js. Liczby w formacie polskim (przecinek dziesiętny).

const WEEKDAYS = ['niedziela', 'poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota'];
const REPORT_WINDOW_MINUTES = 30;   // raport wychodzi tylko tuż po pełnej godzinie, żeby restart później nie powtarzał

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const fmt = (v, digits = 1) => Number(v).toFixed(digits).replace('.', ',');

function isValidWebhook(url) {
  if (typeof url !== 'string') return false;
  try { return new URL(url).protocol === 'https:'; } catch (_) { return false; }
}

function warsawParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Warsaw', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  const v = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return { date: `${v.year}-${v.month}-${v.day}`, hour: Number(v.hour), minute: Number(v.minute) };
}

// Czy teraz jest pora raportu: okno [hour:00, hour:30) i jeszcze nie wysłano dziś.
function shouldSend(parts, reportHour, lastSentDate) {
  return parts.hour === reportHour && parts.minute < REPORT_WINDOW_MINUTES && parts.date !== lastSentDate;
}

function weekdayOf(dateString) {
  return WEEKDAYS[new Date(`${dateString}T12:00:00Z`).getUTCDay()];
}

function formatDailyReport({ date, eff, soc, soc2 }) {
  const e = eff || {};
  const [y, m, d] = date.split('-');
  const lines = [`☀️ **PV i magazyn energii, ${weekdayOf(date)} ${d}.${m}.${y}**`];

  const production = [];
  if (isNum(e.solarKwh)) production.push(`produkcja PV **${fmt(e.solarKwh)} kWh**`);
  if (isNum(e.forecastKwh) && e.forecastKwh > 0) production.push(`prognoza ${fmt(e.forecastKwh)} kWh`);
  if (isNum(e.consumptionKwh)) production.push(`zużycie domu ${fmt(e.consumptionKwh)} kWh`);
  if (production.length) lines.push(production.join(' · '));

  const grid = [];
  if (isNum(e.fromGridKwh)) grid.push(`z sieci ${fmt(e.fromGridKwh)} kWh`);
  if (isNum(e.toGridKwh)) grid.push(`do sieci ${fmt(e.toGridKwh)} kWh`);
  if (isNum(e.independence)) grid.push(`niezależność ${fmt(e.independence, 0)}%`);
  if (grid.length) lines.push(`🔌 ${grid.join(' · ')}`);

  const battery = [];
  if (isNum(e.batChgKwh)) battery.push(`ładowanie ${fmt(e.batChgKwh)} kWh`);
  if (isNum(e.batDsgKwh)) battery.push(`rozładowanie ${fmt(e.batDsgKwh)} kWh`);
  const socs = [soc, soc2].filter((v) => isNum(v) && v > 0);
  if (socs.length) battery.push(`teraz ${socs.map((v) => `${fmt(v, 0)}%`).join(' / ')}`);
  if (battery.length) lines.push(`🔋 ${battery.join(' · ')}`);

  const money = [];
  if (isNum(e.earningsToday) && e.earningsToday > 0) money.push(`zarobek dziś ${fmt(e.earningsToday, 2)} zł`);
  if (isNum(e.co2g) && e.co2g > 0) money.push(`CO₂ ${fmt(e.co2g / 1000, 1)} kg unikniętego`);
  if (isNum(e.forecastTomorrow) && e.forecastTomorrow > 0) money.push(`jutro prognoza PV ${fmt(e.forecastTomorrow)} kWh`);
  if (money.length) lines.push(`💶 ${money.join(' · ')}`);

  if (lines.length === 1) lines.push('Brak danych z EcoFlow (sprawdź połączenie dashboardu).');
  return lines.join('\n');
}

async function sendWebhook(axios, url, text) {
  try {
    const res = await axios.post(url, { content: String(text).slice(0, 1900) }, {
      headers: { 'User-Agent': 'ecoflow-dashboard/1.0' }, timeout: 10000, validateStatus: () => true,
    });
    return res.status < 300;
  } catch (_) {
    return false;
  }
}

module.exports = { isValidWebhook, warsawParts, shouldSend, formatDailyReport, sendWebhook, REPORT_WINDOW_MINUTES };
