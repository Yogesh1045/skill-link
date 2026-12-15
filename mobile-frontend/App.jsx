import React, { useState } from "react";
import { View, Text, Pressable, StatusBar, ActivityIndicator } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { Provider, useStore } from "./src/store";
import Connect from "./src/screens/Connect";
import Auth from "./src/screens/Auth";
import Feed, { PostTask } from "./src/screens/Feed";
import MyTasks from "./src/screens/MyTasks";
import TaskDetail from "./src/screens/TaskDetail";
import { Conversations, Thread } from "./src/screens/Chat";
import Me, { Profile } from "./src/screens/Me";
import Freelancers from "./src/screens/Freelancers";
import Wallet from "./src/screens/Wallet";
import Settings from "./src/screens/Settings";
import WebApp from "./src/screens/WebApp";
import WebMirror from "./src/screens/WebMirror";
import Constants from "expo-constants";
import { colors, spacing } from "./src/theme";

/**
 * SKILL LINK for Expo Go.
 *
 * Navigation is a small hand-rolled stack rather than a library: the app has
 * five tabs and a handful of pushed screens, and keeping the dependency list
 * short is what makes "scan the QR code and it just runs" reliable.
 *
 * Wallet and Settings are pushed from the "You" tab rather than given tabs of
 * their own — six tabs on a phone is a row of unreadable icons, and both are
 * places you visit deliberately rather than switch between.
 */

const TABS = [
  { key: "feed", label: "Nearby", icon: "◎" },
  { key: "tasks", label: "My tasks", icon: "▤" },
  { key: "people", label: "People", icon: "◐" },
  { key: "chat", label: "Messages", icon: "✉" },
  { key: "web", label: "Web app", icon: "◈" },
  { key: "me", label: "You", icon: "◍" },
];

function Shell() {
  const { booting, connected, step, unreadMessages } = useStore();
  const [tab, setTab] = useState("feed");
  // A single pushed screen at a time: { name, id }
  const [pushed, setPushed] = useState(null);

  if (booting) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background, alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (!connected) return <Connect />;
  if (step !== "ready") return <Auth />;

  const openTask = (id) => setPushed({ name: "task", id });
  const openChat = (id) => setPushed({ name: "thread", id });
  const openProfile = (id) => setPushed({ name: "profile", id });
  const back = () => setPushed(null);

  if (pushed?.name === "task") {
    return (
      <TaskDetail
        taskId={pushed.id}
        onBack={back}
        onOpenChat={openChat}
        onOpenProfile={openProfile}
      />
    );
  }
  if (pushed?.name === "thread") {
    return <Thread conversationId={pushed.id} onBack={back} onOpenTask={openTask} />;
  }
  if (pushed?.name === "profile") {
    return <Profile userId={pushed.id} onBack={back} />;
  }
  if (pushed?.name === "post") {
    return (
      <PostTask
        onCancel={back}
        onDone={(taskId) => setPushed({ name: "task", id: taskId })}
      />
    );
  }
  if (pushed?.name === "wallet") return <Wallet onBack={back} onOpenTask={openTask} />;
  if (pushed?.name === "settings") return <Settings onBack={back} />;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={{ flex: 1 }}>
        {tab === "feed" && (
          <Feed onOpenTask={openTask} onPostTask={() => setPushed({ name: "post" })} />
        )}
        {tab === "tasks" && <MyTasks onOpenTask={openTask} />}
        {tab === "people" && (
          <Freelancers onOpenProfile={openProfile} onOpenChat={openChat} />
        )}
        {tab === "chat" && <Conversations onOpen={openChat} />}
        {/* The website itself, in a WebView, against the same server. */}
        {tab === "web" && <WebApp />}
        {tab === "me" && (
          <Me
            onOpenProfile={openProfile}
            onOpenWallet={() => setPushed({ name: "wallet" })}
            onOpenSettings={() => setPushed({ name: "settings" })}
          />
        )}
      </View>

      {/* Tab bar */}
      <View
        style={{
          flexDirection: "row",
          borderTopWidth: 1,
          borderTopColor: colors.border,
          backgroundColor: colors.surface1,
          paddingBottom: spacing.xs,
        }}
      >
        {TABS.map((item) => {
          const active = tab === item.key;
          const badge = item.key === "chat" ? unreadMessages : 0;
          return (
            <Pressable
              key={item.key}
              onPress={() => setTab(item.key)}
              style={{ flex: 1, alignItems: "center", paddingVertical: spacing.md }}
            >
              <View>
                <Text style={{ fontSize: 18, color: active ? colors.primary : colors.textFaint }}>
                  {item.icon}
                </Text>
                {badge > 0 ? (
                  <View
                    style={{
                      position: "absolute", top: -4, right: -10, minWidth: 16, height: 16,
                      borderRadius: 8, paddingHorizontal: 4, backgroundColor: colors.primary,
                      alignItems: "center", justifyContent: "center",
                    }}
                  >
                    <Text style={{ color: colors.onPrimary, fontSize: 9, fontWeight: "800" }}>{badge}</Text>
                  </View>
                ) : null}
              </View>
              <Text
                style={{
                  fontSize: 11,
                  marginTop: 3,
                  fontWeight: active ? "700" : "500",
                  color: active ? colors.primary : colors.textFaint,
                }}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/**
 * "web" (the default): the phone shows the website itself, live from the
 * laptop's dev server, so every change to web-frontend/ appears here too.
 * "native": the separate React Native screens above.
 * Switch with `extra.mode` in app.json.
 */
const MODE = Constants.expoConfig?.extra?.mode ?? "web";

export default function App() {
  if (MODE !== "native") {
    return (
      <SafeAreaProvider>
        <WebMirror />
      </SafeAreaProvider>
    );
  }
  return (
    <SafeAreaProvider>
      <StatusBar barStyle="light-content" backgroundColor={colors.background} />
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={["top", "bottom"]}>
        <Provider>
          <Shell />
        </Provider>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
