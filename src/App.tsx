import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, useLocation } from "react-router-dom";
import { AnimatePresence } from "framer-motion";
import { Loader2 } from "lucide-react";
import { AppProvider } from "@/store/AppStore";
import { AuthProvider, useAuth } from "@/auth/AuthStore";
import { Layout } from "./components/Layout";
import ChooseAccount from "./pages/auth/ChooseAccount";
import SignIn from "./pages/auth/SignIn";
import Onboarding from "./pages/auth/Onboarding";
import Dashboard from "./pages/Dashboard";
import CreateTask from "./pages/CreateTask";
import BrowseTasks from "./pages/BrowseTasks";
import TaskDetail from "./pages/TaskDetail";
import MyTasks from "./pages/MyTasks";
import Messages from "./pages/Messages";
import Freelancers from "./pages/Freelancers";
import Profile from "./pages/Profile";
import Wallet from "./pages/Wallet";
import Settings from "./pages/Settings";
import NotFound from "./pages/NotFound";

const queryClient = new QueryClient();

/** Routes live in their own component so they can read `useLocation` for exit animations. */
function AnimatedRoutes() {
  const location = useLocation();

  return (
    <AnimatePresence mode="wait" initial={false}>
      <Routes location={location} key={location.pathname}>
        <Route path="/" element={<Dashboard />} />
        <Route path="/create-task" element={<CreateTask />} />
        <Route path="/browse" element={<BrowseTasks />} />
        <Route path="/task/:id" element={<TaskDetail />} />
        <Route path="/my-tasks" element={<MyTasks />} />
        <Route path="/messages" element={<Messages />} />
        <Route path="/messages/:conversationId" element={<Messages />} />
        <Route path="/freelancers" element={<Freelancers />} />
        <Route path="/profile/:id" element={<Profile />} />
        <Route path="/wallet" element={<Wallet />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </AnimatePresence>
  );
}

/**
 * The auth machine decides what renders. Nothing behind the gate mounts until
 * an account has been picked, has a role, and — for anyone who wants to accept
 * work — has been approved by the admin.
 */
function AuthGate() {
  const { step } = useAuth();

  if (step === "connecting") {
    return (
      <div className="relative z-10 flex min-h-screen items-center justify-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }

  if (step === "signin") return <SignIn />;
  if (step === "choose") return <ChooseAccount />;
  if (step !== "ready") return <Onboarding />;

  return (
    <AppProvider>
      <Layout>
        <AnimatedRoutes />
      </Layout>
    </AppProvider>
  );
}

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider delayDuration={200}>
      <Toaster />
      <Sonner position="top-right" theme="dark" richColors closeButton />
      <AuthProvider>
        <BrowserRouter>
          <AuthGate />
        </BrowserRouter>
      </AuthProvider>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
