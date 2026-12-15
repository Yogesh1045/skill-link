import {
  createContext, useContext, useState, useEffect, useCallback, useMemo, useRef, type ReactNode,
} from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { on } from "@/lib/socket";
import { useAuth } from "@/auth/AuthStore";
import type {
  AppNotification, Conversation, PublicUser, Task, Team, WalletTransaction,
} from "@/lib/types";

/**
 * Everything the signed-in user can see, kept in sync with the server.
 *
 * Two things keep this honest: an initial load over HTTP, and a socket that
 * pushes changes as they happen. A milestone approved on someone's phone lands
 * in this store — and therefore on screen — without a refresh.
 */

interface AppContextValue {
  // Data
  feed: Task[];
  myTasks: Task[];
  assignedTasks: Task[];
  appliedTasks: Task[];
  conversations: Conversation[];
  notifications: AppNotification[];
  nearbyPeople: PublicUser[];
  teams: Team[];
  wallet: { balance: number; finesOwed: number; transactions: WalletTransaction[] };

  loading: boolean;
  needsLocation: boolean;
  radiusKm: number;
  /** Distance to the closest task that fell outside the radius, when the feed is empty. */
  nearestKm: number | null;
  /** How many of the viewer's own open tasks the feed deliberately hid. */
  ownOpenCount: number;

  // Derived
  unreadMessages: number;
  unreadNotifications: number;
  stats: { activeTasks: number; applications: number; unreadMessages: number; views: number };

