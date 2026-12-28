# Release checklist (owner)

Build files (made on 2026-12-26):
- Debug APK (install on your phone to try): android/app/build/outputs/apk/debug/app-debug.apk
- Signed release bundle for Play: android/app/build/outputs/bundle/release/app-release.aab
- Upload key: ~/keys/chess-analyzer-upload.jks, password in ~/keys/chess-analyzer-upload.txt.
  BACK BOTH UP (e.g. Google Drive). Use Play App Signing (default) so Google keeps the app signing key.

Before uploading to Play, replace placeholders and rebuild:
1. src/config.ts: SUPPORT_EMAIL, SOURCE_URL (your public GitHub repo), PRIVACY_URL.
2. AdMob: done. Real ids are in android/app/src/main/res/values/strings.xml (admob_app_id) and
   src/platform/ads.ts (AD_IDS). Build a phone test APK with VITE_TEST_ADS=1 so it shows Google's test ads.
   Never click your own live ads.
3. app-ads.txt: public/app-ads.txt, served at https://openingdoctor.com/app-ads.txt (the website in the Play listing).
4. Publish the source: push this repo to GitHub (GPL-3.0 requires the source of every released version; tag v1.0.0).
5. Privacy policy URL for Play Console: https://openingdoctor.com/privacy
Rebuild: npm run build && npx cap sync android && cd android && ./gradlew bundleRelease

Play Console:
- New personal accounts: closed test with at least 12 testers for 14 days before production.
- Listing texts: store/listing.md. Data safety + rating: store/data-safety.md. Graphics: store/.
