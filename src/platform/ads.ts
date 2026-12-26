// AdMob (Android only; the web build has no ads). TEST ids until the owner has real ones.
// Rules (council): consent first; no interstitial on the first analysis; then at most one per run, at least
// 10 minutes apart, shown right after tapping Analyze; a light banner on report screens only, never on boards;
// no app-open ads. Ad failures never block anything.
import { AdMob, AdmobConsentStatus, BannerAdPosition, BannerAdSize, MaxAdContentRating } from '@capacitor-community/admob';
import { isNative } from './native';
import { KEYS, load, save } from './storage';

export const AD_IDS = {
  // Google's official test units. Replace with the real ones from AdMob before release (see store/README).
  banner: 'ca-app-pub-3940256099942544/6300978111',
  interstitial: 'ca-app-pub-3940256099942544/1033173712',
};
const MIN_GAP_MS = 10 * 60_000;

interface AdState { analyses: number; lastInterstitial: number }
let ready = false;
let bannerShown = false;

export async function initAds(): Promise<void> {
  if (!isNative()) return;
  try {
    await AdMob.initialize({ initializeForTesting: true, tagForChildDirectedTreatment: false, tagForUnderAgeOfConsent: false, maxAdContentRating: MaxAdContentRating.ParentalGuidance });
    const info = await AdMob.requestConsentInfo();
    if (info.isConsentFormAvailable && info.status === AdmobConsentStatus.REQUIRED) await AdMob.showConsentForm();
    ready = true;
  } catch { ready = false; }
}

export async function privacyOptionsAvailable(): Promise<boolean> {
  if (!isNative()) return false;
  try { return (await AdMob.requestConsentInfo()).privacyOptionsRequirementStatus === ('REQUIRED' as never); } catch { return false; }
}

export async function showPrivacyOptions(): Promise<void> {
  if (isNative()) try { await AdMob.showPrivacyOptionsForm(); } catch { /* not available */ }
}

/** Called when the player taps Analyze. Never on the first analysis. */
export async function maybeInterstitialOnAnalyze(now = Date.now()): Promise<void> {
  const s = await load<AdState>(KEYS.ads, { analyses: 0, lastInterstitial: 0 });
  s.analyses++;
  const due = s.analyses > 1 && now - s.lastInterstitial >= MIN_GAP_MS;
  if (due && ready) {
    try {
      await AdMob.prepareInterstitial({ adId: AD_IDS.interstitial });
      await AdMob.showInterstitial();
      s.lastInterstitial = now;
    } catch { /* no fill: fine */ }
  }
  await save(KEYS.ads, s);
}

/** Banner only on report/list screens. */
export async function setBanner(visible: boolean): Promise<void> {
  if (!ready) return;
  try {
    if (visible && !bannerShown) {
      await AdMob.showBanner({ adId: AD_IDS.banner, adSize: BannerAdSize.ADAPTIVE_BANNER, position: BannerAdPosition.BOTTOM_CENTER, margin: 0 });
      bannerShown = true;
    } else if (!visible && bannerShown) {
      await AdMob.hideBanner();
      bannerShown = false;
    }
  } catch { bannerShown = false; }
}

export const bannerVisible = () => bannerShown;
