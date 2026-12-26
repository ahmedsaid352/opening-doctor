# Data safety + content rating answers (Play Console)

## Data safety
- Does the app collect or share user data? **Yes** (through the Google Mobile Ads SDK).
- Data collected/shared by the ads SDK: **Device or other IDs** (advertising ID, app set ID), **Approximate location**
  (from IP), **App interactions**, **Diagnostics / crash logs**. Purposes: Advertising or marketing, Analytics,
  Fraud prevention, security and compliance. Shared with: Google (ads).
- Collected by our own code: **none**. The chess username is sent only to Chess.com or Lichess to read public games;
  the Lichess sign-in key and all reports stay on the device. No account with us.
- Encrypted in transit: **Yes**. Can users request deletion: data is on-device only; Settings → "Delete my data".
- Permissions: INTERNET, AD_ID (added by the ads SDK; declare "Advertising ID: used for ads").

## Content rating (IARC questionnaire)
- Category: Game (board game) / or Reference-Education. No violence, no sexual content, no gambling, no user
  interaction/chat, no user-generated content shared, no location sharing. Expected rating: Everyone / PEGI 3.
- Ads: yes. Ad content rating in AdMob: set "Max ad content rating" to PG (the app also requests it in code).

## Target audience
- Ages 13+ (13-15, 16-17, 18+). Not designed for children. Do not opt into Families.
