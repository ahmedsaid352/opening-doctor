# Release checklist (owner)

Build files (made on 2026-12-26):
- Debug APK (install on your phone to try): android/app/build/outputs/apk/debug/app-debug.apk
- Signed release bundle for Play: android/app/build/outputs/bundle/release/app-release.aab
- Upload key: ~/keys/chess-analyzer-upload.jks, password in ~/keys/chess-analyzer-upload.txt.
  BACK BOTH UP (e.g. Google Drive). Use Play App Signing (default) so Google keeps the app signing key.

Before uploading to Play, replace placeholders and rebuild:
1. src/config.ts: SUPPORT_EMAIL, SOURCE_URL (your public GitHub repo), PRIVACY_URL.
2. AdMob: create the app in AdMob, then put the real ids in
   - android/app/src/main/res/values/strings.xml → admob_app_id
   - src/platform/ads.ts → AD_IDS (banner, interstitial) and set initializeForTesting to false.
   Never click your own live ads.
3. docs/app-ads.txt: your publisher id; host it at the root of your GitHub Pages user site.
4. Publish the source: push this repo to GitHub (GPL-3.0 requires the source of every released version; tag v1.0.0).
5. Host docs/privacy.html on GitHub Pages and use its URL in Play Console.
Rebuild: npm run build && npx cap sync android && cd android && ./gradlew bundleRelease

Play Console:
- New personal accounts: closed test with at least 12 testers for 14 days before production.
- Listing texts: store/listing.md. Data safety + rating: store/data-safety.md. Graphics: store/.
