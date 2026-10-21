import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clamp,
  clamp01,
  round1,
  round2,
  fmtC,
  fmtScore,
  parseDate,
  formatDate,
  isDate,
  addDays,
  localDateISO,
  timeOfDay,
  dateOf,
  parseHhMm,
  minutesToHhMm,
  escapeHtml,
} from '../src/util.js';

test('clamp keeps values inside the range', () => {
  assert.equal(clamp(5, 0, 10), 5);
  assert.equal(clamp(-1, 0, 10), 0);
  assert.equal(clamp(11, 0, 10), 10);
});

test('clamp01 keeps values inside 0..1', () => {
  assert.equal(clamp01(0.5), 0.5);
  assert.equal(clamp01(-0.2), 0);
  assert.equal(clamp01(1.2), 1);
});

test('round1 and round2 round to 1 and 2 decimals', () => {
  assert.equal(round1(38.45), 38.5);
  assert.equal(round1(38.44), 38.4);
  assert.equal(round2(0.9213), 0.92);
  assert.equal(round2(0.9251), 0.93);
});

test('fmtC prints integers without decimals', () => {
  assert.equal(fmtC(38), '38 °C');
  assert.equal(fmtC(38.5), '38.5 °C');
  assert.equal(fmtC(38.44), '38.4 °C');
});

test('fmtScore keeps two decimals', () => {
  assert.equal(fmtScore(0.9213), '0.92');
  assert.equal(fmtScore(1), '1.00');
});

test('parseDate rejects bad strings', () => {
  assert.throws(() => parseDate('nope'));
  assert.throws(() => parseDate('2026/10/22'));
});

test('parseDate and formatDate round trip', () => {
  assert.equal(formatDate(parseDate('2026-10-22')), '2026-10-22');
  assert.equal(formatDate(parseDate('2026-01-05')), '2026-01-05');
});

test('isDate accepts real dates only', () => {
  assert.equal(isDate('2026-10-22'), true);
  assert.equal(isDate('2026-02-30'), false);
  assert.equal(isDate('2026-13-01'), false);
  assert.equal(isDate('22-10-2026'), false);
});

test('addDays handles month ends and leap years', () => {
  assert.equal(addDays('2026-10-31', 1), '2026-11-01');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(addDays('2026-10-22', -5), '2026-10-17');
});

test('localDateISO shifts by the UTC offset', () => {
  const now = new Date(Date.UTC(2026, 9, 21, 22, 30));
  assert.equal(localDateISO(39600, now), '2026-10-22');
  assert.equal(localDateISO(-18000, now), '2026-10-21');
});

test('timeOfDay extracts HH:MM', () => {
  assert.equal(timeOfDay('2026-10-22T14:00'), '14:00');
  assert.equal(timeOfDay('2026-10-22T09:30'), '09:30');
});

test('dateOf extracts YYYY-MM-DD', () => {
  assert.equal(dateOf('2026-10-22T14:00'), '2026-10-22');
  assert.equal(dateOf('2026-10-22'), '2026-10-22');
});

test('parseHhMm parses valid times and rejects bad ones', () => {
  assert.equal(parseHhMm('09:00'), 540);
  assert.equal(parseHhMm('23:59'), 1439);
  assert.equal(parseHhMm('00:00'), 0);
  assert.equal(parseHhMm('9:00'), 540);
  assert.equal(parseHhMm('24:00'), null);
  assert.equal(parseHhMm('12:60'), null);
  assert.equal(parseHhMm('0900'), null);
});

test('minutesToHhMm formats times', () => {
  assert.equal(minutesToHhMm(540), '09:00');
  assert.equal(minutesToHhMm(90), '01:30');
  assert.equal(minutesToHhMm(1439), '23:59');
});

test('escapeHtml escapes markup characters', () => {
  assert.equal(escapeHtml('<script>alert("x")</script>'), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
  assert.equal(escapeHtml("it's & that"), 'it&#39;s &amp; that');
});