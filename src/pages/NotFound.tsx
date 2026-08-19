import { Link, useLocation, useNavigate } from "react-router-dom";
import { Compass, ArrowLeft, Home, Search } from "lucide-react";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { PageTransition } from "@/components/motion";

export default function NotFound() {
  const location = useLocation();
  const navigate = useNavigate();

  return (
    <PageTransition>
      <div className="flex min-h-[calc(100vh-4rem)] items-center justify-center p-6">
        <div className="max-w-md text-center">
          <motion.div
            initial={{ scale: 0.7, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: "spring", stiffness: 260, damping: 20 }}
            className="mx-auto mb-6 flex h-24 w-24 items-center justify-center rounded-3xl bg-gradient-brand shadow-glow-lg"
          >
            <Compass className="h-12 w-12 animate-float text-primary-foreground" />
          </motion.div>

          <motion.h1
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className="font-display text-6xl font-extrabold text-gradient"
          >
            404
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.15 }}
            className="mt-3 font-display text-xl font-bold text-foreground"
          >
            This page doesn't exist
          </motion.p>

          <motion.p
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className="mt-2 text-sm text-muted-foreground"
          >
            Nothing lives at{" "}
            <code className="rounded bg-surface-2 px-1.5 py-0.5 text-xs text-primary">
              {location.pathname}
            </code>
            . It may have been moved or deleted.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.25 }}
            className="mt-8 flex flex-wrap justify-center gap-3"
          >
            <Button variant="gradient" asChild>
              <Link to="/">
                <Home className="h-4 w-4" /> Dashboard
              </Link>
            </Button>
            <Button variant="glass" asChild>
              <Link to="/browse">
                <Search className="h-4 w-4" /> Browse tasks
              </Link>
            </Button>
            <Button variant="ghost" onClick={() => navigate(-1)}>
              <ArrowLeft className="h-4 w-4" /> Go back
            </Button>
          </motion.div>
        </div>
      </div>
    </PageTransition>
  );
}
