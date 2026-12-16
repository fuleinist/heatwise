import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  validateConfig,
  normalizeConfig,
  loadConfig,
  templateConfig,
  DEFAULTS,
} from '../src/config.js';

function base(): Record<string, unknown> {
  return {
    version: 1,
    home: { latitude: -33.73, longitude: 151.05 },
    household: [{ id: 'sam', name: 'Sam' }],
  };
}

function withTempFile(content: string, fn: (path: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'heatwise-test-'));
  const path = join(dir, 'heatwise.json');
  writeFileSync(path, content);
  try {
    fn(path);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('a minimal config passes with no errors and no warnings', () => {
  const { errors, warnings } = validateConfig(base());
  assert.deepEqual(errors, []);
  assert.deepEqual(warnings, []);
});

test('a non-object config fails', () => {
  const { errors } = validateConfig('x');
  assert.match(errors[0], /JSON object/);
});

test('version must be 1', () => {
  assert.match(validateConfig({ ...base(), version: 2 }).errors.join(' '), /version must be 1/);
  const noVersion = base();
  delete noVersion.version;
  assert.match(validateConfig(noVersion).errors.join(' '), /version must be 1/);
});

test('home must exist and hold valid coordinates', () => {
  const noHome = base();
  delete noHome.home;
  assert.match(validateConfig(noHome).errors.join(' '), /home object is required/);
  assert.match(
    validateConfig({ ...base(), home: { latitude: 'x', longitude: 151 } }).errors.join(' '),
    /home\.latitude/,
  );
  assert.match(
    validateConfig({ ...base(), home: { latitude: 91, longitude: 151 } }).errors.join(' '),
    /home\.latitude/,
  );
  assert.match(
    validateConfig({ ...base(), home: { latitude: -33, longitude: 181 } }).errors.join(' '),
    /home\.longitude/,
  );
  assert.match(
    validateConfig({ ...base(), home: { latitude: -33, longitude: 151, name: 5 } }).errors.join(' '),
    /home\.name/,
  );
});

test('boundary coordinates pass', () => {
  const { errors } = validateConfig({ ...base(), home: { latitude: -90, longitude: 180 } });
  assert.deepEqual(errors, []);
});

test('household must hold at least one member', () => {
  const none = base();
  delete none.household;
  assert.match(validateConfig(none).errors.join(' '), /at least one member/);
  assert.match(validateConfig({ ...base(), household: [] }).errors.join(' '), /at least one member/);
});

test('member ids must be unique', () => {
  const cfg = {
    ...base(),
    household: [
      { id: 'a', name: 'A' },
      { id: 'a', name: 'B' },
    ],
  };
  assert.match(validateConfig(cfg).errors.join(' '), /duplicate/);
});

test('member id and name must be non-empty strings', () => {
  assert.match(
    validateConfig({ ...base(), household: [{ id: '', name: 'A' }] }).errors.join(' '),
    /id must be a non-empty string/,
  );
  assert.match(
    validateConfig({ ...base(), household: [{ id: 'a', name: '' }] }).errors.join(' '),
    /name must be a non-empty string/,
  );
});

test('age must be an integer from 0 to 120', () => {
  assert.match(
    validateConfig({ ...base(), household: [{ id: 'a', name: 'A', age: -1 }] }).errors.join(' '),
    /age must be an integer/,
  );
  assert.match(
    validateConfig({ ...base(), household: [{ id: 'a', name: 'A', age: 3.5 }] }).errors.join(' '),
    /age must be an integer/,
  );
  assert.match(
    validateConfig({ ...base(), household: [{ id: 'a', name: 'A', age: 121 }] }).errors.join(' '),
    /age must be an integer/,
  );
});

test('unknown flags are reported with the valid list', () => {
  const cfg = { ...base(), household: [{ id: 'a', name: 'A', flags: ['pilot'] }] };
  const { errors } = validateConfig(cfg);
  assert.match(errors.join(' '), /pilot/);
  assert.match(errors.join(' '), /elderly/);
});

test('lives-alone on a household member warns', () => {
  const cfg = { ...base(), household: [{ id: 'a', name: 'A', flags: ['lives-alone'] }] };
  const { errors, warnings } = validateConfig(cfg);
  assert.deepEqual(errors, []);
  assert.match(warnings.join(' '), /fits contacts better/);
});

test('contacts must be an array when present', () => {
  assert.match(validateConfig({ ...base(), contacts: 'x' }).errors.join(' '), /contacts must be an array/);
});

test('duplicate contact ids are reported', () => {
  const cfg = {
    ...base(),
    contacts: [
      { id: 't', name: 'T' },
      { id: 't', name: 'U' },
    ],
  };
  assert.match(validateConfig(cfg).errors.join(' '), /duplicate/);
});

test('pets must be an array of names', () => {
  assert.match(validateConfig({ ...base(), pets: [1] }).errors.join(' '), /pets must be an array/);
  assert.match(validateConfig({ ...base(), pets: [' '] }).errors.join(' '), /pets must be an array/);
});

test('thresholds must stay in range', () => {
  assert.match(
    validateConfig({ ...base(), thresholds: { dayTempC: 19 } }).errors.join(' '),
    /dayTempC/,
  );
  assert.match(
    validateConfig({ ...base(), thresholds: { dayTempC: 51 } }).errors.join(' '),
    /dayTempC/,
  );
  assert.match(
    validateConfig({ ...base(), thresholds: { nightTempC: 36 } }).errors.join(' '),
    /nightTempC/,
  );
});

test('plan.days must be an integer from 1 to 14', () => {
  assert.match(validateConfig({ ...base(), plan: { days: 0 } }).errors.join(' '), /plan\.days/);
  assert.match(validateConfig({ ...base(), plan: { days: 15 } }).errors.join(' '), /plan\.days/);
  assert.match(validateConfig({ ...base(), plan: { days: 3.5 } }).errors.join(' '), /plan\.days/);
});

test('checkInWindows must hold two HH:MM times', () => {
  assert.match(
    validateConfig({ ...base(), plan: { checkInWindows: ['09:00'] } }).errors.join(' '),
    /checkInWindows/,
  );
  assert.match(
    validateConfig({ ...base(), plan: { checkInWindows: ['09:00', '7pm'] } }).errors.join(' '),
    /checkInWindows/,
  );
});

test('checkInWindows order gives a warning', () => {
  const { errors, warnings } = validateConfig({
    ...base(),
    plan: { checkInWindows: ['19:00', '09:00'] },
  });
  assert.deepEqual(errors, []);
  assert.match(warnings.join(' '), /morning window should come first/);
});

test('notify server must be http(s) and an empty topic warns', () => {
  assert.match(
    validateConfig({ ...base(), notify: { server: 'ntfy.sh' } }).errors.join(' '),
    /notify\.server/,
  );
  const { errors, warnings } = validateConfig({ ...base(), notify: { server: 'https://ntfy.sh', topic: '' } });
  assert.deepEqual(errors, []);
  assert.match(warnings.join(' '), /notifications are off/);
});

test('normalizeConfig fills defaults', () => {
  const cfg = normalizeConfig(base());
  assert.equal(cfg.dataDir, DEFAULTS.dataDir);
  assert.equal(cfg.thresholds.dayTempC, 32);
  assert.equal(cfg.thresholds.nightTempC, 20);
  assert.equal(cfg.plan.days, 7);
  assert.deepEqual(cfg.plan.checkInWindows, ['09:00', '19:00']);
  assert.equal(cfg.notify.server, 'https://ntfy.sh');
  assert.equal(cfg.notify.topic, '');
  assert.deepEqual(cfg.contacts, []);
  assert.deepEqual(cfg.pets, []);
});

test('normalizeConfig keeps provided values', () => {
  const cfg = normalizeConfig({
    ...base(),
    dataDir: 'state',
    thresholds: { dayTempC: 30, nightTempC: 18 },
    plan: { days: 5, checkInWindows: ['08:00', '20:00'] },
    notify: { server: 'https://ntfy.example', topic: 'home' },
    pets: ['Biscuit'],
    contacts: [{ id: 'ted', name: 'Ted', relationship: 'neighbour' }],
  });
  assert.equal(cfg.dataDir, 'state');
  assert.equal(cfg.thresholds.dayTempC, 30);
  assert.equal(cfg.plan.days, 5);
  assert.deepEqual(cfg.plan.checkInWindows, ['08:00', '20:00']);
  assert.equal(cfg.notify.topic, 'home');
  assert.deepEqual(cfg.pets, ['Biscuit']);
  assert.equal(cfg.contacts[0].id, 'ted');
});

test('templateConfig produces a valid config', () => {
  const raw = JSON.parse(templateConfig());
  const { errors } = validateConfig(raw);
  assert.deepEqual(errors, []);
});

test('loadConfig reads a valid file', () => {
  withTempFile(templateConfig(), (path) => {
    const { config, warnings } = loadConfig(path);
    assert.equal(config.version, 1);
    assert.ok(Array.isArray(warnings));
  });
});

test('loadConfig reports a missing file', () => {
  assert.throws(() => loadConfig('G:/dev/projects/heatwise/does-not-exist.json'), /cannot read config/);
});

test('loadConfig reports bad JSON', () => {
  withTempFile('{oops', (path) => {
    assert.throws(() => loadConfig(path), /not valid JSON/);
  });
});

test('loadConfig reports validation errors', () => {
  withTempFile('{"version": 1, "home": {"latitude": 999, "longitude": 0}, "household": []}', (path) => {
    assert.throws(() => loadConfig(path), /error\(s\)/);
  });
});

test('blackout config validates and normalizes', () => {
  const raw = {
    ...base(),
    blackout: {
      coolRoom: 'Back bedroom',
      indoorTempC: 27,
      centresFile: 'data/cooling-centres.json',
    },
  };
  const { errors, warnings } = validateConfig(raw);
  assert.deepEqual(errors, []);
  assert.deepEqual(warnings, []);

  const cfg = normalizeConfig(raw);
  assert.deepEqual(cfg.blackout, {
    coolRoom: 'Back bedroom',
    indoorTempC: 27,
    centresFile: 'data/cooling-centres.json',
  });
});

test('bad blackout config fields report errors', () => {
  assert.match(
    validateConfig({ ...base(), blackout: 'nope' }).errors.join(' '),
    /blackout must be an object/,
  );
  assert.match(
    validateConfig({ ...base(), blackout: { indoorTempC: 5 } }).errors.join(' '),
    /blackout\.indoorTempC/,
  );
  assert.match(
    validateConfig({ ...base(), blackout: { indoorTempC: 60 } }).errors.join(' '),
    /blackout\.indoorTempC/,
  );
  assert.match(
    validateConfig({ ...base(), blackout: { coolRoom: '  ' } }).errors.join(' '),
    /blackout\.coolRoom/,
  );
  assert.match(
    validateConfig({ ...base(), blackout: { centresFile: '' } }).errors.join(' '),
    /blackout\.centresFile/,
  );
});