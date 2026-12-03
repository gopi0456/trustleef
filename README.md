# TrustLeaf: Android app (Capacitor)

TrustLeaf checks the digital signatures on Indian government PDFs against the CCA India trust chain. It also includes 10 document tools. All processing happens on the phone.

Theme: Forest Green `#0D3B2E`, Cream Beige `#F8EBD6` and gold accents.

## Features
**Verify (5 checks per signature)**
1. File unchanged since signing: hashes the signed byte range and checks the CMS/PKCS#7 signature (RSA, RSA-PSS, ECDSA; SHA-1/256/384/512).
2. Signature covers the whole document: detects changes added after signing.
3. Chain reaches a trusted root: builds the chain from the embedded certificates. If an issuer is missing, it downloads it from the AIA URL. The chain must end at a root in your trust store.
4. Signed while the certificate was valid: uses the RFC 3161 timestamp if the PDF has one. Otherwise it uses the signing-time attribute or the PDF's /M date.
5. Not revoked: checks the CRLs embedded in the PDF (including Adobe archival), or downloads the CRL from the distribution point.

The verify screen also offers:
- Batch checking, plus CSV, JSON and ZIP export.
- Password-protected PDFs.
- Document-type detection.
- A "Verified display copy": a flattened PDF with a green-tick stamp. Its metadata records the verification time and the SHA-256 of the original.

**Tools:** Compress PDF (to a target size, with a warning if the PDF is signed) · PDF→JPG · JPG→PDF · Exam photo & signature (IBPS, SSC, UPSC, NEET, TNPSC, RRB presets, with optional name and date strip) · Photo background · Signature clean-up · Compress image (minimum and maximum KB) · Resize (px/cm/mm/in/% with DPI) · Convert to JPG (including HEIC) · Passport photo sheet (4×6 in or A4).

**Library:** document types, issuers, licensed CAs and guides.

## Build the APK
Requirements: Node 20+, JDK 21 and the Android SDK (or your `dev cap-build` setup).

```bash
dev npm install                 # no native modules or binary downloads are needed
dev npm run android:init        # first time only: adds android/, patches the manifest, copies icons and splash screens
dev npm run sync                # copies pdf.js / pdf-lib / jszip / heic2any into www/vendor, then runs cap sync
dev npm run apk                 # or: dev cap-build
# → android/app/build/outputs/apk/debug/app-debug.apk
```
To preview in a desktop browser, run `dev npm run vendor && dev npm run serve` and open http://localhost:8080.

Icons and splash screens are pre-rendered in `resources/android/res` (the source artwork is in `assets/`).

## Trust store (important)
The app does not ship any root certificates, because none were bundled with this project. You can add them in either of two ways:
- **In the app:** More → Trust store → import the `.cer` file downloaded from https://cca.gov.in/root_certificate.html (CCA India 2022, plus the 2014 and 2015 roots for older documents).
- **Bundled:** put the `.cer` files in `www/certs/` and list their filenames in `www/certs/index.json`, e.g. `["CCA_India_2022.cer"]`.

Check the fingerprint with CCA (verifyroot@cca.gov.in) before you trust a root.

## Project layout
```
www/index.html, css/app.css      UI shell and theme
www/js/core/                     asn1.js, x509.js, pdfsig.js (validator engine)
www/js/lib/                      platform (save/share/http), img, pdf, ui, vendor loaders
www/js/app.js                    router and screens; tools.js holds the tools; data.js holds reference data
scripts/                         copy-vendor.mjs, patch-android.mjs, serve.mjs
resources/android/res/           pre-rendered launcher icons and splash screens
assets/                          source artwork for the icon and splash screen
```

---

## Accounts, admin panel and app updates (1.7.0)

**One-time Supabase setup**
1. Supabase dashboard → **SQL Editor** → New query → paste `supabase/trustleaf_setup.sql` → **Run**.
   It creates the `trustleaf_*` tables and functions, locks the tables, creates the admin `rathnam` and a public storage bucket `trustleaf-apps`.
2. Sign in to the app as **rathnam** (the password you were given; it is stored only as a hash), open *More → My profile* and change that password.

The project URL and publishable key are in `www/js/lib/cloud.js`.

**Everyday use**
- New users register in the app and get the number of months set in *Admin → Settings* (default 1). After that the popular tools close; Profile and More still work.
- *Admin → Users*: search, extend or end access, set a date, switch an account off, set a new password, switch single menus on or off, add or delete users.
- *Admin → Menus*: switch a menu off for everyone, or choose what new users get. A menu added to `tools.js` shows up here by itself after the admin opens the panel.
- *Admin → App update*: build with `dev cap-build`, upload the APK to Supabase **Storage → trustleaf-apps**, copy its public URL, set the new version (higher than the old one) and press *Save & publish*. Users see a banner and a Download button on their Profile. Tick *Force update* to block older versions.
- Raise `BUILD` / `BUILD_DATE` in `www/js/version.js` before every build you publish.

## 1.7.1 - contact admin, hidden expiry, safer secrets
- Run `supabase/trustleaf_update_1_7_1_messages.sql` once in Supabase > SQL Editor (new `trustleaf_messages` table and functions).
- Users never see an end date or countdown; when the period ends the popular tools just switch off and the Contact admin box stays available.
- Admin panel > Messages shows every user who wrote, with unread counts and replies.
- The admin password is stored only as a bcrypt hash in the setup SQL. Passwords are always hashed in the database; sessions use random tokens stored hashed.
- The Supabase URL/key in the app is scrambled, not plain text. A phone app can never fully hide a key it must send, so the protection is the locked database: no table is readable, only `trustleaf_*` functions answer.

## 1.7.2 - upload APK in the panel, menus after expiry
- Run `supabase/trustleaf_update_1_7_2_upload_and_menus.sql` once (after the 1.7.1 one).
- Admin > App update > Choose APK file uploads the APK to the `trustleaf-apps` bucket using a 15-minute one-time ticket and fills the download link.
- Users tab > a user: tick boxes **Open** and **After expiry** for every menu. Menus tab: **After expiry** for everyone plus Give/Remove/Standard for all users.

## 1.7.3 - Scan documents per page
PDFs are split into one card per page. Per page: earlier/later, rotate, move to a chosen place, add pages after it, remove. A Files list moves or removes a whole PDF. No SQL changes.

## 1.7.4 - Scan documents in rows
One row per file (name + page range) with the pages swiping sideways; row arrows move or remove the whole file's pages. Sticky page total at the top. No SQL changes.

## 1.8.0 - online usage numbers and activity history
Run `supabase/trustleaf_update_1_8_0_activity.sql` once. Every check, verified copy and tool use is queued on the phone and sent to `trustleaf_events` (counts and names only). More = totals for all users, Profile = My activity, Admin > user = Activity with history and a Clear button.

## 1.8.1 - folded lists, save folders
Lists fold with a count. Every Save has a "Save in folder" picker (sub-folder of Documents/TrustLeaf; existing ones are suggested, new names are created). Scan documents names files doc_NNNN and draws a new number after each PDF. No SQL changes.
<<<<<<< HEAD

## 1.9.0 - shared root certificates
Run `supabase/trustleaf_update_1_9_0_roots.sql` once. Admin > More > Trust store: roots downloaded or imported can be shared with every phone (checkbox, or "Share all with every phone"). Phones pull the shared roots when the app opens or after sign-in and keep the last copy for offline use. "Stop sharing" removes one from every phone.
=======
>>>>>>> fea6959e5ff63fa5aae5e1f6ad381e1ca0ea9533
