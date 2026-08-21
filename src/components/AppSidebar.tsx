import { NavLink as RouterNavLink, useLocation } from "react-router-dom";
import {
  Home, Plus, List, FileText, MessageCircle, Users, Settings, Zap, Wallet,
} from "lucide-react";
import { motion } from "framer-motion";
import { useApp } from "@/store/AppStore";
import { useAuth } from "@/auth/AuthStore";
import { Avatar } from "@/components/common";
import { cn } from "@/lib/utils";
import {
  Sidebar, SidebarContent, SidebarGroup, SidebarGroupContent, SidebarMenu,
  SidebarMenuButton, SidebarMenuItem, SidebarHeader, SidebarFooter, useSidebar,
} from "@/components/ui/sidebar";

const baseItems = [
  { title: "Dashboard", url: "/", icon: Home },
  { title: "Post Task", url: "/create-task", icon: Plus, primary: true },
  { title: "Browse Tasks", url: "/browse", icon: List },
  { title: "My Tasks", url: "/my-tasks", icon: FileText },
  { title: "Messages", url: "/messages", icon: MessageCircle, badgeKey: "unread" as const },
  { title: "Find Freelancers", url: "/freelancers", icon: Users },
  { title: "Wallet", url: "/wallet", icon: Wallet },
  { title: "Settings", url: "/settings", icon: Settings },
];

export function AppSidebar() {
  const { state } = useSidebar();
  const { unreadMessages, myTasks } = useApp();
  const { account } = useAuth();
  const location = useLocation();
  const isCollapsed = state === "collapsed";

  // The admin console is a separate page served by the server itself, so it
  // deliberately has no entry here.
  const menuItems = baseItems;

  return (
    <Sidebar className="border-r border-sidebar-border" collapsible="icon">
      {/* Brand */}
      <SidebarHeader className="border-b border-sidebar-border p-4">
        <div className="flex items-center gap-3">
          <motion.div
            whileHover={{ rotate: 12, scale: 1.08 }}
            transition={{ type: "spring", stiffness: 400, damping: 18 }}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-brand shadow-glow"
          >
            <Zap className="h-5 w-5 text-primary-foreground" fill="currentColor" />
          </motion.div>
          {!isCollapsed && (
            <motion.div initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} className="min-w-0">
              <p className="truncate font-display text-lg font-bold leading-none text-foreground">
                SKILL<span className="text-gradient"> LINK</span>
              </p>
              <p className="mt-1 truncate text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                Work within 3 km
              </p>
            </motion.div>
          )}
        </div>
      </SidebarHeader>

      {/* Nav */}
      <SidebarContent className="p-2">
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu className="gap-1">
              {menuItems.map((item) => {
                const isActive =
                  item.url === "/" ? location.pathname === "/" : location.pathname.startsWith(item.url);
                const badge = "badgeKey" in item && item.badgeKey === "unread" ? unreadMessages : 0;
                const primary = "primary" in item && item.primary;

                return (
                  <SidebarMenuItem key={item.title}>
                    <SidebarMenuButton asChild className="h-11 p-0 hover:bg-transparent">
                      <RouterNavLink
                        to={item.url}
                        className={cn(
                          "group relative flex items-center gap-3 rounded-xl px-3 py-2.5 transition-all duration-200",
                          primary
                            ? "bg-gradient-brand font-semibold text-primary-foreground shadow-glow hover:shadow-glow-lg"
                            : isActive
                              ? "text-primary"
                              : "text-muted-foreground hover:bg-sidebar-accent hover:text-foreground",
                        )}
                      >
                        {/* Active pill — shared layout animation slides it between items */}
                        {isActive && !primary && (
                          <motion.span
                            layoutId="nav-active"
                            transition={{ type: "spring", stiffness: 380, damping: 32 }}
                            className="absolute inset-0 rounded-xl border border-primary/30 bg-primary/10"
                          />
                        )}
                        {isActive && !primary && (
                          <motion.span
                            layoutId="nav-bar"
                            transition={{ type: "spring", stiffness: 380, damping: 32 }}
                            className="absolute left-0 top-1/2 h-6 w-1 -translate-y-1/2 rounded-r-full bg-primary"
                          />
                        )}

                        <item.icon
                          className={cn(
                            "relative z-10 h-5 w-5 shrink-0 transition-transform duration-200 group-hover:scale-110",
                            primary && "group-hover:rotate-90",
                          )}
                        />
                        {!isCollapsed && (
                          <span className="relative z-10 truncate text-sm font-medium">{item.title}</span>
                        )}
                        {!isCollapsed && badge > 0 && (
                          <motion.span
                            key={badge}
                            initial={{ scale: 0.5, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            className="relative z-10 ml-auto rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-primary-foreground"
                          >
                            {badge}
                          </motion.span>
                        )}
                        {isCollapsed && badge > 0 && (
                          <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-primary" />
                        )}
                      </RouterNavLink>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      {/* User */}
      <SidebarFooter className="border-t border-sidebar-border p-3">
        <RouterNavLink
          to="/settings"
          className="flex items-center gap-3 rounded-xl p-2 transition-colors hover:bg-sidebar-accent"
        >
          <div className="relative shrink-0">
            <Avatar user={account} size={36} />
            {/* Green only when location sharing is on — the whole app depends on it. */}
            <span
              className={cn(
                "absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-sidebar",
                account?.shareLocation ? "bg-success" : "bg-muted-foreground",
              )}
            />
          </div>
          {!isCollapsed && (
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-foreground">{account?.name}</p>
              <p className="truncate text-xs text-muted-foreground">
                {myTasks.length} task{myTasks.length === 1 ? "" : "s"} posted
              </p>
            </div>
          )}
        </RouterNavLink>
      </SidebarFooter>
    </Sidebar>
  );
}
