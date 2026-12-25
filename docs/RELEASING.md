# Releasing Tracker

How Tracker's Android APK is built, signed and published, and how to install and update it. The process follows Section 12 of [ARCHITECTURE.md](ARCHITECTURE.md). Native builds run only on GitHub Actions; nothing here needs Android Studio or an emulator.

## How a release works

Pushing a tag such as `v1.0.0` starts [`.github/workflows/release.yml`](../.github/workflows/release.yml):

1. **Verify:**
   - the tag is a stable `vMAJOR.MINOR.PATCH` version and the tagged commit is in `main`;
   - the release order is still increasing (see [Release order and re-runs](#release-order-and-re-runs));
   - typecheck, lint, formatting, the Jest tests and Expo Doctor all pass.
2. **Build:**
   - The version comes from the tag (`1.0.0`) and the Android `versionCode` from the workflow run number. Both are written only into the runner's copy of `app.json`, never committed.
   - Expo prebuild generates the Android project, and Gradle builds an unsigned arm64-v8a APK with R8 and resource shrinking.
   - The APK is aligned (`zipalign -P 16`) and signed with the release key.
   - Then it is checked:
     - the signature and certificate fingerprint, and the alignment;
     - native libraries for arm64-v8a only;
     - package, version, versionCode, not debuggable;
     - permissions;
     - `allowBackup="false"`;
     - the embedded configuration that the About screen reads.
3. **Publish:**
   1. The release order is checked again, including drafts, and every published APK's versionCode is confirmed from the APK itself.
   2. A draft release is created with generated notes. The APK and its `.sha256` file are uploaded and re-downloaded to compare checksums.
   3. The order and the tag are checked once more, and then the draft is published.

The APK is named `tracker-vX.Y.Z-buildN-arm64-v8a.apk`, where `N` is the versionCode.

## One-time setup

### 1. Install `keytool` (Java), inside WSL

```bash
sudo apt install openjdk-17-jre-headless
keytool -help > /dev/null && echo "keytool is available"
```

### 2. Create the permanent signing key, outside the repository

The key signs every Tracker release for the life of the app. Android installs an update only if it's signed with the same key.

```bash
mkdir -m 700 ~/tracker-signing
cd ~/tracker-signing
keytool -genkeypair -v -storetype PKCS12 -keystore tracker-release.keystore \
  -alias tracker-release -keyalg RSA -keysize 4096 -validity 10000 \
  -dname "CN=Darshan B M"
chmod 600 tracker-release.keystore
```

- **Never** create, copy or move the keystore into `~/projects/tracker`. `.gitignore` excludes `*.keystore`, `*.jks`, `*.p12` and `*.pem`, but don't rely on it.
- **Password:** let `keytool` prompt for it. Never type it on the command line with `-storepass`, because it would stay in your shell history.
  - Use a random password of at least 24 characters, generated and stored in your password manager.
  - With a PKCS12 keystore, the key password is the same as the keystore password.
- **The `-dname` text is public:** anyone can read it from the APK. Don't put an email address, phone number or address in it.
- **The alias** is `tracker-release`. Record it with the password; it never changes.

### 3. Record the certificate fingerprint

```bash
keytool -list -v -keystore ~/tracker-signing/tracker-release.keystore -alias tracker-release | grep 'SHA256:'
```

This prints only the public SHA-256 fingerprint, for example `SHA256: AB:CD:…`. It is not secret. You need it for the `ANDROID_SIGNING_CERT_SHA256` variable and to check backups.

### 4. Back up the key, encrypted, in two places

Losing the key means Tracker can never be updated again (see [If the key is lost or leaked](#if-the-key-is-lost-or-leaked)).

```bash
cd ~/tracker-signing
gpg --symmetric --cipher-algo AES256 --output tracker-release.keystore.gpg tracker-release.keystore
```

- **Use a different passphrase for the backup** and keep it in your password manager.
- **Keep copies of `tracker-release.keystore.gpg`** in at least two places, for example Google Drive and an offline USB drive.
- **Keep the keystore password and the backup passphrase in the password manager only**, never stored next to the files.

**Check that the backup works**, and do it again whenever you change where it's kept:

```bash
mkdir -m 700 /tmp/tracker-key-check
gpg --decrypt --output /tmp/tracker-key-check/check.keystore /path/to/downloaded/tracker-release.keystore.gpg
keytool -list -v -keystore /tmp/tracker-key-check/check.keystore -alias tracker-release | grep 'SHA256:'
rm -rf /tmp/tracker-key-check
```

The fingerprint must match step 3.

### 5. Configure GitHub: environment, secrets and variable

In the repository on GitHub, go to **Settings → Environments → New environment** and create one named `release`. Do this **before the first tag**. If a workflow uses an environment that doesn't exist yet, GitHub creates it without any protection.

1. **Deployment branches and tags:**
   - choose **Selected branches and tags**;
   - add a rule with **Ref type: Tag** and the pattern `v*`.
2. **Optional: Required reviewers.** Add yourself, so each signing build waits for your approval. As the only reviewer, leave **Prevent self-review** off.
3. **Environment secrets:**

   | Name | Value |
   |---|---|
   | `ANDROID_KEYSTORE_BASE64` | The keystore file, Base64-encoded on one line (below) |
   | `ANDROID_KEYSTORE_PASSWORD` | The keystore password |
   | `ANDROID_KEY_ALIAS` | `tracker-release` |
   | `ANDROID_KEY_PASSWORD` | The key password (the same as the keystore password for PKCS12) |

4. **Environment variable** (not a secret): `ANDROID_SIGNING_CERT_SHA256` = the fingerprint from step 3. Colons and upper case are fine.
5. **Recommended:** in **Settings → General → Releases**, enable **release immutability**, if your repository offers it. Published releases then keep their tag and assets.

**Base64 without showing it in the terminal.** Base64 is an encoding, not encryption: anyone with the text can rebuild the keystore.

- **With the GitHub CLI** (`gh`, if installed and logged in):
  ```bash
  base64 -w0 ~/tracker-signing/tracker-release.keystore | gh secret set ANDROID_KEYSTORE_BASE64 --env release --repo darshanbm26/tracker
  gh secret set ANDROID_KEYSTORE_PASSWORD --env release --repo darshanbm26/tracker   # prompts; input hidden
  ```
- **With the web page:**
  1. `base64 -w0 ~/tracker-signing/tracker-release.keystore | clip.exe` copies it to the Windows clipboard.
  2. Paste it into the secret's value field.
  3. Clear the clipboard with `printf '' | clip.exe`. If Windows clipboard history (Win+V) is on, delete the entry there as well.

Never paste the Base64 text, the passwords or the keystore into chats, issues, commits or files.

## Releasing a version

1. Merge the release's changes into `main` as usual (pull request), and make sure the checks pass on `main`.
2. Tag the exact commit in `main`, then push **only that tag**:
   ```bash
   git switch main
   git pull --ff-only
   git tag -a v1.0.0 -m "Tracker v1.0.0"
   git push origin v1.0.0
   ```
   Don't use `git push --tags`, which pushes every local tag.

   **Tag the current head of `main`**, right after `git pull --ff-only`, and don't merge changes to `.github/workflows/` into `main` while a release is running. GitHub's release API refuses to create or publish a release from a commit whose `.github/workflows/` files differ from `main` when the request uses the workflow's own token (`GITHUB_TOKEN`), which can't be given that permission. The publish job would then fail with 404 or 403.
3. Watch **Actions → Release**. If you added a required reviewer, approve the `release` environment when asked.
4. When it finishes, the release appears under **Releases** with:
   - the APK and its `.sha256` file;
   - the versionCode and certificate fingerprint;
   - generated notes.

**Rules:**
- Versions only go up.
- A published tag is never moved, deleted or reused, and a published APK is never replaced.
- To fix something, release a new patch version (for example `v1.0.1`).

## Release order and re-runs

The Android `versionCode` is the workflow run number (`github.run_number`). Each **new** run gets a higher number, but a **re-run keeps its original number**. The publish job therefore refuses a release unless:
- no release, draft or published, exists for the tag;
- no other draft exists;
- every published release has exactly one Tracker APK named with its versionCode, which is also confirmed from the APK itself; anything else fails closed;
- the tag is newer than every published release; and
- the versionCode is greater than every published versionCode.

It checks this before creating the draft and again just before publishing.

**A re-run uses the same commit and the same workflow file.** If the failure was in the workflow itself, a re-run fails again. Fix it in `main`, then, if the tag never produced a release, move to a fresh tag as described under [Troubleshooting](#troubleshooting).

**Examples:**
- A run for `v1.0.1` failed and nothing newer was published: re-running it is fine.
- `v1.0.2` was published in the meantime: re-running `v1.0.1` is refused.
- A *later* run published a higher versionCode: re-running an older run is refused even for a higher tag. Push a new patch tag instead, so a new run gets a new, higher number.

**One release at a time:** releases run one after another (concurrency group `tracker-release`). GitHub keeps only one *waiting* run per group, so pushing a third tag while one run is in progress and another is waiting cancels the waiting one. Re-run it afterwards, or push one tag at a time.

## Troubleshooting

| Symptom | What to do |
|---|---|
| "not a stable release tag" | Use `vMAJOR.MINOR.PATCH` exactly (no `-rc`, no leading zeros). Delete the unreleased tag locally and on GitHub, then tag again. |
| "The tagged commit is not in main" | Merge first, then tag a commit that is in `main`. |
| "not newer than the published release" / "versionCode … is not greater" | Push a new, higher patch tag (a new run gets a higher run number). |
| "A draft release exists" | A previous run stopped after creating its draft. Check it on the Releases page, delete the draft (keep the tag), then re-run or tag again. |
| A secret "is not set" / "ANDROID_SIGNING_CERT_SHA256 is missing" | Check the `release` environment's secrets and variable names (one-time setup, step 5). |
| "not signed with the expected certificate" | The keystore secret and the fingerprint variable don't belong together. Check both against your backup (step 3). Never change the key of a published app. |
| "Expected one signing certificate, found 2" / "Unrecognised apksigner certificate line" | The APK carries more than one certificate (for example a key-rotation lineage) or a certificate label the workflow doesn't recognise. Signing-key rotation is deliberately not supported (see [If the key is lost or leaked](#if-the-key-is-lost-or-leaked)): sign with the one permanent key only. If a new build-tools release changed apksigner's output format, fix the workflow's pattern in a pull request; never loosen the check to accept unknown lines. |
| "Unexpected permissions" | A dependency added a permission. The log shows its origin. Decide whether it's needed (with a code review) before releasing. |
| "Required permissions missing from the APK" / "DETECT_SCREEN_CAPTURE must not be blocked" | The APK must hold exactly `DETECT_SCREEN_CAPTURE`, `USE_BIOMETRIC`, `USE_FINGERPRINT` and the app's `DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`. `expo-screen-capture` registers a screen-capture callback at startup on Android 14+, which needs `DETECT_SCREEN_CAPTURE` (an install-time permission, no prompt); without it the app crashes after the splash screen (v1.0.0). Never add a permission a native module needs at startup to `android.blockedPermissions` in `app.json`. |
| Gradle, SDK, NDK or JDK errors | Open the failed step's log. The workflow installs the NDK and build-tools that React Native declares, and uses Temurin JDK 17. Fix the cause in a pull request, then release a new tag. |
| Publishing fails with 404 or 403 when creating or publishing the release | The tagged commit's `.github/workflows/` files differ from `main` (see [Releasing a version](#releasing-a-version)). If no release was published, delete the draft if one exists, delete the tag, and tag the current head of `main` again. |
| The workflow itself failed (for example a script error), and no release or draft exists | A re-run would use the same broken workflow file. Merge the fix into `main`. Confirm on the Releases page that the version was never published (no release, no draft). Then delete the tag (`git push origin --delete vX.Y.Z` and `git tag -d vX.Y.Z`) and tag the current head of `main` with the same version. The new run gets a new, higher run number. Never do this for a version that was published or shared. |
| A waiting run was cancelled | Re-run it from the Actions page, or push the tag again after deleting the unreleased tag. |

## Installing and updating on the phone

1. On the phone, open the release on GitHub and download the `.apk`.
2. **Optional: check the download** on a computer:
   - Linux or WSL: `sha256sum -c tracker-vX.Y.Z-buildN-arm64-v8a.apk.sha256`
   - Windows: `certutil -hashfile <file> SHA256`, and compare with the release page.
3. Open the APK. Android asks you to allow installs from that app (browser or Files) the first time. Play Protect may warn about an unknown app; that's expected for an APK outside the Play Store.
4. **Updates:** install the newer APK over the installed app. Android keeps Tracker's data when the package and signing key are the same and the versionCode is higher.
5. **If an update is refused, don't uninstall to work around it.** Uninstalling deletes Tracker's data. Check that the APK came from this repository's Releases page and is newer than the installed version, and report the problem.

## If the key is lost or leaked

- **Lost key (and no working backup):** Tracker can't be updated any more. The only way forward is a new installation signed with a new key. That means uninstalling the old app, which deletes its data, after saving an encrypted backup to restore afterwards. There is no other recovery.
- **Leaked key:** someone else could sign APKs that Android accepts as Tracker updates.
  - Remove the secrets from GitHub and stop releasing until you decide what to do.
  - Android's signing-key rotation (APK Signature Scheme v3) needs the *old* key and only helps devices that install the rotated update. It does not undo a leak and doesn't guarantee recovery.
- **In both cases:** keep regular encrypted Tracker backups. They are the only way to move data into a new installation.
- **Key rotation is deliberately unsupported by the release workflow.** It accepts only an APK whose every signature scheme carries the same single certificate, matching `ANDROID_SIGNING_CERT_SHA256`. A rotated APK (two certificates) fails the release. Supporting rotation would need its own reviewed change to the workflow and this guide.

## Moving data from Expo Go to the installed app

Expo Go and the installed Tracker app are separate apps with separate data. The installed app starts empty.

- **Wait until the release checks are done** before moving real data: the scrypt parameters are approved, and the wipe-and-restore test with fictional data has passed. Backup files are tied to their scrypt parameters, so a backup made before those parameters change can't be restored afterwards.
- **To move the data:**
  1. In Expo Go: Settings → **Backup now**, and save the `.trkbak` file to Downloads or Drive.
  2. In the installed app: complete onboarding, then Settings → **Restore**. Restore replaces everything in the installed app.
  3. Compare totals with Expo Go.
- **Leave Expo Go and its data untouched** as a fallback. Never clear or uninstall Expo Go to "test" anything.

## Android verification checklist (installed APK)

Use fictional data for anything destructive, and only in the installed Tracker app.

- **Identity and branding:**
  - the launcher icon and adaptive masks;
  - the themed monochrome icon (Android 13+);
  - "Tracker" under the icon;
  - light and dark native splash screens;
  - no flash of content before the lock screen.
- **About:** shows the version from the tag.
- **App lock:**
  - the recent-apps preview is blank while locked;
  - the lock and blanking still work after the activity is recreated (rotation, theme change, display size change);
  - after 60 s in the background, the app locks again.
- **No permission prompts.**
  - The APK holds only install-time permissions: biometrics (app lock) and `DETECT_SCREEN_CAPTURE` (needed by the screen-protection module on Android 14+; it reports screenshot attempts and gives no access to images or storage).
  - Everything works without network access: Tracker's manifest has no `INTERNET` permission.
  - Opening the GitHub link uses the browser, and sharing hands the file to the app you choose. Those apps can use the network as usual.
- **Export:**
  - CSV and XLSX export through the share sheet;
  - Backup now saved to Downloads and to Drive.
- **Restore and import** from Downloads and Drive through the picker.
- **Backup timing:** time a backup and a restore (scrypt N = 2^16, r = 8, p = 1) for the decision on final parameters. Watch for slowness or a crash.
- **Rejection:** a wrong passphrase is rejected, and a modified backup file is rejected.
- **Wipe and restore (installed app only):**
  1. Make a backup.
  2. Android Settings → Apps → Tracker → Storage → **Clear storage**.
  3. Restore.
  4. The totals are identical.
- **App lock during a restore.**
- **Update:** install the next version over the current one without uninstalling. The data, settings and lock are kept; About shows the new version.
- **Phone-to-phone transfer:** `allowBackup="false"` turns off Android's cloud backup of Tracker's data. Android 12+ may still copy app data in a phone-to-phone transfer, and manufacturer transfer tools may behave differently. Use Tracker's encrypted backup to move data deliberately.
