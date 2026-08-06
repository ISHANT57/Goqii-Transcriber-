import { useAudioRecorder, AudioModule, setAudioModeAsync } from "expo-audio";
import * as FileSystem from "expo-file-system";
import { useKeepAwake } from "expo-keep-awake";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from "react-native";

import { startMicService, stopMicService } from "../modules/mic-service";
import { RECORDING_OPTIONS } from "./config";
import { uploadRecording } from "./upload";

type Props = {
  sessionId: string;
  token: string | null;
  onDone: () => void;
  onCancel: () => void;
};

type Phase = "idle" | "recording" | "uploading" | "error";

function hhmmss(totalSec: number): string {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function RecordingScreen({ sessionId, token, onDone, onCancel }: Props) {
  const recorder = useAudioRecorder(RECORDING_OPTIONS as never);
  const [phase, setPhase] = useState<Phase>("idle");
  const [seconds, setSeconds] = useState(0);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const startedAt = useRef<number>(0);

  // Screen-on is a belt-and-braces measure. The foreground service is what
  // actually keeps capture alive when the screen goes off anyway.
  useKeepAwake();

  useEffect(() => {
    if (phase !== "recording") return;
    const t = setInterval(() => setSeconds(Math.floor((Date.now() - startedAt.current) / 1000)), 1000);
    return () => clearInterval(t);
  }, [phase]);

  const start = useCallback(async () => {
    try {
      const perm = await AudioModule.requestRecordingPermissionsAsync();
      if (!perm.granted) {
        Alert.alert("Microphone required", "Recording a consultation needs microphone access.");
        return;
      }

      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });

      // Order matters: claim the foreground service BEFORE the recorder starts,
      // so the microphone claim is already held if the app is backgrounded
      // immediately after tapping record.
      startMicService();

      await recorder.prepareToRecordAsync();
      recorder.record();

      startedAt.current = Date.now();
      setSeconds(0);
      setPhase("recording");
    } catch (err) {
      stopMicService();
      setError(err instanceof Error ? err.message : String(err));
      setPhase("error");
    }
  }, [recorder]);

  const stopAndUpload = useCallback(async () => {
    const durationMs = Date.now() - startedAt.current;
    try {
      await recorder.stop();
      stopMicService();

      const uri = recorder.uri;
      if (!uri) throw new Error("Recorder produced no file");
      if (!token) throw new Error("Not signed in — open the app and sign in, then retry");

      setPhase("uploading");
      await uploadRecording(sessionId, token, uri, durationMs, (done, total) =>
        setProgress({ done, total }),
      );

      await FileSystem.deleteAsync(uri, { idempotent: true });
      onDone();
    } catch (err) {
      // The file stays on disk on failure — that IS the crash-safety story.
      setError(err instanceof Error ? err.message : String(err));
      setPhase("error");
    }
  }, [recorder, sessionId, token, onDone]);

  if (phase === "uploading") {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#fff" />
        <Text style={styles.status}>
          Uploading{progress ? ` ${progress.done}/${progress.total}` : ""}…
        </Text>
        <Text style={styles.hint}>Keep the app open until this finishes.</Text>
      </View>
    );
  }

  if (phase === "error") {
    return (
      <View style={styles.center}>
        <Text style={styles.errorTitle}>Something went wrong</Text>
        <Text style={styles.hint}>{error}</Text>
        <Text style={[styles.hint, { marginTop: 12 }]}>
          The recording is still on this device and can be retried.
        </Text>
        <Pressable style={styles.secondary} onPress={stopAndUpload}>
          <Text style={styles.secondaryText}>Retry upload</Text>
        </Pressable>
        <Pressable style={styles.link} onPress={onCancel}>
          <Text style={styles.linkText}>Back</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.center}>
      <Text style={styles.timer}>{hhmmss(seconds)}</Text>
      <Text style={styles.hint}>
        {phase === "recording"
          ? "Recording continues if the screen locks."
          : "Native recording — survives screen lock and app switching."}
      </Text>

      {phase === "idle" ? (
        <>
          <Pressable style={styles.record} onPress={start}>
            <Text style={styles.recordText}>Start recording</Text>
          </Pressable>
          <Pressable style={styles.link} onPress={onCancel}>
            <Text style={styles.linkText}>Cancel</Text>
          </Pressable>
        </>
      ) : (
        <Pressable style={styles.stop} onPress={stopAndUpload}>
          <Text style={styles.recordText}>Stop &amp; upload</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#0F172A", padding: 24 },
  timer: { color: "#fff", fontSize: 64, fontVariant: ["tabular-nums"], marginBottom: 8 },
  status: { color: "#fff", fontSize: 18, marginTop: 16 },
  hint: { color: "#94A3B8", fontSize: 14, textAlign: "center", marginBottom: 32 },
  errorTitle: { color: "#F87171", fontSize: 20, marginBottom: 8 },
  record: { backgroundColor: "#DC2626", paddingVertical: 18, paddingHorizontal: 48, borderRadius: 999 },
  stop: { backgroundColor: "#1E293B", paddingVertical: 18, paddingHorizontal: 48, borderRadius: 999, borderWidth: 1, borderColor: "#475569" },
  recordText: { color: "#fff", fontSize: 18, fontWeight: "600" },
  secondary: { marginTop: 20, backgroundColor: "#1E293B", paddingVertical: 14, paddingHorizontal: 32, borderRadius: 8 },
  secondaryText: { color: "#fff", fontSize: 16 },
  link: { marginTop: 20 },
  linkText: { color: "#94A3B8", fontSize: 15 },
});
