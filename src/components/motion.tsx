import { motion, type Variants, type HTMLMotionProps } from "framer-motion";
import { forwardRef, type ReactNode } from "react";

/* ------------------------------------------------------------------ */
/* Shared variants                                                     */
/* ------------------------------------------------------------------ */

export const fadeUp: Variants = {
  hidden: { opacity: 0, y: 16 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.4, ease: [0.22, 1, 0.36, 1] },
  },
};

export const fadeIn: Variants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { duration: 0.35 } },
};

export const scaleIn: Variants = {
  hidden: { opacity: 0, scale: 0.94 },
  show: {
    opacity: 1,
    scale: 1,
    transition: { duration: 0.35, ease: [0.22, 1, 0.36, 1] },
  },
};

/** Parent that reveals children one after another. */
export const staggerParent = (stagger = 0.06, delay = 0): Variants => ({
  hidden: {},
  show: { transition: { staggerChildren: stagger, delayChildren: delay } },
});

export const spring = { type: "spring" as const, stiffness: 380, damping: 30 };

/* ------------------------------------------------------------------ */
/* Page transition                                                     */
/* ------------------------------------------------------------------ */

export function PageTransition({ children }: { children: ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
      className="min-h-full"
    >
      {children}
    </motion.div>
  );
}

/* ------------------------------------------------------------------ */
/* Reveal helpers                                                      */
/* ------------------------------------------------------------------ */

interface StaggerProps extends HTMLMotionProps<"div"> {
  stagger?: number;
  delay?: number;
  children: ReactNode;
}

/** Wraps a list; each direct <Reveal> child animates in sequence. */
export function Stagger({ stagger = 0.06, delay = 0, children, ...props }: StaggerProps) {
  return (
    <motion.div
      variants={staggerParent(stagger, delay)}
      initial="hidden"
      animate="show"
      {...props}
    >
      {children}
    </motion.div>
  );
}

/** A single staggered item. Must be inside <Stagger>. */
export const Reveal = forwardRef<HTMLDivElement, HTMLMotionProps<"div">>(
  ({ children, ...props }, ref) => (
    <motion.div ref={ref} variants={fadeUp} {...props}>
      {children}
    </motion.div>
  ),
);
Reveal.displayName = "Reveal";

/* ------------------------------------------------------------------ */
/* Hover-lift card                                                     */
/* ------------------------------------------------------------------ */

export function HoverLift({
  children,
  className,
  lift = -4,
  ...props
}: HTMLMotionProps<"div"> & { lift?: number }) {
  return (
    <motion.div
      whileHover={{ y: lift }}
      whileTap={{ scale: 0.99 }}
      transition={spring}
      className={className}
      {...props}
    >
      {children}
    </motion.div>
  );
}

/* ------------------------------------------------------------------ */
/* Animated number counter                                             */
/* ------------------------------------------------------------------ */

export { motion, AnimatePresence } from "framer-motion";
