/**
 * One context holding the session and everything the phone has loaded.
 *
 * It mirrors the web app's AuthStore + AppStore: initial load over HTTP, then a
 * socket that pushes changes, so a milestone approved in a browser redraws here
 * within the same second.
 */
import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from "react";
import { Alert } from "react-native";
import * as Location from "expo-location";
import { api, loadSession, setToken, setHost, getToken, probe, guessHost } from "./api";
import { connectSocket, disconnectSocket, on } from "./socket";

const Ctx = createContext(null);

/** Where an account sits in the funnel — same rules as the web app. */
export function stepFor(account) {
  if (!account) return "phone";
  if (account.banned) return "banned";
  if (!account.role) return "role";
  if (account.isAdmin) return "ready";
  const status = account.verification?.status ?? "not_required";
  if (account.role === "poster" || status === "not_required" || status === "approved") return "ready";
  if (status === "pending") return "pending";
  if (status === "rejected") return "rejected";
  return "details";
}

export function Provider({ children }) {
  const [booting, setBooting] = useState(true);
  const [connected, setConnected] = useState(false);
  const [account, setAccount] = useState(null);
  const [step, setStep] = useState("phone");

  const [feed, setFeed] = useState([]);
  const [needsLocation, setNeedsLocation] = useState(false);
  const [myTasks, setMyTasks] = useState([]);
  const [assignedTasks, setAssignedTasks] = useState([]);
  const [conversations, setConversations] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [nearbyPeople, setNearbyPeople] = useState([]);
  const [teams, setTeams] = useState([]);
  const [listingFee, setListingFee] = useState(499);
  const [radiusKm, setRadiusKm] = useState(3);
  const [wallet, setWallet] = useState({ balance: 0, finesOwed: 0, transactions: [] });

  const adopt = useCallback((next) => {
    setAccount(next);
    setStep(stepFor(next));
  }, []);

  /* ---- Boot: find the server, then resume the session ---- */

  useEffect(() => {
    (async () => {
      const session = await loadSession();

      // A remembered address wins; otherwise try the machine that served the
      // Expo bundle, which is almost always the same laptop.
      let host = session.origin;
      if (!host) {
        const guess = guessHost();
        if (guess && (await probe(guess)).ok) {
          host = guess;
          await setHost(guess);
        }
      }

      if (!host) { setBooting(false); return; }

      const reachable = await probe(host);
      setConnected(reachable.ok);
      if (!reachable.ok) { setBooting(false); return; }

      if (session.token) {
        try {
          const { user } = await api.auth.me();
          adopt(user);
        } catch {
          await setToken(null);
        }
      }
      setBooting(false);
    })();
  }, [adopt]);

  /* ---- Loaders ---- */

  const refreshFeed = useCallback(async () => {
    try {
      const result = await api.tasks.feed();
      setFeed(result.tasks);
      setNeedsLocation(result.needsLocation);
    } catch { /* keep what's on screen */ }
  }, []);

  const refreshTasks = useCallback(async () => {
    try {
      const [mine, assigned] = await Promise.all([api.tasks.mine(), api.tasks.assigned()]);
      setMyTasks(mine.tasks);
      setAssignedTasks(assigned.tasks);
    } catch { /* keep what's on screen */ }
  }, []);

  const refreshChat = useCallback(async () => {
    try { setConversations((await api.chat.conversations()).conversations); } catch {}
  }, []);

  const refreshNotifications = useCallback(async () => {
    try { setNotifications((await api.users.notifications()).notifications); } catch {}
  }, []);

  const refreshWallet = useCallback(async () => {
    try { setWallet(await api.users.wallet()); } catch {}
  }, []);

  const refreshNearby = useCallback(async () => {
    try {
      const result = await api.users.nearby();
      setNearbyPeople(result.users);
      // The server owns the radius, so the phone never hard-codes "3 km".
      if (result.radius) setRadiusKm(result.radius);
    } catch {}
  }, []);

  const refreshTeams = useCallback(async () => {
    try {
      const result = await api.users.teams();
      setTeams(result.teams);
      if (result.listingFee) setListingFee(result.listingFee);
    } catch {}
  }, []);

  const refreshAll = useCallback(async () => {
    await Promise.all([
      refreshFeed(), refreshTasks(), refreshChat(),
      refreshNotifications(), refreshWallet(), refreshNearby(), refreshTeams(),
    ]);
  }, [refreshFeed, refreshTasks, refreshChat, refreshNotifications, refreshWallet, refreshNearby, refreshTeams]);

  /* ---- Socket ---- */

  const timers = useRef({});
  const debounce = useCallback((key, fn, ms = 300) => {
    clearTimeout(timers.current[key]);
    timers.current[key] = setTimeout(fn, ms);
  }, []);

  useEffect(() => {
    if (step !== "ready" && step !== "pending") return;
    const token = getToken();
    if (!token) return;

    connectSocket(token);
    refreshAll();

    const offs = [
      on("task:update", () => debounce("tasks", refreshTasks)),
      on("task:new", () => debounce("feed", refreshFeed, 500)),
      on("task:removed", () => debounce("feed", refreshFeed, 500)),
      on("application:new", () => debounce("tasks", refreshTasks)),
      /**
       * The applicant's side of a poster's decision. Silently refreshing a list
       * leaves someone who applied with no idea whether they were turned down,
       * beaten to it, or still waiting — so the reason the server sends is put
       * in front of them.
       */
      on("application:update", (payload) => {
        debounce("tasks", refreshTasks);
        debounce("notif", refreshNotifications, 400);

        const task = payload?.taskTitle ? `"${payload.taskTitle}"` : "That task";

        if (payload?.reason === "declined") {
          Alert.alert("Application declined", `${task} went another way.\n\nYour other applications aren't affected.`);
        } else if (payload?.reason === "assigned_elsewhere") {
          Alert.alert("Already assigned", `${task} has been assigned to someone else.`);
        }
      }),
      on("conversation:new", () => debounce("chat", refreshChat)),
      on("message:new", () => {
        debounce("chat", refreshChat, 150);
        debounce("notif", refreshNotifications, 500);
      }),
      on("user:update", () => { debounce("wallet", refreshWallet, 400); debounce("notif", refreshNotifications, 400); }),
      // The admin approving this account moves the waiting screen along by itself.
      on("verification:decided", ({ user }) => adopt(user)),
      on("account:banned", () => setStep("banned")),
      on("connect", () => debounce("all", refreshAll, 400)),
    ];

    return () => {
      offs.forEach((off) => off && off());
      disconnectSocket();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, account?.id]);

  /* ---- Auth actions ---- */

  const connect = useCallback(async (address) => {
    const normalised = address.startsWith("http") ? address : `http://${address}`;
    const result = await probe(normalised);
    if (!result.ok) return false;
    await setHost(normalised);
    setConnected(true);
    return true;
  }, []);

  const finishLogin = useCallback(async (token, user) => {
    await setToken(token);
    adopt(user);
  }, [adopt]);

  const logout = useCallback(async () => {
    try { await api.auth.logout(); } catch {}
    disconnectSocket();
    await setToken(null);
    setAccount(null);
    setStep("phone");
    setFeed([]); setMyTasks([]); setAssignedTasks([]); setConversations([]);
  }, []);

  const refreshAccount = useCallback(async () => {
    try { adopt((await api.auth.me()).user); } catch {}
  }, [adopt]);

  /**
   * Real GPS, which is the phone's advantage over a browser on a LAN address.
   * Only the blurred point ever comes back out of the server.
   */
  const shareLocation = useCallback(async () => {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (permission.status !== "granted") {
      return { ok: false, message: "Location permission is needed to see work within 3 km of you." };
    }
    try {
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const { user } = await api.auth.setLocation({
        lat: position.coords.latitude,
        lng: position.coords.longitude,
      });
      adopt(user);
      await refreshAll();
      return { ok: true, message: "" };
    } catch (err) {
      return { ok: false, message: err?.message ?? "Couldn't get a location fix." };
    }
  }, [adopt, refreshAll]);

  const value = {
    booting, connected, account, step, setStep,
    feed, needsLocation, myTasks, assignedTasks, conversations, notifications,
    nearbyPeople, teams, listingFee, radiusKm, wallet,
    unreadMessages: conversations.reduce((sum, c) => sum + (c.unread ?? 0), 0),
    unreadNotifications: notifications.filter((n) => !n.read).length,
    connect, finishLogin, logout, refreshAccount, adopt, shareLocation,
    refreshAll, refreshFeed, refreshTasks, refreshChat, refreshWallet,
    refreshNearby, refreshTeams, refreshNotifications,
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useStore must be used inside <Provider>");
  return ctx;
}
