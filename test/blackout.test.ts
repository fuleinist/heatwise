import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  BLACKOUT_HOURS_DEFAULT,
  BLACKOUT_INDOOR_DEFAULT,
  VENTILATE_MARGIN_C,
  buildBlackoutPlan,
  haversineKm,
  loadCoolingCentres,
  nearestCentre,
  parseCoolingCentres,
} from '../src/blackout.js';
import type { CoolingCentre } from '../src/blackout.js';
import { heatForecast, mildForecast } from './fixtures.js';

const EXAMPLE_CENTRES = join(process.cwd(), 'examples', 'cooling-centres.example.json');

test('haversineKm returns sensible great-circle distances', () => {
  assert.equal(haversineKm(-33.8688, 151.2093, -33.8688, 151.2093), 0);
  // Sydney to Melbourne is roughly 713 km.
  const sydMel = haversineKm(-33.8688, 151.2093, -37.8136, 144.9631);
  assert.ok(sydMel > 700 && sydMel < 730, `expected ~713 km, got ${sydMel}`);
  // Blacktown to Parramatta is roughly 9 km.
  const blkPar = haversineKm(-33.771795, 150.9179302, -33.8159855, 151.0042487);
  assert.ok(blkPar > 8 && blkPar < 11, `expected ~9.4 km, got ${blkPar}`);
});

test('parseCoolingCentres accepts the example file', () => {
  const raw: unknown = JSON.parse(readFileSync(EXAMPLE_CENTRES, 'utf8'));
  const parsed = parseCoolingCentres(raw);
  assert.equal(parsed.version, 1);
  assert.equal(parsed.centres.length, 5);
  assert.equal(parsed.centres[0].id, 'blacktown-aquatic-centre');
  assert.equal(parsed.updated, '2025-10-21');
});

test('loadCoolingCentres reads the example file and throws when unreadable', () => {
  const loaded = loadCoolingCentres(EXAMPLE_CENTRES);
  assert.equal(loaded.centres.length, 5);
  assert.throws(
    () => loadCoolingCentres(join(process.cwd(), 'does-not-exist-centres.json')),
    /^Error: cannot read cooling centres file:/,
  );
});

test('parseCoolingCentres rejects bad input', () => {
  const validItem = { id: 'a', name: 'A', latitude: -33.8, longitude: 151.0 };
  const badCases: unknown[] = [
    null,
    'text',
    [],
    { version: 2, centres: [] },
    { version: 1, centres: 'nope' },
    { version: 1, source: 123, centres: [] },
    { version: 1, updated: false, centres: [] },
    { version: 1, centres: ['not-obj'] },
    { version: 1, centres: [{ ...validItem, id: '' }] },
    { version: 1, centres: [{ ...validItem, name: '   ' }] },
    { version: 1, centres: [{ ...validItem, latitude: 95 }] },
    { version: 1, centres: [{ ...validItem, latitude: Number.NaN }] },
    { version: 1, centres: [{ ...validItem, longitude: -181 }] },
    { version: 1, centres: [validItem, { ...validItem, name: 'Dup' }] },
    { version: 1, centres: [{ ...validItem, address: 42 }] },
    { version: 1, centres: [{ ...validItem, phone: 123 }] },
    { version: 1, centres: [{ ...validItem, hours: null }] },
    { version: 1, centres: [{ ...validItem, source: [] }] },
  ];
  for (const input of badCases) {
    assert.throws(() => parseCoolingCentres(input), /^Error: bad cooling centres file: /);
  }
});

test('nearestCentre picks the closest centre and rounds distanceKm to 1 decimal', () => {
  assert.equal(nearestCentre([], -33.8, 151.0), null);
  const centres: CoolingCentre[] = [
    { id: 'far', name: 'Far Hall', latitude: -33.8159855, longitude: 151.0042487 },
    { id: 'near', name: 'Near Library', address: '1 Main St', latitude: -33.771795, longitude: 150.9179302 },
  ];
  const hit = nearestCentre(centres, -33.77, 150.92);
  assert.ok(hit);
  assert.equal(hit.id, 'near');
  assert.equal(hit.name, 'Near Library');
  assert.equal(hit.address, '1 Main St');
  assert.equal(hit.distanceKm, Math.round(hit.distanceKm * 10) / 10);
  assert.ok(hit.distanceKm < 1);
});

