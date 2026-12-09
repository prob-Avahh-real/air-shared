/**
 * Compatibility entry for the old single-file import.
 * Prefer `import { createWearableSession } from '@brynn/wearable-protocol'`.
 */
export {
  WEARABLE_DEFAULTS,
  createWearableInput,
  WearableInput,
  attachWearableEnableButton,
} from './src/browser/wearable-input.js';
import { attachWearableEnableButton, WearableInput, createWearableInput, WEARABLE_DEFAULTS } from './src/browser/wearable-input.js';

const host = /** @type {any} */ (globalThis);
if (typeof host.window !== 'undefined' && typeof host.document !== 'undefined') {
  host.window.WearableInput = WearableInput;
  host.window.createWearableInput = createWearableInput;
  host.window.WEARABLE_DEFAULTS = WEARABLE_DEFAULTS;
  if (host.document.readyState === 'loading') {
    host.document.addEventListener('DOMContentLoaded', () => attachWearableEnableButton());
  } else {
    attachWearableEnableButton();
  }
}
