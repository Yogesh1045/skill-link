import { useState, type ReactNode } from "react";
import { useNavigate, Link } from "react-router-dom";
import { Search, Bell, Plus, Check, MapPin, WifiOff } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/AppSidebar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useApp } from "@/store/AppStore";
import { useAuth } from "@/auth/AuthStore";
import { timeAgo } from "@/components/common";
import { toast } from "sonner";

function Topbar() {
  const navigate = useNavigate();
  const { notifications, unreadNotifications, unreadMessages, markNotificationsRead } = useApp();
  const [query, setQuery] = useState("");

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    navigate(q ? `/browse?q=${encodeURIComponent(q)}` : "/browse");
    setQuery("");
  };

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-border bg-background/70 px-4 backdrop-blur-xl">
      <SidebarTrigger className="shrink-0 rounded-lg text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground" />

      <form onSubmit={handleSearch} className="relative max-w-md flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search tasks, skills, people…"
          aria-label="Search tasks"
          className="h-10 rounded-xl border-border bg-surface-1/60 pl-9 transition-all focus-visible:border-primary/50 focus-visible:bg-surface-1"
        />
      </form>

      <div className="ml-auto flex items-center gap-2">
        <DropdownMenu onOpenChange={(open) => open && unreadNotifications > 0 && markNotificationsRead()}>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="relative" aria-label="Notifications">
              <Bell className="h-5 w-5" />
              <AnimatePresence>
                {unreadNotifications > 0 && (
                  <motion.span
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    exit={{ scale: 0 }}
                    className="absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[9px] font-bold text-primary-foreground"
                  >
                    {Math.min(unreadNotifications, 9)}
                  </motion.span>
                )}
              </AnimatePresence>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-80 rounded-xl border-border bg-popover p-0">
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <p className="font-display text-sm font-bold">Notifications</p>
              <button
                onClick={() => { markNotificationsRead(); toast.success("All notifications marked as read"); }}
                className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
              >
                <Check className="h-3 w-3" /> Mark all read
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto">
              {notifications.length === 0 && (
                <p className="px-4 py-8 text-center text-sm text-muted-foreground">Nothing yet.</p>
              )}
              {notifications.slice(0, 10).map((n, i) => (
                <motion.button
                  key={n.id}
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: i * 0.035 }}
                  onClick={() => {
                    if (n.conversationId) navigate(`/messages/${n.conversationId}`);
                    else if (n.taskId) navigate(`/task/${n.taskId}`);
                  }}
                  className="block w-full border-b border-border/60 px-4 py-3 text-left transition-colors last:border-0 hover:bg-surface-2"
                >
                  <p className="text-sm font-medium text-foreground">{n.title}</p>
                  <p className="truncate text-xs text-muted-foreground">{n.body}</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground/70">{timeAgo(n.createdAt)}</p>
                </motion.button>
              ))}
            </div>
            <Link
              to="/messages"
              className="block border-t border-border px-4 py-2.5 text-center text-xs font-semibold text-primary hover:bg-surface-2"
            >
              View all messages{unreadMessages > 0 && ` (${unreadMessages} unread)`}
            </Link>
          </DropdownMenuContent>
        </DropdownMenu>

        <Button asChild variant="gradient" size="sm" className="hidden sm:inline-flex">
          <Link to="/create-task">
            <Plus className="h-4 w-4" />
            Post Task
          </Link>
        </Button>
      </div>
    </header>
  );
}

/**
 * A persistent nudge when location is off. Everything hyper-local is dark
 * without it, so it earns a bar rather than a buried setting.
 */
function LocationBar() {
  const { account, shareLocation } = useAuth();
  const { refreshAll } = useApp();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);

  if (account?.shareLocation) return null;

  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-warning/25 bg-warning/[0.08] px-4 py-2.5 text-sm">
      <WifiOff className="h-4 w-4 shrink-0 text-warning" />
      <span className="text-foreground">
        Location is off — you can't see tasks around you or be found by people nearby.
      </span>
      <Button
        size="sm"
        variant="outline"
        className="ml-auto h-8 border-warning/40 text-warning hover:bg-warning/10"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          const result = await shareLocation();
          setBusy(false);
          if (!result.ok) {
            // The prompt on /browse carries the manual fallback, so send them
            // there rather than repeating the whole explanation in a toast.
            toast.error(result.message, {
              action: { label: "Set it manually", onClick: () => navigate("/browse") },
            });
            return;
          }
          toast.success("Location on — showing work within 3 km");
          refreshAll();
        }}
      >
        <MapPin className="h-3.5 w-3.5" />
        {busy ? "Locating…" : "Turn on"}
      </Button>
    </div>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  return (
    <SidebarProvider>
      <div className="relative flex min-h-screen w-full bg-background">
        <AppSidebar />
        <main className="relative z-[1] flex min-h-screen flex-1 flex-col">
          <Topbar />
          <LocationBar />
          <div className="flex-1 overflow-x-hidden">{children}</div>
        </main>
      </div>
    </SidebarProvider>
  );
}
