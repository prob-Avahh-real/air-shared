import test from 'node:test';
import assert from 'node:assert/strict';
import { createGestureMachine, loadDeviceMaps } from '../src/index.js';

const maps = Object.fromEntries(loadDeviceMaps().map((entry) => [entry.map.name, entry.map]));

/**
 * @param {ReturnType<typeof createGestureMachine>} machine
 * @param {import('../src/codec.js').SensorSample} sample
 * @param {number} count
 */
function pushTimes(machine, sample, count) {
  /** @type {import('../src/gesture-machine.js').GestureEvent[]} */
  const events = [];
  for (let i = 0; i < count; i += 1) events.push(...machine.push(sample));
  return events;
}

test('drums tilt right maps to next_pad after the shake baseline', () => {
  const machine = createGestureMachine(maps['air-drums']);
  const sample = { source: /** @type {const} */ ('ring'), orientation: { beta: 0, gamma: 12 } };
  assert.deepEqual(pushTimes(machine, sample, 8).map((event) => event.action), []);
  assert.equal(machine.phase('ring'), 'calibrating');
  const events = pushTimes(machine, sample, 8);
  assert.deepEqual(events.map((event) => event.action), ['next_pad']);
  assert.equal(events[0].detail.dir, 'right');
  assert.equal(machine.phase('ring'), 'tilting');
});

test('positive beta is tilt_up and reads the map action', () => {
  const machine = createGestureMachine(maps['air-electone']);
  const flat = { source: /** @type {const} */ ('ring'), orientation: { beta: 0, gamma: 0 } };
  const up = { source: /** @type {const} */ ('ring'), orientation: { beta: 12, gamma: 0 } };
  pushTimes(machine, flat, 8);
  const events = pushTimes(machine, up, 8);
  assert.deepEqual(events.map((event) => event.action), ['octave_up']);
});

test('shake threshold comes from the device map', () => {
  const drums = createGestureMachine(maps['air-drums']);
  pushTimes(drums, { source: 'ring', orientation: { beta: 0, gamma: 0 } }, 8);
  const drumEvents = pushTimes(drums, { source: 'ring', orientation: { beta: 0, gamma: 21 } }, 8);
  assert.equal(drumEvents[0].action, 'toggle_mute');
  assert.equal(drums.phase('ring'), 'shaking');

  const keyboard = createGestureMachine(maps['air-keyboard']);
  pushTimes(keyboard, { source: 'ring', orientation: { beta: 0, gamma: 0 } }, 8);
  const keyEvents = pushTimes(keyboard, { source: 'ring', orientation: { beta: 0, gamma: 21 } }, 8);
  assert.equal(keyEvents[0].action, 'play_note');

  const harmonica = createGestureMachine(maps['air-harmonica']);
  pushTimes(harmonica, { source: 'ring', orientation: { beta: 0, gamma: 0 } }, 2);
  const quiet = pushTimes(harmonica, { source: 'ring', orientation: { beta: 0, gamma: 21 } }, 2);
  assert.equal(quiet.some((event) => event.action === 'toggle_mute'), false);
  const shaken = pushTimes(harmonica, { source: 'ring', orientation: { beta: 0, gamma: 44 } }, 2);
  assert.equal(shaken.some((event) => event.action === 'toggle_mute'), true);
});

test('harmonica breath uses the mapped deadzone and releases inside it', () => {
  const machine = createGestureMachine(maps['air-harmonica']);
  pushTimes(machine, { source: 'phone', orientation: { beta: 10, gamma: 0 } }, 2);
  assert.equal(machine.phase('phone'), 'calibrating');
  const blowing = pushTimes(machine, { source: 'phone', orientation: { beta: 0, gamma: 0 } }, 2);
  assert.ok(blowing.some((event) => event.action === 'blow'));
  const center = blowing.find((event) => event.action === 'mouth_position');
  assert.ok(center);
  assert.equal(center.detail.hole, 5.5);
  assert.equal(machine.phase('phone'), 'breathing');

  // A single jump across the 22° shake threshold mutes without dropping the breath event.
  const shaken = pushTimes(machine, { source: 'phone', orientation: { beta: 0, gamma: 45 } }, 2);
  assert.ok(shaken.some((event) => event.action === 'blow'));
  assert.ok(shaken.some((event) => event.action === 'toggle_mute'));
  assert.equal(shaken.find((event) => event.action === 'mouth_position')?.detail.hole, 10);
  assert.equal(machine.phase('phone'), 'shaking');

  const released = pushTimes(machine, { source: 'phone', orientation: { beta: 10, gamma: 45 } }, 2);
  assert.ok(released.some((event) => event.type === 'release' && event.previousAction === 'blow'));
});

