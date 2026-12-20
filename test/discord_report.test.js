'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  isValidWebhook, warsawParts, shouldSend, formatDailyReport, sendWebhook,
} = require('../backend/discord_report');

const EFF = {
  solarKwh: 3.2, forecastKwh: 4.1, consumptionKwh: 28.4, fromGridKwh: 22.1, toGridKwh: 0.4,
  independence: 22.4, batChgKwh: 3, batDsgKwh: 2.7, earningsToday: 1.23, co2g: 2500, forecastTomorrow: 3.8,
};

test('accepts only https webhook URLs', () => {
  assert.equal(isValidWebhook('https://discord.com/api/webhooks/1/abc'), true);
  for (const bad of ['', undefined, null, 'http://discord.com/x', 'discord.com/x', 'not a url', 42]) {
    assert.equal(isValidWebhook(bad), false);
  }
});

test('warsawParts uses Europe/Warsaw time, not UTC', () => {
  // 2026-12-20 20:05 UTC = 21:05 CET
  assert.deepEqual(warsawParts(new Date('2026-12-20T20:05:00Z')), { date: '2026-12-20', hour: 21, minute: 5 });
  // 2026-06-20 20:05 UTC = 22:05 CEST
  assert.deepEqual(warsawParts(new Date('2026-06-20T20:05:00Z')), { date: '2026-06-20', hour: 22, minute: 5 });
  // date rolls over at local midnight
  assert.equal(warsawParts(new Date('2026-12-20T23:30:00Z')).date, '2026-12-21');
});

test('report is due only in the first 30 minutes of the hour and once per day', () => {
  const at = (hour, minute, date = '2026-12-20') => ({ date, hour, minute });
  assert.equal(shouldSend(at(21, 0), 21, null), true);
  assert.equal(shouldSend(at(21, 29), 21, null), true);
  assert.equal(shouldSend(at(21, 30), 21, null), false);
  assert.equal(shouldSend(at(20, 59), 21, null), false);
  assert.equal(shouldSend(at(22, 5), 21, null), false);
  assert.equal(shouldSend(at(21, 10), 21, '2026-12-20'), false);
  assert.equal(shouldSend(at(21, 10, '2026-12-21'), 21, '2026-12-20'), true);
});

test('report is Polish with decimal commas and weekday', () => {
  const text = formatDailyReport({ date: '2026-12-20', eff: EFF, soc: 64, soc2: 61 });
  assert.match(text, /niedziela 20\.12\.2026/);
  assert.match(text, /produkcja PV \*\*3,2 kWh\*\*/);
  assert.match(text, /prognoza 4,1 kWh/);
  assert.match(text, /zużycie domu 28,4 kWh/);
  assert.match(text, /z sieci 22,1 kWh · do sieci 0,4 kWh · niezależność 22%/);
  assert.match(text, /ładowanie 3,0 kWh · rozładowanie 2,7 kWh · teraz 64% \/ 61%/);
  assert.match(text, /zarobek dziś 1,23 zł/);
  assert.match(text, /CO₂ 2,5 kg/);
  assert.match(text, /jutro prognoza PV 3,8 kWh/);
  assert.doesNotMatch(text.split('\n').slice(1).join('\n'), /\d\.\d/);   // bez kropek dziesiętnych (nagłówek ma datę)
});

test('missing values are skipped and an empty report says so', () => {
  const partial = formatDailyReport({ date: '2026-12-20', eff: { solarKwh: 0.5, independence: NaN }, soc: 0 });
  assert.match(partial, /produkcja PV \*\*0,5 kWh\*\*/);
  assert.doesNotMatch(partial, /niezależność|teraz|zarobek/);
  const empty = formatDailyReport({ date: '2026-12-20', eff: {} });
  assert.match(empty, /Brak danych z EcoFlow/);
  assert.match(formatDailyReport({ date: '2026-12-20' }), /Brak danych z EcoFlow/);
});

test('sendWebhook posts JSON with a user agent and reports success or failure', async () => {
  const calls = [];
  const ok = { post: async (url, body, opts) => { calls.push({ url, body, opts }); return { status: 204 }; } };
  assert.equal(await sendWebhook(ok, 'https://hook.invalid/a', 'treść'), true);
  assert.deepEqual(calls[0].body, { content: 'treść' });
  assert.ok(calls[0].opts.headers['User-Agent']);
  assert.equal(await sendWebhook({ post: async () => ({ status: 500 }) }, 'https://hook.invalid/a', 'x'), false);
  assert.equal(await sendWebhook({ post: async () => { throw new Error('down'); } }, 'https://hook.invalid/a', 'x'), false);
});
