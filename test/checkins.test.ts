import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  CHECKIN_STATUSES,
  checkinsPath,
  isCheckInStatus,
  parseCheckIn,
  loadCheckIns,
  appendCheckIn,
  checkInsOn,
  nextCheckInId,
} from '../src/checkins.js';
import type { CheckInEntry } from '../src/checkins.js';

function entry(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'c-20260112-1',
    date: '2026-01-12',
    time: '09:00',
    contactId: 'ted',
    status: 'ok',
    loggedAt: '2026-01-12T09:05:00.000Z',
    ...over,
  };
}

function withTempDir(fn: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'heatwise-checkins-'));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('CHECKIN_STATUSES holds the three outcomes', () => {
  assert.deepEqual([...CHECKIN_STATUSES], ['ok', 'need-help', 'unreachable']);
});

test('isCheckInStatus guards the vocabulary', () => {
  assert.equal(isCheckInStatus('ok'), true);
  assert.equal(isCheckInStatus('need-help'), true);
  assert.equal(isCheckInStatus('unreachable'), true);
  assert.equal(isCheckInStatus('fine'), false);
});

test('parseCheckIn reads a valid entry', () => {
  const e = parseCheckIn(entry());
  assert.ok(e);
  assert.equal(e.id, 'c-20260112-1');
  assert.equal(e.contactId, 'ted');
  assert.equal(e.status, 'ok');
  const withNote = parseCheckIn(entry({ note: 'all good' }));
  assert.equal(withNote?.note, 'all good');
});

test('parseCheckIn rejects bad entries', () => {
  assert.equal(parseCheckIn(null), null);
  assert.equal(parseCheckIn('x'), null);
  assert.equal(parseCheckIn(entry({ id: '' })), null);
  assert.equal(parseCheckIn(entry({ date: '2026-02-30' })), null);
  assert.equal(parseCheckIn(entry({ time: '9pm' })), null);
  assert.equal(parseCheckIn(entry({ contactId: '' })), null);
  assert.equal(parseCheckIn(entry({ status: 'fine' })), null);
  assert.equal(parseCheckIn(entry({ note: 7 })), null);
  const noLogged = entry();
  delete noLogged.loggedAt;
  assert.equal(parseCheckIn(noLogged), null);
});

test('checkinsPath points to the log file', () => {
  assert.equal(checkinsPath('data'), join('data', 'checkins.jsonl'));
});

test('loadCheckIns returns an empty list for a missing file', () => {
  assert.deepEqual(loadCheckIns('G:/dev/projects/heatwise/no-such-file.jsonl'), []);
});

test('loadCheckIns skips bad lines and keeps good ones', () => {
  withTempDir((dir) => {
    const path = join(dir, 'checkins.jsonl');
    writeFileSync(
      path,
      [JSON.stringify(entry()), '{oops', '', JSON.stringify(entry({ id: 'c-20260112-2' }))].join('\n') + '\n',
      'utf8',
    );
    const list = loadCheckIns(path);
    assert.equal(list.length, 2);
    assert.equal(list[1].id, 'c-20260112-2');
  });
});

test('appendCheckIn and loadCheckIns round trip', () => {
  withTempDir((dir) => {
    const path = checkinsPath(dir);
    const first = parseCheckIn(entry()) as CheckInEntry;
    appendCheckIn(path, first);
    appendCheckIn(path, { ...first, id: 'c-20260112-2', time: '19:30' });
    const list = loadCheckIns(path);
    assert.equal(list.length, 2);
    assert.equal(list[0].time, '09:00');
    assert.equal(list[1].time, '19:30');
  });
});

test('appendCheckIn creates missing directories', () => {
  withTempDir((dir) => {
    const path = join(dir, 'deep', 'nested', 'checkins.jsonl');
    appendCheckIn(path, parseCheckIn(entry()) as CheckInEntry);
    assert.equal(loadCheckIns(path).length, 1);
  });
});

test('checkInsOn filters by date', () => {
  const a = parseCheckIn(entry()) as CheckInEntry;
  const b = { ...a, id: 'c-20260113-1', date: '2026-01-13' };
  assert.equal(checkInsOn([a, b], '2026-01-12').length, 1);
  assert.equal(checkInsOn([a, b], '2026-01-14').length, 0);
});

test('nextCheckInId counts per day', () => {
  const a = parseCheckIn(entry()) as CheckInEntry;
  assert.equal(nextCheckInId([], '2026-01-12'), 'c-20260112-1');
  assert.equal(nextCheckInId([a], '2026-01-12'), 'c-20260112-2');
  const c = { ...a, id: 'c-20260112-7' };
  assert.equal(nextCheckInId([a, c], '2026-01-12'), 'c-20260112-8');
  assert.equal(nextCheckInId([a, c], '2026-01-13'), 'c-20260113-1');
});

test('nextCheckInId tolerates odd suffixes', () => {
  const a = parseCheckIn(entry()) as CheckInEntry;
  const odd = { ...a, id: 'c-20260112-x' };
  assert.equal(nextCheckInId([odd], '2026-01-12'), 'c-20260112-1');
});