test('archery aim is normalized from the map range and shake cancels the draw', () => {
  const machine = createGestureMachine(maps['air-archery']);
  const aimed = pushTimes(
    machine,
    { source: 'ring', orientation: { beta: -22.5, gamma: 22.5 } },
    2,
  );
  assert.equal(aimed.length, 1);
  assert.equal(aimed[0].action, 'aim');
  assert.equal(aimed[0].detail.x, 0.5);
  assert.equal(aimed[0].detail.y, -0.5);
  assert.equal(machine.phase('ring'), 'aiming');

  const frisbee = createGestureMachine(maps['air-frisbee']);
  const thrown = pushTimes(frisbee, { source: 'ring', orientation: { beta: 20, gamma: 45 } }, 2);
  assert.equal(thrown[0].detail.x, 1);
  assert.equal(thrown[0].detail.y, 0.5);
});

test('cane tap wins over swing and uses the map action', () => {
  const machine = createGestureMachine(maps['air-drums']);
  const rest = { source: /** @type {const} */ ('cane'), acceleration: { x: 0, y: 0, z: 9.8 } };
  assert.deepEqual(pushTimes(machine, rest, 6), []);
  assert.equal(machine.phase('cane'), 'idle');
  const swing = pushTimes(machine, { source: 'cane', acceleration: { x: 4, y: 0, z: 9.8 } }, 6);
  assert.deepEqual(swing.map((event) => event.action), ['hit']);
  assert.equal(swing[0].detail.dir, 'right');
  assert.equal(machine.phase('cane'), 'swinging');

  const taps = createGestureMachine(maps['air-drums']);
  pushTimes(taps, rest, 6);
  const kick = pushTimes(taps, { source: 'cane', acceleration: { x: 10, y: 0, z: 9.8 } }, 6);
  assert.deepEqual(kick.map((event) => event.action), ['hit_kick']);
  assert.equal(taps.phase('cane'), 'idle');
  assert.ok(taps.transitions('cane').some((step) => step.to === 'tapping'));
});

test('harmonica wah follows cane rotation when linear motion is quiet', () => {
  const machine = createGestureMachine(maps['air-harmonica']);
  pushTimes(
    machine,
    { source: 'cane', acceleration: { x: 0, y: 0, z: 9.8 }, rotationRate: { gamma: 0 } },
    6,
  );
  const wah = pushTimes(
    machine,
    { source: 'cane', acceleration: { x: 0, y: 0, z: 9.8 }, rotationRate: { gamma: 3 } },
    6,
  );
  assert.deepEqual(wah.map((event) => event.action), ['hand_wah']);
});

test('declarative touch gestures fire only when named, and watch is ignored', () => {
  const guzheng = createGestureMachine(maps['air-guzheng']);
  assert.deepEqual(guzheng.push({ source: 'touch', orientation: { beta: 0, gamma: 0 } }), []);
  const pluck = guzheng.push({ source: 'touch', gesture: 'tap_or_glide' });
  assert.equal(pluck[0].action, 'pluck');
  assert.throws(() => guzheng.push({ source: 'touch', gesture: 'missing' }), /no touch.missing/);

  const select = pushTimes(guzheng, { source: 'ring', orientation: { beta: 0, gamma: -10 } }, 8);
  assert.equal(select[0].action, 'select_string');
  assert.equal(select[0].detail.dir, 'left');

  const drums = createGestureMachine(maps['air-drums']);
  assert.deepEqual(drums.push({ source: 'watch', orientation: { beta: 0, gamma: 40 } }), []);
});

test('violin phone tilt does not invent fingerboard taps', () => {
  const machine = createGestureMachine(maps['air-violin']);
  const events = machine.push({ source: 'phone', orientation: { beta: 0, gamma: 10 } });
  assert.deepEqual(events.map((event) => event.action), ['bow_velocity']);
  assert.equal(events[0].detail.gamma, 10);
});

test('a missing orientation is an error', () => {
  const machine = createGestureMachine(maps['air-drums']);
  assert.throws(() => machine.push({ source: 'ring' }), /orientation/);
});
