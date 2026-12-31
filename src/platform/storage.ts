// Saved data (profile, last report, drill queue, settings). Android: Capacitor Preferences (survives WebView cache
// clears and is covered by Auto Backup). Web: localStorage.
import { Preferences } from '@capacitor/preferences';
import { isNative } from './native';

export async function load<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = isNative() ? (await Preferences.get({ key })).value : localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch { return fallback; }
}

export async function save(key: string, value: unknown): Promise<void> {
  const raw = JSON.stringify(value);
  if (isNative()) await Preferences.set({ key, value: raw }); else localStorage.setItem(key, raw);
}

export async function remove(key: string): Promise<void> {
  if (isNative()) await Preferences.remove({ key }); else localStorage.removeItem(key);
}

export const KEYS = {
  profile: 'ca.profile', report: 'ca.report', prevBlunder: 'ca.prevBlunder', queue: 'ca.queue',
  games: 'ca.games', reviews: 'ca.reviews', lines: 'ca.lines', tabGames: 'ca.tabGames', nodes: 'ca.nodes', pendingReviews: 'ca.pendingReviews',
  settings: 'ca.settings', running: 'ca.running', lichessToken: 'ca.lichessToken', pkce: 'ca.pkce', ads: 'ca.ads', runCredit: 'ca.runCredit',
} as const;

/** Removes every saved key that starts with `prefix` (the per-account drill queues). */
export async function removePrefix(prefix: string): Promise<void> {
  if (isNative()) {
    const { keys } = await Preferences.keys();
    for (const k of keys) if (k.startsWith(prefix)) await Preferences.remove({ key: k });
  } else {
    for (const k of Object.keys(localStorage)) if (k.startsWith(prefix)) localStorage.removeItem(k);
  }
}
