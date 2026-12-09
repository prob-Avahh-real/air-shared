# @brynn/wearable-protocol

Versioned ring, cane, watch, and BLE input protocol for the air-* instruments. This repository is the shared library. Instrument apps depend on the package. They do not copy `wearable-input.js` into `mobile/src/`.

```js
import {
  createBleAdapter,
  createSimulatorAdapter,
  createWearableSession,
  loadDeviceMaps,
} from '@brynn/wearable-protocol';

const { map } = loadDeviceMaps().find((entry) => entry.map.name === 'air-drums');
const session = createWearableSession({
  adapter: createSimulatorAdapter(),
  deviceMap: map,
  onGesture(event) {
    // event.action is the device-map verb: next_pad, hit, aim, blow, …
  },
});
await session.start();
```

Browser-only helpers stay off the main entry:

- `@brynn/wearable-protocol/browser` — generic tilt / shake / tap / swing classifier and the enable button
- `@brynn/wearable-protocol/breath` — microphone RMS breath detector

`aim-draw`, `steer`, and `relay` profiles are gone. Archery, frisbee, and shooting aim through `protocol/air-archery.json`, `protocol/air-frisbee.json`, and `protocol/air-shooting.json`.

## Device maps

`protocol/air-*.json` is the canonical copy of each instrument's device map. `schema/device-map.schema.json` validates every file. `loadDeviceMaps()` throws if a map drifts from its filename or the schema.

## Input

`createWearableSession()` accepts one adapter:

- `createBleAdapter({ transport })` decodes 16-byte little-endian notifications from the GATT layout in `BLE_LAYOUT`. Without a transport, and without `navigator.bluetooth`, `start()` throws.
- `createSimulatorAdapter()` accepts the same samples, or raw frames via `pushFrame()`.

Both feed `createGestureMachine()`. Phases are `idle`, `calibrating`, `tilting`, `shaking`, `aiming`, `breathing`, `swinging`, and `tapping`. Illegal edges throw.

## Verify

```bash
npm install
npm run verify
```

`verify` typechecks the headless package with `tsc` and runs `node --test`.