test('buildBlackoutPlan splits shut and ventilate blocks at evening cooldown', () => {
  assert.equal(BLACKOUT_HOURS_DEFAULT, 6);
  assert.equal(BLACKOUT_INDOOR_DEFAULT, 28);
  assert.equal(VENTILATE_MARGIN_C, 2);

  const plan = buildBlackoutPlan(heatForecast(), {
    now: new Date('2026-01-12T18:00:00+11:00'),
    hours: 6,
    indoorC: 28,
    level: 'high',
  });

  assert.equal(plan.date, '2026-01-12');
  assert.equal(plan.now, '18:00');
  assert.equal(plan.end, '00:00');
  assert.equal(plan.hours, 6);
  assert.equal(plan.indoorC, 28);
  assert.equal(plan.level, 'high');
  assert.equal(plan.coolRoom, 'the coolest room');
  assert.equal(plan.headline, 'Keep the house shut until 22:00.');
  assert.equal(plan.blocks.length, 2);

  assert.equal(plan.blocks[0].action, 'shut');
  assert.equal(plan.blocks[0].from, '18:00');
  assert.equal(plan.blocks[0].to, '22:00');
  assert.equal(
    plan.blocks[0].text,
    'Close windows, blinds and curtains. Stay in the coolest room.',
  );

  assert.equal(plan.blocks[1].action, 'ventilate');
  assert.equal(plan.blocks[1].from, '22:00');
  assert.equal(plan.blocks[1].to, '00:00');
  assert.equal(plan.blocks[1].text, 'Open windows and doors. Pull cool air through.');

  assert.equal(plan.actions.length, 3);
  assert.ok(plan.actions[0].startsWith('18:00–22:00: '));
  assert.ok(plan.actions[1].startsWith('22:00–00:00: '));
  assert.ok(plan.actions[2].includes('32 °C'));
  assert.ok(plan.assumptions.includes('Indoor reading: 28 °C.'));
});

test('buildBlackoutPlan produces one shut block for an all-hot window and 2 actions', () => {
  const centres = loadCoolingCentres(EXAMPLE_CENTRES).centres;
  const plan = buildBlackoutPlan(heatForecast(), {
    now: new Date('2026-01-14T12:00:00+11:00'),
    hours: 6,
    coolRoom: 'back bedroom',
    centres,
  });

  assert.equal(plan.blocks.length, 1);
  assert.equal(plan.blocks[0].action, 'shut');
  assert.equal(plan.blocks[0].from, '12:00');
  assert.equal(plan.blocks[0].to, '18:00');
  assert.equal(plan.headline, 'Keep the house shut until 18:00.');
  assert.equal(plan.coolRoom, 'back bedroom');
  assert.equal(plan.actions.length, 2);
  assert.ok(plan.coolingCentre);
  assert.ok(plan.actions[1].includes(plan.coolingCentre.name));
  assert.ok(plan.assumptions.includes('No indoor reading given. The plan assumes 28 °C.'));
});

test('buildBlackoutPlan opens the house when outdoor air is cool', () => {
  const plan = buildBlackoutPlan(mildForecast(), {
    now: new Date('2026-01-12T18:00:00+11:00'),
    hours: 4,
    centres: null,
    centresPath: 'data/cooling-centres.json',
  });

  assert.equal(plan.blocks.length, 1);
  assert.equal(plan.blocks[0].action, 'ventilate');
  assert.equal(plan.headline, 'Open the house and let cool air in.');
  assert.equal(plan.actions.length, 2);
  assert.ok(plan.assumptions.includes('No cooling centre file at data/cooling-centres.json.'));
});

test('buildBlackoutPlan throws when no hourly entries cover the window', () => {
  assert.throws(
    () => buildBlackoutPlan(heatForecast(), { now: new Date('2026-02-01T12:00:00+11:00') }),
    /no hourly forecast covers this window/,
  );
});
