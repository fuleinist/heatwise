import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  HEAT_FLAGS,
  FLAG_LABELS,
  FLAG_NOTES,
  isHeatFlag,
  unknownFlags,
  personHasRisk,
  flagLabels,
  flagNotes,
} from '../src/flags.js';

test('HEAT_FLAGS holds the eight documented flags', () => {
  assert.equal(HEAT_FLAGS.length, 8);
  assert.deepEqual([...HEAT_FLAGS], [
    'elderly',
    'infant',
    'pregnant',
    'chronic',
    'medication',
    'mobility',
    'outdoor-work',
    'lives-alone',
  ]);
});

test('every flag has a label and a note', () => {
  for (const f of HEAT_FLAGS) {
    assert.equal(typeof FLAG_LABELS[f], 'string');
    assert.ok(FLAG_LABELS[f].length > 0);
    assert.equal(typeof FLAG_NOTES[f], 'string');
    assert.ok(FLAG_NOTES[f].length > 0);
  }
});

test('isHeatFlag accepts known flags only', () => {
  assert.equal(isHeatFlag('elderly'), true);
  assert.equal(isHeatFlag('lives-alone'), true);
  assert.equal(isHeatFlag('astronaut'), false);
  assert.equal(isHeatFlag(''), false);
});

test('unknownFlags lists the bad values', () => {
  assert.deepEqual(unknownFlags(['elderly', 'pilot']), ['pilot']);
  assert.deepEqual(unknownFlags(['elderly']), []);
  assert.deepEqual(unknownFlags('elderly'), []);
  assert.deepEqual(unknownFlags([1, 'x', null]), ['x']);
});

test('personHasRisk is true with at least one known flag', () => {
  assert.equal(personHasRisk({ flags: ['elderly'] }), true);
  assert.equal(personHasRisk({ flags: [] }), false);
  assert.equal(personHasRisk({}), false);
});

test('flagLabels returns labels in vocabulary order', () => {
  assert.deepEqual(flagLabels(['lives-alone', 'elderly']), ['older adult', 'lives alone']);
  assert.deepEqual(flagLabels(undefined), []);
});

test('flagNotes returns notes in vocabulary order', () => {
  const notes = flagNotes(['infant', 'elderly']);
  assert.equal(notes.length, 2);
  assert.match(notes[0], /confusion and dizziness/);
  assert.match(notes[1], /Breastfeed/);
});

test('flagNotes keeps one note per flag', () => {
  const notes = flagNotes(['elderly', 'elderly']);
  assert.equal(notes.length, 1);
});