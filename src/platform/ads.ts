// AdMob (Android only; the web build has no ads).
// One ad only (owner's decision, Dec 2026): a rewarded ad the player chooses to watch before analysing a new
// game (the first game is free). No banners, no interstitials, no app-open ads: many ads make a site feel
// untrustworthy. Consent first. Ad failures never block anything.
import { AdMob, AdmobConsentStatus, MaxAdContentRating, RewardAdPluginEvents } from '@capacitor-community/admob';
import { isNative } from './native';
import { KEYS, load, save } from './storage';

// Real units of the "Opening Doctor" app in AdMob. A build made with VITE_TEST_ADS=1 uses Google's
// official test units instead: use it for any APK installed on your own phone (never tap your own live ads).
const TEST_ADS = import.meta.env.VITE_TEST_ADS === '1';
export const AD_IDS = TEST_ADS
  ? {
      rewarded: 'ca-app-pub-3940256099942544/5224354917',
    }
  : {
      rewarded: 'ca-app-pub-9939843540754952/6871326687',
    };

interface AdState { analyses?: number; lastInterstitial?: number; freeReviewUsed?: boolean; blockPassDay?: string }
let ready = false;
let starting: Promise<void> | null = null;
/** The last ad error, shown in test builds only (so a missing test ad can be explained). */
export let lastAdError = '';
export const isTestAds = TEST_ADS;
const note = (where: string, e: unknown) => { lastAdError = `${where}: ${e instanceof Error ? e.message : typeof e === 'object' ? JSON.stringify(e) : String(e)}`; console.warn('[ads]', lastAdError); };

export function initAds(): Promise<void> {
  if (!isNative()) return Promise.resolve();
  return (starting ??= (async () => {
    try {
      await AdMob.initialize({ initializeForTesting: TEST_ADS, tagForChildDirectedTreatment: false, tagForUnderAgeOfConsent: false, maxAdContentRating: MaxAdContentRating.ParentalGuidance });
      ready = true;
    } catch (e) { note('initialize', e); ready = false; starting = null; return; }
    // the consent check fails on an account AdMob has not approved yet ("publisher misconfiguration"):
    // that must not turn the ads off, it only means there is no consent form to show
    try {
      const info = await AdMob.requestConsentInfo();
      if (info.isConsentFormAvailable && info.status === AdmobConsentStatus.REQUIRED) await AdMob.showConsentForm();
    } catch (e) { note('consent', e); }
  })());
}

export async function privacyOptionsAvailable(): Promise<boolean> {
  if (!isNative()) return false;
  try { return (await AdMob.requestConsentInfo()).privacyOptionsRequirementStatus === ('REQUIRED' as never); } catch { return false; }
}

export async function showPrivacyOptions(): Promise<void> {
  if (isNative()) try { await AdMob.showPrivacyOptionsForm(); } catch { /* not available */ }
}

// ---- rewarded ad before a single-game analysis: the first one is free, then one short ad per new game ----
export type RewardResult = 'rewarded' | 'closed' | 'unavailable' | 'blocked';

/** True while the player still has the free game analysis. */
export async function freeReviewLeft(): Promise<boolean> {
  return !(await load<AdState>(KEYS.ads, { analyses: 0, lastInterstitial: 0 })).freeReviewUsed;
}
export async function useFreeReview(): Promise<void> {
  const s = await load<AdState>(KEYS.ads, { analyses: 0, lastInterstitial: 0 });
  if (!s.freeReviewUsed) { s.freeReviewUsed = true; await save(KEYS.ads, s); }
}

/**
 * Shows a rewarded ad. 'unavailable' (web build, no fill, offline, an error) must never block the player.
 * In the dev server a stand-in ad is shown, so the flow can be tried in a browser.
 */
export async function showRewarded(fake?: () => Promise<boolean>): Promise<RewardResult> {
  if (!isNative()) {
    if (import.meta.env?.DEV && fake) return (await fake()) ? 'rewarded' : 'closed';
    return 'unavailable';
  }
  if (!ready) await initAds(); // tapped before the start-up finished
  if (!ready) return 'unavailable';
  let got = false;
  const h = await AdMob.addListener(RewardAdPluginEvents.Rewarded, () => { got = true; });
  try {
    // one more try when the first load fails (a slow network right after start-up)
    try { await AdMob.prepareRewardVideoAd({ adId: AD_IDS.rewarded }); }
    catch (e) { note('load', e); await AdMob.prepareRewardVideoAd({ adId: AD_IDS.rewarded }); }
    const item = await AdMob.showRewardVideoAd();
    if (item && Number(item.amount) > 0) got = true;
    return got ? 'rewarded' : 'closed';
  } catch (e) {
    note('rewarded', e);
    if (got) return 'rewarded';
    return (await looksBlocked(e)) ? 'blocked' : 'unavailable';
  } finally {
    void h.remove();
  }
}

/** Errors seen when a DNS ad blocker (AdGuard, NextDNS...) or a blocking app stops Google's ad servers. */
const BLOCK_ERR = /ERR_CONNECTION_REFUSED|ERR_NAME_NOT_RESOLVED|ERR_ADDRESS_UNREACHABLE|ERR_BLOCKED|ERR_CONNECTION_RESET|ERR_NETWORK_ACCESS_DENIED|unable to resolve host|failed to connect/i;

/**
 * True when the ad failed with a connection error while the internet itself works (our own site answers):
 * an ad blocker, most likely. No fill, timeouts and being offline are not counted, so nobody is blocked by mistake.
 */
async function looksBlocked(e: unknown): Promise<boolean> {
  const msg = e instanceof Error ? e.message : typeof e === 'object' ? JSON.stringify(e) : String(e);
  if (!BLOCK_ERR.test(msg)) return false;
  try {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 5000);
    await fetch('https://openingdoctor.com/ads.txt', { cache: 'no-store', mode: 'no-cors', signal: ctl.signal });
    clearTimeout(timer);
    return true;
  } catch { return false; }
}

const today = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
/** With an ad blocker, one game a day is still let through. True if today's pass is still unused. */
export async function blockPassLeft(): Promise<boolean> {
  return (await load<AdState>(KEYS.ads, {})).blockPassDay !== today();
}
export async function useBlockPass(): Promise<void> {
  const s = await load<AdState>(KEYS.ads, {});
  s.blockPassDay = today();
  await save(KEYS.ads, s);
}
