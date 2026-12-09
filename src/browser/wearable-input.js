/**
 * Browser compatibility shell for pages that still call the generic
 * ring/cane classifier. Instrument profiles (aim-draw, steer, relay) are
 * device maps: use createWearableSession() with protocol/air-*.json.
 * This module touches DOM and window. The package root export does not.
 */
import { WEARABLE_DEFAULTS } from '../defaults.js';

export { WEARABLE_DEFAULTS };

/**
 * @param {{
 *   onRingShake?: () => void,
 *   onRingTiltUp?: () => void,
 *   onRingTiltDown?: () => void,
 *   onRingTiltLeft?: () => void,
 *   onRingTiltRight?: () => void,
 *   onCaneTap?: () => void,
 *   onCaneSwingLeft?: () => void,
 *   onCaneSwingRight?: () => void,
 *   onCaneSwing?: (dir: string) => void,
 *   throttleMs?: number,
 * }} [handlers]
 */
export function createWearableInput(handlers = {}) {
  const { RING_TILT, RING_SHAKE, CANE_TAP, CANE_SWING, RING_THROTTLE, CANE_THROTTLE } = WEARABLE_DEFAULTS;
  const throttleMs = handlers.throttleMs ?? 600;

  let ringFrames = 0;
  let caneFrames = 0;
  let lastBeta = 0;
  let lastGamma = 0;
  let listening = false;
  /** @type {((event: Event) => void) | null} */
  let orientationHandler = null;
  /** @type {((event: Event) => void) | null} */
  let motionHandler = null;
  let lastAction = 0;

  /**
   * @param {(() => void) | undefined} fn
   * @param {number} [ms]
   */
  function throttleAction(fn, ms = throttleMs) {
    const now = Date.now();
    if (now - lastAction < ms) return;
    lastAction = now;
    fn?.();
  }

  /** @param {Event} event */
  function onRing(event) {
    const e = /** @type {Event & { beta?: number, gamma?: number }} */ (event);
    ringFrames++;
    if (ringFrames % RING_THROTTLE !== 0) return;
    const beta = e.beta ?? 0;
    const gamma = e.gamma ?? 0;
    const dBeta = Math.abs(beta - lastBeta);
    const dGamma = Math.abs(gamma - lastGamma);
    lastBeta = beta;
    lastGamma = gamma;

    if (dBeta > RING_SHAKE || dGamma > RING_SHAKE) {
      throttleAction(() => handlers.onRingShake?.());
      return;
    }
    // Historical factory mapping: positive beta is tilt-down, negative beta is tilt-up.
    if (beta > RING_TILT) handlers.onRingTiltDown?.();
    else if (beta < -RING_TILT) handlers.onRingTiltUp?.();
    if (gamma > RING_TILT) handlers.onRingTiltRight?.();
    else if (gamma < -RING_TILT) handlers.onRingTiltLeft?.();
  }

  /** @param {Event} event */
  function onCane(event) {
    const e = /** @type {Event & { accelerationIncludingGravity?: { x?: number, y?: number, z?: number }, acceleration?: { x?: number, y?: number, z?: number } }} */ (
      event
    );
    caneFrames++;
    if (caneFrames % CANE_THROTTLE !== 0) return;
    const a = e.accelerationIncludingGravity || e.acceleration;
    if (!a) return;
    const mag = Math.sqrt((a.x || 0) ** 2 + (a.y || 0) ** 2 + (a.z || 0) ** 2);
    const spike = Math.abs(mag - 9.8);
    if (spike > CANE_TAP) {
      throttleAction(() => handlers.onCaneTap?.());
      return;
    }
    if (Math.abs(a.x || 0) > CANE_SWING) {
      const dir = (a.x || 0) > 0 ? 'right' : 'left';
      throttleAction(() => {
        handlers.onCaneSwing?.(dir);
        if (dir === 'right') handlers.onCaneSwingRight?.();
        else handlers.onCaneSwingLeft?.();
      }, 800);
    }
  }

  async function requestPermission() {
    const orientation = /** @type {{ requestPermission?: () => Promise<string> } | undefined} */ (
      /** @type {any} */ (globalThis).DeviceOrientationEvent
    );
    const motion = /** @type {{ requestPermission?: () => Promise<string> } | undefined} */ (
      /** @type {any} */ (globalThis).DeviceMotionEvent
    );
    let ok = true;
    if (typeof orientation?.requestPermission === 'function') {
      try {
        ok = (await orientation.requestPermission()) === 'granted';
      } catch {
        ok = false;
      }
    }
    if (typeof motion?.requestPermission === 'function') {
      try {
        ok = ok && (await motion.requestPermission()) === 'granted';
      } catch {
        ok = false;
      }
    }
    return ok;
  }

  function start() {
    const host = /** @type {any} */ (globalThis);
    if (listening || typeof host.window === 'undefined') return;
    listening = true;
    orientationHandler = onRing;
    motionHandler = onCane;
    host.window.addEventListener('deviceorientation', orientationHandler);
    host.window.addEventListener('devicemotion', motionHandler);
  }

  function stop() {
    if (!listening) return;
    listening = false;
    const host = /** @type {any} */ (globalThis);
    if (typeof host.window !== 'undefined') {
      if (orientationHandler) host.window.removeEventListener('deviceorientation', orientationHandler);
      if (motionHandler) host.window.removeEventListener('devicemotion', motionHandler);
    }
    orientationHandler = null;
    motionHandler = null;
  }

  return {
    start,
    stop,
    requestPermission,
    isListening: () => listening,
    get listening() {
      return listening;
    },
  };
}

