/**
 * Expo config plugin: declare the microphone foreground service.
 *
 * WHY THIS EXISTS — this is the whole reason the native app is worth building.
 * On Android 14+ (API 34), an app may only capture audio while backgrounded if a
 * foreground service with `foregroundServiceType="microphone"` is running. Without
 * it the OS silently mutes the mic the moment the app loses focus, which is
 * exactly the failure a doctor hits when they lock the screen mid-consultation.
 *
 * A TWA cannot do this at all. That is the capability gap.
 */
const { withAndroidManifest, AndroidConfig } = require("expo/config-plugins");

const SERVICE_NAME = "app.gooqi.micservice.MicForegroundService";

module.exports = function withMicForegroundService(config) {
  return withAndroidManifest(config, (cfg) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);

    app.service = app.service ?? [];
    const already = app.service.some((s) => s.$?.["android:name"] === SERVICE_NAME);

    if (!already) {
      app.service.push({
        $: {
          "android:name": SERVICE_NAME,
          "android:enabled": "true",
          "android:exported": "false",
          "android:foregroundServiceType": "microphone",
          // Keep the service out of the "stop when task removed" path so an
          // accidental swipe from recents doesn't silently end a consultation.
          "android:stopWithTask": "false",
        },
      });
    }

    return cfg;
  });
};
