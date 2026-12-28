// Keeps the screen on while a long analysis runs, so it does not stop when the phone would go to sleep.
// Android app: the keep-awake plugin (Android's "keep screen on" flag, no permission).
// Browser: the Screen Wake Lock API where it exists. Failures are ignored: the analysis still runs.
import { KeepAwake } from '@capacitor-community/keep-awake';
import { isNative } from './native';

let lock: { release(): Promise<void> } | null = null;
let holders = 0;
const wanted = () => holders > 0;

async function webLock() {
  const wl = (navigator as unknown as { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock;
  if (!wl || document.visibilityState !== 'visible') return;
  try { lock = await wl.request('screen'); } catch { lock = null; }
}

// the browser drops the lock when the page is hidden: take it again when the page comes back
document.addEventListener('visibilitychange', () => { if (wanted() && !isNative() && document.visibilityState === 'visible') void webLock(); });

/** Every keepAwake(true) needs its keepAwake(false); the screen may sleep again when none is left. */
export async function keepAwake(on: boolean): Promise<void> {
  const was = wanted();
  holders = Math.max(0, holders + (on ? 1 : -1));
  if (wanted() === was) return;
  if (isNative()) {
    try { await (wanted() ? KeepAwake.keepAwake() : KeepAwake.allowSleep()); } catch { /* ignore */ }
    return;
  }
  if (wanted()) await webLock();
  else { try { await lock?.release(); } catch { /* ignore */ } lock = null; }
}
