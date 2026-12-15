# Hirelens AI for Android

The Hirelens AI web app inside an Android shell (Capacitor), plus a native **apply browser**: Apply with AI opens the
employer's form inside the app, fills it from the user's kit and attaches their resume. The user checks it, completes
any step the site asks of them, and submits. Hirelens AI never submits.

- The app loads https://hirelens-web.onrender.com, so web updates reach the app without a new APK.
- `apps/mobile/android/app/src/main/java/com/hirelens/app/ApplyBrowserPlugin.java` – called from the web app.
- `ApplyActivity.java` – the apply browser; `assets/hirelens-fill.js` – the form filler.

## Build on your Mac (Android Studio)

```
cd apps/mobile
npm install
npx cap sync android
npx cap open android        # opens Android Studio
```
Then **Build › Build App Bundle(s) / APK(s) › Build APK(s)**. Install the APK on a phone with USB debugging, or copy it over.

## Build on GitHub (free)

Actions tab › **Android APK** › Run workflow. The APK is attached to the `android-latest` release and as a build artifact.
