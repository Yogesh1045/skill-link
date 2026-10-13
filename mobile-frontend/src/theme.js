/**
 * The same design language as the web app, translated to React Native.
 *
 * The web side keeps these as HSL custom properties in src/index.css; here they
 * are the resolved hex values so the two surfaces read as one product.
 */
export const colors = {
  background: "#08090D",
  surface1: "#0F1116",
  surface2: "#15181F",
  surface3: "#1E222B",

  text: "#F7F9FC",
  textMuted: "#9199AB",
  textFaint: "#5C6478",

  primary: "#0AD9F5",
  primaryDark: "#06A8BF",
  onPrimary: "#04121A",

  violet: "#9A6BF5",

  success: "#15D68E",
  warning: "#F5A524",
  danger: "#F04248",

  border: "#232733",
  borderStrong: "#2E3441",
};

/** Task tag hues, matching --cat-* on the web. */
export const tagColors = {
  Technical: "#3EB8F5",
  Creative: "#EE5BB5",
  Manual: "#F59A2E",
  Tutoring: "#9A6BF5",
  Consultation: "#15D68E",
  Delivery: "#F0C419",
  Household: "#F0673B",
  Other: "#9199AB",
};

export const statusColors = {
  open: colors.success,
  assigned: colors.violet,
  in_progress: colors.primary,
  awaiting_payment: colors.warning,
  completed: colors.textMuted,
  cancelled: colors.danger,
};

export const milestoneColors = {
  pending: colors.surface3,
  submitted: colors.warning,
  approved: colors.success,
  rejected: colors.danger,
};

export const radius = { sm: 8, md: 12, lg: 16, xl: 22, pill: 999 };
export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };

export const money = (n) => `₹${Math.round(Number(n) || 0).toLocaleString("en-IN")}`;

export function timeAgo(value) {
  const then = new Date(value).getTime();
  if (!Number.isFinite(then)) return "";
  const seconds = Math.round((Date.now() - then) / 1000);
  const future = seconds < 0;
  const abs = Math.abs(seconds);

  const pick = () => {
    if (abs < 60) return "just now";
    if (abs < 3600) return `${Math.round(abs / 60)}m`;
    if (abs < 86400) return `${Math.round(abs / 3600)}h`;
    if (abs < 2592000) return `${Math.round(abs / 86400)}d`;
    return new Date(value).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  };

  const label = pick();
  if (label === "just now") return label;
  return future ? `in ${label}` : `${label} ago`;
}

export const dateShort = (value) =>
  new Date(value).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