const REMOVED_PROFILES = new Set(['aim-draw', 'steer', 'relay']);

/**
 * Generic ring/cane classifier retained for pages that listen for
 * tilt, shake, tap, and swing. Profile-specific branches were temporary
 * instrument shims; load the matching protocol/air-*.json instead.
 */
export class WearableInput {
  /**
   * @param {{
   *   onGesture?: (gesture: string, detail?: object) => void,
   *   onAction?: (action: string) => void,
   *   onBadge?: (kind: string, text: string, active: boolean) => void,
   *   profile?: string,
   *   ringBadgeId?: string,
   *   caneBadgeId?: string,
   * }} [opts]
   */
  constructor(opts = {}) {
    if (opts.profile && REMOVED_PROFILES.has(opts.profile)) {
      throw new Error(
        `WearableInput profile "${opts.profile}" was removed. Load protocol/air-*.json and createWearableSession() from @brynn/wearable-protocol.`,
      );
    }
    if (opts.profile && opts.profile !== 'generic') {
      throw new Error(`Unknown WearableInput profile "${opts.profile}". Use "generic" or a device map.`);
    }
    this.onGesture = opts.onGesture ?? (() => {});
    this.onAction = opts.onAction;
    this.onBadge = opts.onBadge ?? (() => {});
    this.profile = 'generic';
    this.ringBadgeId = opts.ringBadgeId || 'ring-badge';
    this.caneBadgeId = opts.caneBadgeId || 'cane-badge';
    this.ringActive = false;
    this.caneActive = false;
    this.ringFrame = 0;
    this.caneFrame = 0;
    this.ringPrevBeta = /** @type {number | null} */ (null);
    this.ringPrevGamma = /** @type {number | null} */ (null);
    this.caneLastAccel = { x: 0, y: 0, z: 0 };
    /** @type {number | null} */
    this.canePrevGamma = null;
    this.lastHitAt = 0;
    this.neutralBeta = /** @type {number | null} */ (null);
  }

  setupRing() {
    const HostOrientation = /** @type {any} */ (globalThis).DeviceOrientationEvent;
    if (typeof HostOrientation === 'undefined') return;
    this.onBadge('ring', '戒指 · 点击启用', false);
    const enable = async () => {
      try {
        if (typeof HostOrientation.requestPermission === 'function') {
          const perm = await HostOrientation.requestPermission();
          if (perm !== 'granted') return;
        }
        this.ringActive = true;
        this.neutralBeta = null;
        this.onBadge('ring', '戒指 · 已连接', true);
        /** @type {any} */ (globalThis).window.addEventListener('deviceorientation', (/** @type {any} */ event) =>
          this.handleRing(event),
        );
      } catch {
        this.onBadge('ring', '戒指 · 不支持', false);
      }
    };
    const badge = /** @type {any} */ (globalThis).document?.getElementById(this.ringBadgeId);
    badge?.addEventListener('click', enable, { once: true });
    if (typeof HostOrientation.requestPermission !== 'function') enable();
  }

