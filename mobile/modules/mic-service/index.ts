import { requireNativeModule } from "expo-modules-core";
import { Platform } from "react-native";

type MicServiceNative = {
  start(): void;
  stop(): void;
};

// Android-only. On any other platform these are no-ops so callers don't branch.
const native: MicServiceNative | null =
  Platform.OS === "android" ? requireNativeModule<MicServiceNative>("MicService") : null;

/** Claim the microphone foreground service. Call BEFORE starting the recorder. */
export function startMicService(): void {
  native?.start();
}

/** Release it. Call AFTER the recorder has stopped and the file is closed. */
export function stopMicService(): void {
  native?.stop();
}
