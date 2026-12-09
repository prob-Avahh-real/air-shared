import test from 'node:test';
import assert from 'node:assert/strict';
import { loadDeviceMaps, validateDeviceMap, ProtocolError } from '../src/index.js';

const EXPECTED = [
  'air-accordion',
  'air-archery',
  'air-drums',
  'air-electone',
  'air-frisbee',
  'air-guzheng',
  'air-harmonica',
  'air-keyboard',
  'air-shooting',
  'air-suona',
  'air-top',
  'air-ukulele',
  'air-violin',
];

test('every protocol/air-*.json device map matches the schema and its filename', () => {
  const loaded = loadDeviceMaps();
  assert.deepEqual(
    loaded.map((entry) => entry.map.name),
    EXPECTED,
  );
  const drums = loaded.find((entry) => entry.filename === 'air-drums.json');
  const harmonica = loaded.find((entry) => entry.filename === 'air-harmonica.json');
  const violin = loaded.find((entry) => entry.filename === 'air-violin.json');
  assert.ok(drums);
  assert.equal(drums.map.gestures.ring.shake.threshold_deg, 20);
  assert.equal(drums.map.gestures.cane.tap.accel_spike, 8);
  assert.equal(/** @type {any} */ (drums.map).kits.length, 4);
  assert.ok(harmonica);
  assert.equal(/** @type {any} */ (harmonica.map).holes, 10);
  assert.equal(harmonica.map.gestures.ring_or_phone.shake.threshold_deg, 22);
  assert.deepEqual(/** @type {any} */ (harmonica.map).bend_max_semitones.draw, [2, 3, 3.5, 1, 1, 1, 0, 0, 0, 0]);
  assert.ok(violin);
  assert.equal(/** @type {any} */ (violin.map).tuning, 'GDAE');
});

test('schema rejects a gesture with no action', () => {
  assert.throws(
    () =>
      validateDeviceMap({
        name: 'air-broken',
        version: '1.0.0',
        description: 'missing action',
        gestures: { ring: { tilt_left: { threshold_deg: 5 } } },
      }),
    ProtocolError,
  );
});

test('filename must match the map name', () => {
  const { map } = loadDeviceMaps().find((entry) => entry.map.name === 'air-drums') ?? {};
  assert.ok(map);
  assert.throws(() => validateDeviceMap(map, { filename: 'air-other.json' }), /does not match/);
});
