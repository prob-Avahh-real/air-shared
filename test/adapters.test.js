import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BLE_LAYOUT,
  PACKAGE_NAME,
  PACKAGE_VERSION,
  ProtocolError,
  createBleAdapter,
  createSimulatorAdapter,
  createWearableSession,
  createWebBluetoothTransport,
  decodeSensorFrame,
  encodeSensorFrame,
  loadDeviceMaps,
} from '../src/index.js';

const drums = loadDeviceMaps().find((entry) => entry.map.name === 'air-drums')?.map;
if (!drums) throw new Error('air-drums map missing');

test('package identity is the versioned wearable protocol', () => {
  assert.equal(PACKAGE_NAME, '@brynn/wearable-protocol');
  assert.equal(PACKAGE_VERSION, '1.0.0');
  assert.equal(BLE_LAYOUT.version, 1);
  assert.equal(BLE_LAYOUT.frameBytes, 16);
});

test('sensor frames round-trip and reject unknown versions', () => {
  const encoded = encodeSensorFrame({
    source: 'ring',
    orientation: { beta: -2.5, gamma: 12.25 },
    acceleration: { x: 1.5, y: 0, z: 9.8 },
    rotationRate: { gamma: -4 },
  });
  assert.equal(encoded.byteLength, 16);
  const decoded = decodeSensorFrame(encoded);
  assert.equal(decoded.source, 'ring');
  assert.equal(decoded.orientation?.gamma, 12.25);
  assert.equal(decoded.orientation?.beta, -2.5);
  assert.equal(decoded.acceleration?.z, 9.8);
  assert.equal(decoded.rotationRate?.gamma, -4);

  const broken = new Uint8Array(encoded);
  broken[0] = 9;
  assert.throws(() => decodeSensorFrame(broken), /version 9/);
  assert.throws(() => decodeSensorFrame(encoded.slice(0, 4)), /16/);
});

test('BLE and simulator adapters emit the same device-map gestures', async () => {
  /** @type {Uint8Array[]} */
  const frames = [];
  for (let i = 0; i < 16; i += 1) {
    frames.push(
      encodeSensorFrame({
        source: 'ring',
        orientation: { beta: 0, gamma: 12 },
        acceleration: { x: 0, y: 0, z: 0 },
      }),
    );
  }

  const simulator = createSimulatorAdapter();
  /** @type {string[]} */
  const fromSimulator = [];
  const simSession = createWearableSession({
    adapter: simulator,
    deviceMap: drums,
    onGesture(event) {
      fromSimulator.push(event.action ?? '');
    },
  });
  await simSession.start();
  for (const frame of frames) simulator.pushFrame(frame);
  simSession.stop();

  /** @type {string[]} */
  const fromBle = [];
  const ble = createBleAdapter({
    transport: {
      subscribeSensor(onFrame) {
        for (const frame of frames) onFrame(frame);
        return () => {};
      },
    },
  });
  const bleSession = createWearableSession({
    adapter: ble,
    deviceMap: drums,
    onGesture(event) {
      fromBle.push(event.action ?? '');
    },
  });
  await bleSession.start();
  assert.equal(ble.listening, true);
  bleSession.stop();
  assert.equal(ble.listening, false);

  assert.deepEqual(fromSimulator, ['next_pad']);
  assert.deepEqual(fromBle, fromSimulator);
  assert.equal(simSession.phase('ring'), 'tilting');
});

test('BLE without a transport fails explicitly and the simulator refuses early pushes', async () => {
  assert.equal(createWebBluetoothTransport(undefined), null);
  const ble = createBleAdapter({ transport: null });
  await assert.rejects(() => ble.start(() => {}), ProtocolError);

  const simulator = createSimulatorAdapter();
  assert.throws(
    () => simulator.push({ source: 'ring', orientation: { beta: 0, gamma: 0 } }),
    /not started/,
  );
  assert.throws(() => createWearableSession({ adapter: /** @type {any} */ ({}), deviceMap: drums }), ProtocolError);
});

test('the root export is headless', async () => {
  const protocol = await import('../src/index.js');
  assert.equal('WearableInput' in protocol, false);
  assert.equal('BreathInput' in protocol, false);
  assert.equal(typeof protocol.createGestureMachine, 'function');
  assert.equal(typeof protocol.createWearableSession, 'function');
});
