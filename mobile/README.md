# Gooqi Scribe — Android shell (React Native + Expo)

A WebView over the existing Next.js PWA, with **one** thing done natively: audio capture.

## Why this exists

The repo already ships an Android app — a Bubblewrap TWA (`twa-manifest.json`, signed
`.aab`). It works for every screen except the one that matters most.

**A TWA cannot record reliably.** Android suspends a backgrounded WebView, which kills
`MediaRecorder`. Lock the screen or switch apps mid-consultation and the audio stops. From
Android 14 (API 34) the OS additionally refuses background mic capture unless a foreground
service with `foregroundServiceType="microphone"` is running — something no web app can
declare.

That single capability gap is the whole justification. Everything else stays in the WebView,
because rewriting working auth, review, sign-off, history and analytics screens buys nothing.

```
┌─────────────────────────────────────────────┐
│ App.tsx                                     │
│  ├── WebView  → goqii-transcriber-web       │ ← auth, patients, review, sign-off
│  │     └── injected.ts: reads Supabase      │
│  │         token + watches the URL          │
│  └── RecordingScreen (native)               │ ← only when a session is open
│        ├── expo-audio → one continuous .m4a │
│        ├── MicForegroundService (Kotlin)    │ ← survives screen lock
│        └── upload.ts → byte-slices → API    │
└─────────────────────────────────────────────┘
```

**The web app requires no changes.** The bridge only reads the Supabase session already in
`localStorage` and polls `location.pathname`, so the PWA and the shell deploy independently.

## ⚠ The constraint that shaped the design — read before changing upload code

`apps/api/src/routes/sessions.ts` assembles session audio by concatenating chunks **byte for
byte**, with this comment:

> *"Byte-concat-via-stream is valid for a single MediaRecorder WebM/Opus stream split across
> timeslices (no ffmpeg available here)."*

That is only true for the browser, where `MediaRecorder` emits one continuous stream cut at
timeslices — every piece after the first is a headerless continuation.

**Android records self-contained M4A files.** Uploading forty 30-second native clips as
chunks would concatenate forty MP4 headers into garbage no ASR provider can decode.

So this app records **one continuous file** and slices it by **byte offset** for upload.
Concatenating byte ranges reproduces the original file exactly — which is precisely what the
server already does. No change to the assembly logic, no ffmpeg.

Durability isn't lost by uploading at the end: unlike a browser, the native recorder writes
straight to disk, so the file survives app death. Slicing exists only to respect the 10 MB
per-part `multer` limit.

## ⚠ One server change you must make or verify

The server hardcodes `.webm` for chunk paths and writes the assembled object as
`audio.webm` with `Content-Type: audio/webm`. The bytes this app sends are **M4A/AAC**.

Providers that sniff the container (Deepgram, AssemblyAI) will cope. Providers that trust the
declared type may reject it. **Test with your configured `ASR_PROVIDER` before shipping.**

Minimal patch if it fails — accept a format hint (`sessions.ts`, ~5 lines):

```ts
// POST /sessions/:id/chunks
const ext = req.body?.format === "m4a" ? "m4a" : "webm";
const storagePath = `sessions/${sessionId}/chunks/${chunkIndex}.${ext}`;

// POST /sessions/:id/finalise-audio
const fmt = req.body?.format === "m4a" ? { ext: "m4a", mime: "audio/mp4" }
                                       : { ext: "webm", mime: "audio/webm" };
const audioPath = `sessions/${session.id}/audio.${fmt.ext}`;
await audioStorage.uploadStream(audioPath, Readable.from(downloadChunksInOrder(chunks)), fmt.mime);
```

Then send `format: "m4a"` from `upload.ts`. I did **not** apply this — it touches a
production path and is your call.

## Build

Prerequisites: Node 20+, an Expo account, `npm i -g eas-cli`.

```bash
cd mobile
npm install

eas login
eas build:configure          # writes the EAS project id

# 1. Development client — install once, then iterate over the network
eas build --profile development --platform android
npm start                    # Metro, for the dev client

# 2. Standalone APK for real-device testing
eas build --profile preview --platform android

# 3. Play Store bundle
eas build --profile production --platform android
```

Point a build at staging by overriding env in `eas.json`, or locally:
```bash
WEB_ORIGIN=https://staging.example.com API_URL=https://api-staging.example.com npm start
```

**Expo Go will not work.** The Kotlin foreground service is a custom native module, so a
development build is mandatory from day one.

## Test plan — in this order

1. **The reason this app exists:** start recording, lock the screen, wait 5 minutes, unlock,
   stop. Audio must contain the full 5 minutes. *If this fails, nothing else matters.*
2. Start recording, switch to another app for 2 minutes, return. Same expectation.
3. Verify the persistent notification appears and is not swipe-dismissible.
4. Record 20 minutes → confirm it slices into 2 parts and both upload.
5. Kill the app mid-upload → reopen → confirm resume skips acknowledged chunks.
6. Airplane mode during upload → confirm retry/backoff, then success on reconnect.
7. Confirm the transcript that comes back matches the audio — **this is where a format
   mismatch shows up.**

## Before Play Store

- **Rotate `android.keystore`.** It is committed to a public repo. Anyone can sign an APK as
  you, and Play Store identity is bound to that key permanently. Generate a new one, keep it
  out of git, enable Play App Signing.
- Package id is `app.gooqi.scribe` — deliberately different from the TWA's
  `app.vercel.goqii_transcriber_web.twa`, so both install side by side while testing.
- Data safety form: microphone + health data. Privacy policy required. Expect slower review.
- Reuse the DPDP work in `docs/compliance/`.

## What is NOT verified

I wrote and syntax-checked these files but **could not build or run them here** — no Android
SDK, and EAS builds need your Expo account. Specifically unverified:

- The Kotlin service compiles and the foreground type is accepted at runtime
- `expo-audio` recording options map correctly to Android AAC on your target SDK
- `FileSystem.readAsStringAsync` position/length behaviour on large files
- Whether your ASR provider accepts the M4A bytes

Pin exact package versions with `npx expo install --fix` after `npm install` — the versions
in `package.json` are the SDK 52 line and should be reconciled against whatever
`expo` resolves to.