  setupCane() {
    const HostMotion = /** @type {any} */ (globalThis).DeviceMotionEvent;
    if (typeof HostMotion === 'undefined') return;
    this.onBadge('cane', '手杖 · 点击启用', false);
    const enable = async () => {
      try {
        if (typeof HostMotion.requestPermission === 'function') {
          const perm = await HostMotion.requestPermission();
          if (perm !== 'granted') return;
        }
        this.caneActive = true;
        this.onBadge('cane', '手杖 · 已连接', true);
        /** @type {any} */ (globalThis).window.addEventListener('devicemotion', (/** @type {any} */ event) =>
          this.handleCane(event),
        );
      } catch {
        this.onBadge('cane', '手杖 · 不支持', false);
      }
    };
    const badge = /** @type {any} */ (globalThis).document?.getElementById(this.caneBadgeId);
    badge?.addEventListener('click', enable, { once: true });
    if (typeof HostMotion.requestPermission !== 'function') enable();
  }

  /** @param {{ beta?: number, gamma?: number }} e */
  handleRing(e) {
    if (!this.ringActive) return;
    this.ringFrame++;
    const beta = e.beta || 0;
    const gamma = e.gamma || 0;
    const { RING_TILT, RING_SHAKE, RING_THROTTLE } = WEARABLE_DEFAULTS;

    if (this.ringFrame % RING_THROTTLE !== 0) return;
    if (this.ringPrevBeta === null || this.ringPrevGamma === null) {
      this.ringPrevBeta = beta;
      this.ringPrevGamma = gamma;
      return;
    }
    const dBeta = Math.abs(beta - this.ringPrevBeta);
    const dGamma = Math.abs(gamma - this.ringPrevGamma);
    this.ringPrevBeta = beta;
    this.ringPrevGamma = gamma;
    if (dBeta > RING_SHAKE || dGamma > RING_SHAKE) {
      this.onGesture('shake', { dBeta, dGamma });
      return;
    }
    if (gamma > RING_TILT) this.onGesture('tilt', { dir: 'right', gamma });
    else if (gamma < -RING_TILT) this.onGesture('tilt', { dir: 'left', gamma });
    else if (beta > RING_TILT) this.onGesture('tilt', { dir: 'up', beta });
    else if (beta < -RING_TILT) this.onGesture('tilt', { dir: 'down', beta });
  }

  /**
   * @param {{
   *   accelerationIncludingGravity?: { x?: number, y?: number, z?: number },
   *   acceleration?: { x?: number, y?: number, z?: number },
   * }} e
   */
  handleCane(e) {
    if (!this.caneActive) return;
    this.caneFrame++;
    const { CANE_TAP, CANE_SWING, CANE_THROTTLE } = WEARABLE_DEFAULTS;
    if (this.caneFrame % CANE_THROTTLE !== 0) return;

    const a = e.accelerationIncludingGravity || e.acceleration || { x: 0, y: 0, z: 0 };
    const dax = Math.abs((a.x || 0) - this.caneLastAccel.x);
    const day = Math.abs((a.y || 0) - this.caneLastAccel.y);
    const daz = Math.abs((a.z || 0) - this.caneLastAccel.z);
    this.caneLastAccel = { x: a.x || 0, y: a.y || 0, z: a.z || 0 };

    if (dax > CANE_TAP || day > CANE_TAP || daz > CANE_TAP) {
      const mag = Math.sqrt((a.x || 0) ** 2 + (a.y || 0) ** 2 + (a.z || 0) ** 2);
      this.onGesture('tap', { spike: Math.max(dax, day, daz), mag });
      return;
    }
    if (Math.abs(a.x || 0) > CANE_SWING) {
      const dir = (a.x || 0) > 0 ? 'right' : 'left';
      this.onGesture('swing', { dir });
    }
  }
}

/** @param {string} [buttonId] */
export function attachWearableEnableButton(buttonId = 'wearable-enable') {
  const host = /** @type {any} */ (globalThis);
  if (typeof host.document === 'undefined') return;
  const btn = host.document.getElementById(buttonId);
  if (!btn) return;
  const input = createWearableInput({
    onRingShake: () => host.window.onWearableGesture?.('shake', {}),
    onRingTiltUp: () => host.window.onWearableGesture?.('tilt', { dir: 'up' }),
    onRingTiltDown: () => host.window.onWearableGesture?.('tilt', { dir: 'down' }),
    onRingTiltLeft: () => host.window.onWearableGesture?.('tilt', { dir: 'left' }),
    onRingTiltRight: () => host.window.onWearableGesture?.('tilt', { dir: 'right' }),
    onCaneTap: () => host.window.onWearableGesture?.('tap', {}),
    onCaneSwing: (dir) => host.window.onWearableGesture?.('swing', { dir }),
  });
  btn.addEventListener('click', async () => {
    const ok = await input.requestPermission().catch(() => false);
    if (!ok) return;
    input.start();
    btn.textContent = '戒指/手杖已启用';
  });
}
