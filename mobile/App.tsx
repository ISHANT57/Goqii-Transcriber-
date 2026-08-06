import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useRef, useState } from "react";
import { BackHandler, Pressable, SafeAreaView, StyleSheet, Text, View } from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";

import { SESSION_ROUTE, WEB_ORIGIN } from "./src/config";
import { INJECTED_JS, type BridgeMessage } from "./src/injected";
import RecordingScreen from "./src/RecordingScreen";

/**
 * Shell app: the existing PWA in a WebView, plus one native capability.
 *
 * Everything the web app already does well — auth, patient list, review,
 * sign-off, history, analytics — stays in the WebView. Only audio capture is
 * native, because that is the single thing a TWA cannot do: Android suspends a
 * backgrounded WebView and kills MediaRecorder mid-consultation.
 *
 * The web app needs no changes. The bridge only reads the Supabase token that
 * is already in localStorage and watches the URL.
 */
export default function App() {
  const webRef = useRef<WebView>(null);
  const [token, setToken] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const canGoBack = useRef(false);

  const onMessage = useCallback((e: WebViewMessageEvent) => {
    let msg: BridgeMessage;
    try {
      msg = JSON.parse(e.nativeEvent.data) as BridgeMessage;
    } catch {
      return;
    }

    if (msg.type === "TOKEN") setToken(msg.token);
    if (msg.type === "ROUTE") {
      const match = SESSION_ROUTE.exec(msg.url);
      setSessionId(match ? match[1]! : null);
    }
  }, []);

  // Android hardware back should navigate the WebView, not close the app.
  const onAndroidBack = useCallback(() => {
    if (recording) return true; // never drop out of a live recording
    if (canGoBack.current) {
      webRef.current?.goBack();
      return true;
    }
    return false;
  }, [recording]);

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", onAndroidBack);
    return () => sub.remove();
  }, [onAndroidBack]);

  if (recording && sessionId) {
    return (
      <>
        <StatusBar style="light" />
        <RecordingScreen
          sessionId={sessionId}
          token={token}
          onDone={() => {
            setRecording(false);
            // Reload so the web app picks up the new audio_uploaded status and
            // starts polling for the transcript, exactly as it does on web.
            webRef.current?.reload();
          }}
          onCancel={() => setRecording(false)}
        />
      </>
    );
  }

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="light" />
      <WebView
        ref={webRef}
        source={{ uri: WEB_ORIGIN }}
        injectedJavaScript={INJECTED_JS}
        onMessage={onMessage}
        onNavigationStateChange={(nav) => {
          canGoBack.current = nav.canGoBack;
        }}
        // Microphone requests inside the WebView are never granted — recording
        // is native. This just stops a confusing double permission prompt.
        mediaCapturePermissionGrantType="deny"
        allowsBackForwardNavigationGestures
        domStorageEnabled
        javaScriptEnabled
        pullToRefreshEnabled
        setSupportMultipleWindows={false}
        style={styles.web}
      />

      {sessionId && (
        <View style={styles.bar}>
          <Pressable style={styles.cta} onPress={() => setRecording(true)}>
            <Text style={styles.ctaText}>● Record consultation</Text>
          </Pressable>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#0F172A" },
  web: { flex: 1 },
  bar: { padding: 12, backgroundColor: "#0F172A", borderTopWidth: 1, borderTopColor: "#1E293B" },
  cta: { backgroundColor: "#DC2626", paddingVertical: 14, borderRadius: 10, alignItems: "center" },
  ctaText: { color: "#fff", fontSize: 16, fontWeight: "600" },
});
