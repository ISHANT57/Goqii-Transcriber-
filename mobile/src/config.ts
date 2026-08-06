import Constants from "expo-constants";

const extra = (Constants.expoConfig?.extra ?? {}) as { webOrigin?: string; apiUrl?: string };

export const WEB_ORIGIN = extra.webOrigin ?? "https://goqii-transcriber-web.vercel.app";
export const API_URL = extra.apiUrl ?? "https://goqii-transcriber-api.onrender.com";

/** Matches the web app's session route: /sessions/<uuid>. */
export const SESSION_ROUTE = /\/sessions\/([0-9a-fA-F-]{36})/;

/**
 * Byte-slice size for upload. Server-side multer caps a single part at 10 MB
 * (apps/api/src/routes/sessions.ts), so stay comfortably under it.
 */
export const SLICE_BYTES = 3 * 1024 * 1024;

/**
 * 16 kHz mono @ 32 kbps — the sweet spot for speech recognition. Higher rates
 * cost bandwidth and buy nothing: ASR models downsample to 16 kHz anyway.
 * ~20 minutes lands around 4.8 MB, i.e. two slices.
 */
export const RECORDING_OPTIONS = {
  extension: ".m4a",
  sampleRate: 16000,
  numberOfChannels: 1,
  bitRate: 32000,
  android: {
    outputFormat: "mpeg4",
    audioEncoder: "aac",
  },
  ios: {
    outputFormat: "mpeg4aac",
    audioQuality: 96,
  },
} as const;
