import test from 'node:test';
import assert from 'node:assert/strict';
import { createWearableInput, WearableInput, WEARABLE_DEFAULTS } from '../wearable-input.js';

test('WEARABLE_DEFAULTS match the air protocol thresholds', () => {
  assert.equal(WEARABLE_DEFAULTS.RING_TILT, 5);
  assert.equal(WEARABLE_DEFAULTS.RING_SHAKE, 20);
  assert.equal(WEARABLE_DEFAULTS.CANE_TAP, 8);
  assert.equal(WEARABLE_DEFAULTS.CANE_SWING, 3);
  assert.equal(WEARABLE_DEFAULTS.RING_THROTTLE, 8);
  assert.equal(WEARABLE_DEFAULTS.CANE_THROTTLE, 6);
});

test('createWearableInput returns start/stop/permission API', () => {
  const w = createWearableInput({});
  assert.equal(typeof w.start, 'function');
  assert.equal(typeof w.stop, 'function');
  assert.equal(typeof w.requestPermission, 'function');
  assert.equal(w.isListening(), false);
  w.start();
  w.stop();
});

test('WearableInput defaults to the generic profile', () => {
  const w = new WearableInput({ onGesture() {} });
  assert.equal(w.profile, 'generic');
});

test('removed instrument profiles throw instead of silently changing gestures', () => {
  for (const profile of ['aim-draw', 'steer', 'relay']) {
    assert.throws(() => new WearableInput({ profile, onGesture() {} }), /removed/);
  }
});

test('generic ring tilt still emits after the baseline frame', () => {
  /** @type {[string, { dir?: string } | undefined][]} */
  const gestures = [];
  const wearable = new WearableInput({
    onGesture(gesture, detail) {
      gestures.push([gesture, detail]);
    },
  });
  wearable.ringActive = true;
  for (let i = 0; i < 8; i += 1) wearable.handleRing({ beta: 0, gamma: 30 });
  assert.equal(gestures.length, 0);
  for (let i = 0; i < 8; i += 1) wearable.handleRing({ beta: 0, gamma: 30 });
  assert.equal(gestures[0][0], 'tilt');
  assert.equal(gestures[0][1]?.dir, 'right');
});

test('factory positive beta still calls tilt-down', () => {
  /** @type {Record<string, (event: { beta?: number, gamma?: number }) => void>} */
  const listeners = {};
  const previous = /** @type {any} */ (globalThis).window;
  /** @type {any} */ (globalThis).window = {
    /**
     * @param {string} type
     * @param {(event: { beta?: number, gamma?: number }) => void} fn
     */
    addEventListener(type, fn) {
      listeners[type] = fn;
    },
    removeEventListener() {},
  };
  try {
    let down = 0;
    let up = 0;
    const input = createWearableInput({
      onRingTiltDown() {
        down += 1;
      },
      onRingTiltUp() {
        up += 1;
      },
    });
    input.start();
    const onRing = listeners.deviceorientation;
    assert.equal(typeof onRing, 'function');
    for (let i = 0; i < 8; i += 1) onRing({ beta: 12, gamma: 0 });
    assert.equal(down, 1);
    assert.equal(up, 0);
    input.stop();
  } finally {
    if (previous === undefined) delete /** @type {any} */ (globalThis).window;
    else /** @type {any} */ (globalThis).window = previous;
  }
});
