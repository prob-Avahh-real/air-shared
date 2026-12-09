import { ProtocolError } from './errors.js';
import { createGestureMachine } from './gesture-machine.js';

/**
 * One input interface over a BLE adapter or a simulator adapter.
 * Samples go through the gesture state machine for the given device map.
 * @param {{
 *   adapter: import('./ble-adapter.js').InputAdapter,
 *   deviceMap: import('./validate.js').DeviceMap,
 *   onGesture?: (event: import('./gesture-machine.js').GestureEvent) => void,
 * }} options
 */
export function createWearableSession(options) {
  const adapter = options?.adapter;
  if (!adapter || (adapter.kind !== 'ble' && adapter.kind !== 'simulator')) {
    throw new ProtocolError('session adapter must be a ble or simulator input adapter');
  }
  if (typeof adapter.start !== 'function' || typeof adapter.stop !== 'function') {
    throw new ProtocolError('session adapter must implement start(onSample) and stop()');
  }
  const machine = createGestureMachine(options.deviceMap);
  let started = false;

  return {
    adapter,
    machine,
    /**
     * @param {string} source
     */
    phase(source) {
      return machine.phase(source);
    },
    async start() {
      if (started) return;
      await adapter.start((sample) => {
        const events = machine.push(sample);
        for (const gestureEvent of events) options.onGesture?.(gestureEvent);
      });
      started = true;
    },
    stop() {
      adapter.stop();
      started = false;
    },
  };
}
