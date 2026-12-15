/**
 * The web app, inside the phone app.
 *
 * Expo Go runs React Native, not a browser, so it cannot render the website in
 * the way the other screens are rendered — but it can host a real browser view
 * and point it at the same server everything else talks to. That is what this
 * is: the actual web app, the actual data, on the phone.
 *
 * It reuses the origin the app already proved on the Connect screen, so there
 * is no second address to configure and no way for the two halves to drift
 * apart. For this to show anything, that origin has to be serving the built
 * site as well as the API — `npm run serve` at the repository root does both
 * from one port.
 */
import React, { useRef, useState } from "react";
import { View, Text, ActivityIndicator, Platform } from "react-native";
import { WebView } from "react-native-webview";
import { getOrigin, getToken } from "../api";
import { Button, Card } from "../ui";
import { colors, spacing } from "../theme";

/**
 * Hands the website the session this app already holds.
 *
 * Without this the WebView opens a signed-out site and asks the person to log
 * in a second time on a device they are already logged in on. The token is
 * written into the same localStorage key the web app reads
 * (`skilllink.token`), before any of its own scripts run.
 */
const injectSession = (token) => `
  (function () {
    try {
      ${token ? `window.localStorage.setItem("skilllink.token", ${JSON.stringify(token)});` : ""}
    } catch (e) {}
    true;
  })();
`;

export default function WebApp() {
  const origin = getOrigin();
  const token = getToken();
  const webview = useRef(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  if (!origin) {
    return (
      <View style={{ flex: 1, padding: spacing.lg, justifyContent: "center" }}>
        <Card>
          <Text style={{ color: colors.text, fontWeight: "700", fontSize: 16 }}>
            No server yet
          </Text>
          <Text style={{ color: colors.textMuted, marginTop: 8, lineHeight: 20 }}>
            Connect to the SKILL LINK server first — the web app is served from the
            same address.
          </Text>
        </Card>
      </View>
    );
  }

  const retry = () => {
    setFailed(null);
    setLoading(true);
    setReloadKey((n) => n + 1);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {failed ? (
        <View style={{ flex: 1, padding: spacing.lg, justifyContent: "center" }}>
          <Card>
            <Text style={{ color: colors.text, fontWeight: "700", fontSize: 16 }}>
              Couldn't load the web app
            </Text>
            <Text style={{ color: colors.textMuted, marginTop: 8, lineHeight: 20 }}>
              {failed}
            </Text>
            <Text style={{ color: colors.textMuted, marginTop: 12, lineHeight: 20 }}>
              The address is {origin}. The server has to be serving the built site as
              well as the API — run `npm run serve` at the repository root, which
              builds the web app and serves both from one port.
            </Text>
            <View style={{ marginTop: spacing.md }}>
              <Button title="Try again" onPress={retry} />
            </View>
          </Card>
        </View>
      ) : (
        <>
          <WebView
            key={reloadKey}
            ref={webview}
            source={{ uri: origin }}
            injectedJavaScriptBeforeContentLoaded={injectSession(token)}
            onLoadEnd={() => setLoading(false)}
            onError={(event) =>
              setFailed(event?.nativeEvent?.description ?? "The page could not be reached.")
            }
            onHttpError={(event) =>
              setFailed(`The server answered ${event?.nativeEvent?.statusCode ?? "an error"}.`)
            }
            // The site stores its session in localStorage; without this it is
            // thrown away every time the tab is left.
            domStorageEnabled
            javaScriptEnabled
            // Geolocation: the 3 km rule is the whole product, so the page has
            // to be able to ask. Android needs this said explicitly.
            geolocationEnabled
            allowsInlineMediaPlayback
            originWhitelist={["*"]}
            // A pull-to-refresh that people expect from a page inside an app.
            pullToRefreshEnabled
            startInLoadingState={false}
            style={{ flex: 1, backgroundColor: colors.bg }}
          />

          {loading ? (
            <View
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                top: 0,
                bottom: 0,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: colors.bg,
              }}
            >
              <ActivityIndicator color={colors.primary} />
              <Text style={{ color: colors.textMuted, marginTop: 12 }}>
                Loading the web app…
              </Text>
              <Text style={{ color: colors.textMuted, marginTop: 4, fontSize: 12 }}>
                {origin}
              </Text>
            </View>
          ) : null}
        </>
      )}
    </View>
  );
}
