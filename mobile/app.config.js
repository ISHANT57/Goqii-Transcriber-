/**
 * Expo config for the Gooqi Scribe Android shell.
 *
 * The app is a WebView over the existing Next.js PWA, with ONE thing done
 * natively: audio capture. That's the only capability a TWA genuinely cannot
 * provide (Android suspends a backgrounded WebView, which kills MediaRecorder
 * mid-consultation).
 *
 * WEB_ORIGIN / API_URL are read from the environment so preview builds can point
 * at a staging deployment without editing code.
 */
const WEB_ORIGIN = process.env.WEB_ORIGIN || "https://goqii-transcriber-web.vercel.app";
const API_URL = process.env.API_URL || "https://goqii-transcriber-api.onrender.com";

export default {
  expo: {
    name: "Gooqi Scribe",
    slug: "gooqi-scribe",
    owner: "ishant57",
    version: "1.0.0",
    orientation: "portrait",
    scheme: "gooqi",
    userInterfaceStyle: "automatic",
    newArchEnabled: true,
    splash: {
      backgroundColor: "#0F172A",
      resizeMode: "contain",
    },
    android: {
      // NOTE: deliberately NOT the TWA's package id
      // (app.vercel.goqii_transcriber_web.twa). Two different apps cannot share
      // one id, and you will want both installable side by side while testing.
      package: "app.gooqi.scribe",
      versionCode: 1,
      adaptiveIcon: { backgroundColor: "#0F172A" },
      permissions: [
        "android.permission.RECORD_AUDIO",
        "android.permission.INTERNET",
        "android.permission.POST_NOTIFICATIONS",
        "android.permission.FOREGROUND_SERVICE",
        // Android 14 (API 34) requires the *typed* permission, not just the generic one
        "android.permission.FOREGROUND_SERVICE_MICROPHONE",
      ],
      blockedPermissions: ["android.permission.READ_MEDIA_IMAGES", "android.permission.READ_MEDIA_VIDEO"],
    },
    plugins: [
      "expo-dev-client",
      ["expo-audio", { microphonePermission: "Gooqi records consultations so they can be transcribed into clinical notes." }],
      [
        "expo-build-properties",
        {
          android: {
            minSdkVersion: 26,
            compileSdkVersion: 35,
            targetSdkVersion: 35,
            // expo-modules-core 2.2.3 bundles Compose compiler 1.5.15, which
            // demands Kotlin 1.9.25. The RN 0.76 template pins 1.9.24, so the
            // build fails in :expo-modules-core:compileDebugKotlin without this.
            kotlinVersion: "1.9.25",
            // Cleartext stays off — both origins are HTTPS.
            usesCleartextTraffic: false,
          },
        },
      ],
      // Declares the microphone foreground service in AndroidManifest.
      "./plugins/withMicForegroundService",
    ],
    extra: {
      webOrigin: WEB_ORIGIN,
      apiUrl: API_URL,
      eas: {
        // Must be hardcoded: `eas build:configure` cannot write into a dynamic
        // app.config.js, so it prints the id and expects you to paste it here.
        projectId: "f181907d-c363-414e-ab55-27fdf1c53e01",
      },
    },
  },
};