  // Actions
  refreshAll: () => Promise<void>;
  refreshFeed: () => Promise<void>;
  refreshMyTasks: () => Promise<void>;
  refreshConversations: () => Promise<void>;
  refreshWallet: () => Promise<void>;
  refreshTeams: () => Promise<void>;
  refreshNearby: () => Promise<void>;
  markNotificationsRead: () => Promise<void>;
  /** Drops a freshly-changed task into every list that already holds it. */
  patchTask: (task: Task) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

const emptyWallet = { balance: 0, finesOwed: 0, transactions: [] as WalletTransaction[] };

export function AppProvider({ children }: { children: ReactNode }) {
  const { account, isAuthenticated } = useAuth();

  const [feed, setFeed] = useState<Task[]>([]);
  const [myTasks, setMyTasks] = useState<Task[]>([]);
  const [assignedTasks, setAssignedTasks] = useState<Task[]>([]);
  const [appliedTasks, setAppliedTasks] = useState<Task[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [nearbyPeople, setNearbyPeople] = useState<PublicUser[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [wallet, setWallet] = useState(emptyWallet);
  const [needsLocation, setNeedsLocation] = useState(false);
  const [radiusKm, setRadiusKm] = useState(3);
  // Only set when the feed came back empty — they explain why it did.
  const [nearestKm, setNearestKm] = useState<number | null>(null);
  const [ownOpenCount, setOwnOpenCount] = useState(0);
  const [loading, setLoading] = useState(true);

  /* ---------------------------------------------------------------- */
  /* Loaders                                                           */
  /* ---------------------------------------------------------------- */

  const refreshFeed = useCallback(async () => {
    try {
      const result = await api.tasks.feed();
      setFeed(result.tasks);
      setNeedsLocation(result.needsLocation);
      setRadiusKm(result.radius);
      setNearestKm(result.nearestKm ?? null);
      setOwnOpenCount(result.ownOpenCount ?? 0);
    } catch { /* the previous feed stays on screen rather than blanking */ }
  }, []);

  const refreshMyTasks = useCallback(async () => {
    try {
      const [mine, assigned, applied] = await Promise.all([
        api.tasks.mine(), api.tasks.assigned(), api.tasks.applied(),
      ]);
      setMyTasks(mine.tasks);
      setAssignedTasks(assigned.tasks);
      setAppliedTasks(applied.tasks);
    } catch { /* keep what we have */ }
  }, []);

  const refreshConversations = useCallback(async () => {
    try {
      const { conversations: next } = await api.chat.conversations();
      setConversations(next);
    } catch { /* keep what we have */ }
  }, []);

  const refreshNotifications = useCallback(async () => {
    try {
      const { notifications: next } = await api.users.notifications();
      setNotifications(next);
    } catch { /* keep what we have */ }
  }, []);

  const refreshWallet = useCallback(async () => {
    try { setWallet(await api.users.wallet()); } catch { /* keep what we have */ }
  }, []);

  const refreshNearby = useCallback(async () => {
    try {
      const { users } = await api.users.nearby();
      setNearbyPeople(users);
    } catch { /* keep what we have */ }
  }, []);

  const refreshTeams = useCallback(async () => {
    try {
      const { teams: next } = await api.users.teams();
      setTeams(next);
    } catch { /* keep what we have */ }
  }, []);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    await Promise.all([
      refreshFeed(), refreshMyTasks(), refreshConversations(),
      refreshNotifications(), refreshWallet(), refreshNearby(), refreshTeams(),
    ]);
    setLoading(false);
  }, [refreshFeed, refreshMyTasks, refreshConversations, refreshNotifications, refreshWallet, refreshNearby, refreshTeams]);

  useEffect(() => {
    if (!isAuthenticated) {
      setLoading(false);
      return;
    }
    refreshAll();
  }, [isAuthenticated, refreshAll]);

  /* ---------------------------------------------------------------- */
  /* Live updates                                                      */
  /* ---------------------------------------------------------------- */

  const patchTask = useCallback((task: Task) => {
    const swap = (list: Task[]) => {
      const index = list.findIndex((t) => t.id === task.id);
      if (index === -1) return list;
      const next = [...list];
      next[index] = task;
      return next;
    };
    setFeed(swap);
    setMyTasks(swap);
    setAssignedTasks(swap);
    setAppliedTasks(swap);
  }, []);

  // Refreshes triggered by sockets are debounced: a burst of events during a
  // busy moment should cost one round-trip, not ten.
  const timers = useRef<Record<string, number>>({});
  const debounce = useCallback((key: string, fn: () => void, ms = 250) => {
    window.clearTimeout(timers.current[key]);
    timers.current[key] = window.setTimeout(fn, ms);
  }, []);

  useEffect(() => {
    if (!isAuthenticated) return;

    const offs = [
      on<Task>("task:update", (task) => {
        patchTask(task);
        debounce("mine", refreshMyTasks);
      }),

      // Somebody posted nearby. The server decides whether it's really within
      // 3 km of us, so we just re-ask for the feed.
      on("task:new", () => debounce("feed", refreshFeed, 400)),
      on("task:removed", () => debounce("feed", refreshFeed, 400)),

      on<{ application: { user?: PublicUser } }>("application:new", (payload) => {
        debounce("mine", refreshMyTasks);
        const who = payload?.application?.user?.name;
        if (who) toast.info(`${who} applied to your task`);
      }),
      /**
       * The applicant's side of a poster's decision.
       *
       * Refreshing the list quietly is not enough: somebody who applied and
       * then watched nothing happen has no idea whether they were turned down,
       * beaten to it, or simply still waiting. The server says which it was, so
       * say it.
       */
      on<{ reason?: string; taskTitle?: string }>("application:update", (payload) => {
        debounce("mine", refreshMyTasks);
        debounce("feed", refreshFeed, 400);
        debounce("notif", refreshNotifications, 400);

        const task = payload?.taskTitle ? `"${payload.taskTitle}"` : "That task";

        if (payload?.reason === "declined") {
          toast.error("Application declined", {
            description: `${task} went another way. Your other applications aren't affected.`,
          });
        } else if (payload?.reason === "assigned_elsewhere") {
          toast.info("Already assigned", {
            description: `${task} has been assigned to someone else.`,
          });
        }
      }),

      on("conversation:new", () => debounce("chat", refreshConversations)),
      on("message:new", () => {
        debounce("chat", refreshConversations, 150);
        debounce("notif", refreshNotifications, 400);
      }),

      on("user:update", () => {
        debounce("wallet", refreshWallet, 400);
        debounce("notif", refreshNotifications, 400);
      }),

      on("presence:moved", () => debounce("nearby", refreshNearby, 800)),
    ];

    // A reconnect means we were offline for a moment and may have missed
    // events — reload everything rather than trusting a stale screen.
    const offConnect = on("connect", () => debounce("all", refreshAll, 300));

    return () => {
      offs.forEach((off) => off());
      offConnect();
      Object.values(timers.current).forEach((t) => window.clearTimeout(t));
    };
  }, [
    isAuthenticated, patchTask, debounce, refreshAll, refreshFeed, refreshMyTasks,
    refreshConversations, refreshNotifications, refreshWallet, refreshNearby,
  ]);

  const markNotificationsRead = useCallback(async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    try { await api.users.markNotificationsRead(); } catch { /* optimistic is fine here */ }
  }, []);

  /* ---------------------------------------------------------------- */
  /* Derived                                                           */
  /* ---------------------------------------------------------------- */

  const unreadMessages = useMemo(
    () => conversations.reduce((sum, c) => sum + (c.unread ?? 0), 0),
    [conversations],
  );

  const unreadNotifications = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications],
  );

  const stats = useMemo(() => {
    const active = [...myTasks, ...assignedTasks].filter((t) =>
      ["open", "assigned", "in_progress", "awaiting_payment"].includes(t.status),
    );
    return {
      activeTasks: active.length,
      applications: myTasks.reduce((sum, t) => sum + (t.applicationCount ?? 0), 0),
      unreadMessages,
      views: myTasks.reduce((sum, t) => sum + (t.views ?? 0), 0),
    };
  }, [myTasks, assignedTasks, unreadMessages]);

  const value: AppContextValue = {
    feed, myTasks, assignedTasks, appliedTasks, conversations, notifications,
    nearbyPeople, teams, wallet, loading, needsLocation, radiusKm, nearestKm, ownOpenCount,
    unreadMessages, unreadNotifications, stats,
    refreshAll, refreshFeed, refreshMyTasks, refreshConversations,
    refreshWallet, refreshTeams, refreshNearby, markNotificationsRead, patchTask,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used within an <AppProvider>");
  return ctx;
}
