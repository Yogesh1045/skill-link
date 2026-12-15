/**
 * The whole phone app is the website, live.
 *
 * Expo Go opens a full-screen browser view pointed at the web dev server
 * (Vite, port 8080) on the same laptop that is serving this bundle. Vite
 * pushes every saved change straight into the page, so whatever is edited in
 * web-frontend/ shows up on the phone a moment later — same screens, same
 * actions, same data, because Vite also proxies /api and the live socket to
 * the backend.
 *
 * The address is worked out from where Expo loaded this bundle from, so there
 * is nothing to type. To point somewhere else, set `extra.webUrl` in app.json.
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import { View, Text, ActivityIndicator, BackHandler, Pressable, StatusBar } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import Constants from "expo-constants";
import * as Location from "expo-location";
import { colors } from "../theme";

const WEB_PORT = 8080;

/** The laptop that served this bundle is the one running the web dev server. */
export function webUrl() {
  const configured = Constants.expoConfig?.extra?.webUrl;
  if (configured) return configured.replace(/\/$/, "");
  const hostUri =
    Constants.expoConfig?.hostUri ??
    Constants.expoGoConfig?.debuggerHost ??
    Constants.manifest2?.extra?.expoGo?.debuggerHost ??
    "";
  const host = String(hostUri).split(":")[0];
  return host ? `http://${host}:${WEB_PORT}` : "";
}

/**
 * navigator.geolocation, answered by the phone's GPS.
 *
 * A page on plain http:// (which a LAN dev server is) is not a secure context,
 * so the browser view refuses it location outright — and without a location
 * the 3 km feed is empty. This replaces the page's geolocation with one that
 * asks the native side, which has a real permission prompt and real GPS.
 */
const GEO_BRIDGE = `
(function () {
  if (!window.ReactNativeWebView) return;
  var pending = {}, seq = 0;
  function ask(ok, err, watch) {
    var id = ++seq;
    pending[id] = { ok: ok, err: err, watch: !!watch };
    window.ReactNativeWebView.postMessage(JSON.stringify({ type: "geo", id: id }));
    return id;
  }
  window.__skilllinkGeo = function (id, result) {
    var p = pending[id];
    if (!p) return;
    if (!p.watch) delete pending[id];
    if (result.error) {
      if (p.err) p.err({ code: result.code || 2, message: result.error,
        PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 });
    } else if (p.ok) {
      p.ok({ coords: result.coords, timestamp: Date.now() });
    }
  };
  var geo = {
    getCurrentPosition: function (ok, err) { ask(ok, err, false); },
    watchPosition: function (ok, err) { return ask(ok, err, true); },
    clearWatch: function (id) { delete pending[id]; }
  };
  try { Object.defineProperty(navigator, "geolocation", { value: geo, configurable: true }); } catch (e) {}
  // Tells the site GPS works here even though the page is on plain http.
  window.__skilllinkNativeGps = true;
})();
true;
`;

export default function WebMirror() {
  const url = webUrl();
  const view = useRef(null);
  const canGoBack = useRef(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  // Android's back button walks back through the site, not out of the app.
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (canGoBack.current && view.current) {
        view.current.goBack();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, []);

  const answerGeo = useCallback(async (id) => {
    const reply = (result) =>
      view.current?.injectJavaScript(
        `window.__skilllinkGeo && window.__skilllinkGeo(${id}, ${JSON.stringify(result)}); true;`,
      );
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") return reply({ error: "Location permission denied.", code: 1 });
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      reply({
        coords: {
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy ?? 50,
          altitude: pos.coords.altitude ?? null,
          altitudeAccuracy: pos.coords.altitudeAccuracy ?? null,
          heading: pos.coords.heading ?? null,
          speed: pos.coords.speed ?? null,
        },
      });
    } catch (err) {
      reply({ error: String(err?.message ?? err), code: 2 });
    }
  }, []);

  const onMessage = useCallback(
    (event) => {
      let msg;
      try {
        msg = JSON.parse(event.nativeEvent.data);
      } catch {
        return;
      }
      if (msg?.type === "geo") answerGeo(msg.id);
    },
    [answerGeo],
  );

  const retry = () => {
    setFailed(null);
    setLoading(true);
    setReloadKey((n) => n + 1);
  };

  if (!url || failed) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.background, justifyContent: "center", padding: 24 }}>
        <Text style={{ color: "#fff", fontWeight: "700", fontSize: 18 }}>Can't reach the web app</Text>
        <Text style={{ color: "#9aa0ac", marginTop: 10, lineHeight: 21 }}>
          {failed ?? "Expo didn't say which laptop it came from."}
        </Text>
        <Text style={{ color: "#9aa0ac", marginTop: 10, lineHeight: 21 }}>
          Address: {url || "unknown"}{"\n\n"}
          On the laptop, run "npm run dev" in the project folder so the website is
          running on port {WEB_PORT}, and keep the phone on the same Wi-Fi.
        </Text>
        <Pressable
          onPress={retry}
          style={{ marginTop: 20, backgroundColor: colors.primary, padding: 14, borderRadius: 10, alignItems: "center" }}
        >
          <Text style={{ color: "#fff", fontWeight: "700" }}>Try again</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={["top", "bottom"]}>
      <StatusBar barStyle="light-content" />
      <WebView
        key={reloadKey}
        ref={view}
        source={{ uri: url }}
        injectedJavaScriptBeforeContentLoaded={GEO_BRIDGE}
        onMessage={onMessage}
        onNavigationStateChange={(nav) => (canGoBack.current = nav.canGoBack)}
        onLoadEnd={() => setLoading(false)}
        onError={(e) => setFailed(e?.nativeEvent?.description ?? "The page could not be reached.")}
        domStorageEnabled
        javaScriptEnabled
        geolocationEnabled
        allowsInlineMediaPlayback
        allowsBackForwardNavigationGestures
        originWhitelist={["*"]}
        pullToRefreshEnabled
        setSupportMultipleWindows={false}
        style={{ flex: 1, backgroundColor: colors.background }}
      />
      {loading ? (
        <View
          style={{
            position: "absolute", left: 0, right: 0, top: 0, bottom: 0,
            alignItems: "center", justifyContent: "center", backgroundColor: colors.background,
          }}
        >
          <ActivityIndicator color={colors.primary} />
          <Text style={{ color: "#9aa0ac", marginTop: 12 }}>Loading SKILL LINK…</Text>
          <Text style={{ color: "#9aa0ac", marginTop: 4, fontSize: 12 }}>{url}</Text>
        </View>
      ) : null}
    </SafeAreaView>
  );
}
