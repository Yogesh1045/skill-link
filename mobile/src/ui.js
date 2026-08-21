/**
 * The shared visual vocabulary, kept deliberately close to the web app's
 * components so the two surfaces feel like one product.
 */
import React from "react";
import {
  View, Text, TextInput, Pressable, ActivityIndicator, Image, StyleSheet, ScrollView,
} from "react-native";
import { colors, radius, spacing, tagColors, statusColors, milestoneColors, money } from "./theme";
import { assetUrl } from "./api";

/* ------------------------------------------------------------------ */
/* Text                                                                */
/* ------------------------------------------------------------------ */

export const H1 = ({ children, style }) => <Text style={[s.h1, style]}>{children}</Text>;
export const H2 = ({ children, style }) => <Text style={[s.h2, style]}>{children}</Text>;
export const Body = ({ children, style, numberOfLines }) => (
  <Text style={[s.body, style]} numberOfLines={numberOfLines}>{children}</Text>
);
export const Muted = ({ children, style, numberOfLines }) => (
  <Text style={[s.muted, style]} numberOfLines={numberOfLines}>{children}</Text>
);

/* ------------------------------------------------------------------ */
/* Containers                                                          */
/* ------------------------------------------------------------------ */

export const Screen = ({ children, style, scroll = true, refreshControl }) =>
  scroll ? (
    <ScrollView
      style={[s.screen, style]}
      contentContainerStyle={s.screenContent}
      keyboardShouldPersistTaps="handled"
      refreshControl={refreshControl}
    >
      {children}
    </ScrollView>
  ) : (
    <View style={[s.screen, style]}>{children}</View>
  );

export const Card = ({ children, style, onPress }) => {
  const Wrapper = onPress ? Pressable : View;
  return (
    <Wrapper style={({ pressed } = {}) => [s.card, pressed && s.cardPressed, style]} onPress={onPress}>
      {children}
    </Wrapper>
  );
};

export const Row = ({ children, style, gap = spacing.sm }) => (
  <View style={[{ flexDirection: "row", alignItems: "center", gap }, style]}>{children}</View>
);

export const Divider = () => <View style={s.divider} />;

/* ------------------------------------------------------------------ */
/* Controls                                                            */
/* ------------------------------------------------------------------ */

export function Button({ title, onPress, variant = "primary", disabled, loading, style, icon }) {
  const palette = {
    primary: { bg: colors.primary, fg: colors.onPrimary, border: colors.primary },
    outline: { bg: "transparent", fg: colors.text, border: colors.borderStrong },
    ghost: { bg: "transparent", fg: colors.primary, border: "transparent" },
    danger: { bg: "transparent", fg: colors.danger, border: colors.danger },
    success: { bg: colors.success, fg: colors.onPrimary, border: colors.success },
  }[variant];

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        s.button,
        { backgroundColor: palette.bg, borderColor: palette.border },
        (disabled || loading) && { opacity: 0.45 },
        pressed && { opacity: 0.8 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={palette.fg} size="small" />
      ) : (
        <>
          {icon}
          <Text style={[s.buttonText, { color: palette.fg }]}>{title}</Text>
        </>
      )}
    </Pressable>
  );
}

export function Field({ label, hint, error, children }) {
  return (
    <View style={{ marginBottom: spacing.lg }}>
      {label ? <Text style={s.label}>{label}</Text> : null}
      {children}
      {hint ? <Text style={s.hint}>{hint}</Text> : null}
      {error ? <Text style={s.error}>{error}</Text> : null}
    </View>
  );
}

export const Input = React.forwardRef(({ style, ...props }, ref) => (
  <TextInput
    ref={ref}
    placeholderTextColor={colors.textFaint}
    style={[s.input, style]}
    {...props}
  />
));

/* ------------------------------------------------------------------ */
/* Badges                                                              */
/* ------------------------------------------------------------------ */

export function Badge({ label, color = colors.primary, style }) {
  return (
    <View style={[s.badge, { backgroundColor: `${color}22`, borderColor: `${color}55` }, style]}>
      <Text style={[s.badgeText, { color }]}>{label}</Text>
    </View>
  );
}

export const TagBadge = ({ tag }) => <Badge label={tag} color={tagColors[tag] ?? colors.textMuted} />;

const statusLabels = {
  open: "Open",
  assigned: "Assigned",
  in_progress: "In progress",
  awaiting_payment: "Awaiting payment",
  completed: "Completed",
  cancelled: "Cancelled",
};

export const StatusBadge = ({ status }) => (
  <Badge label={statusLabels[status] ?? status} color={statusColors[status] ?? colors.textMuted} />
);

export function VerifiedBadge({ verified }) {
  if (!verified) return null;
  return <Badge label="✓ Verified" color={colors.success} />;
}

export function StrikeBadge({ strikes }) {
  if (!strikes) return null;
  return <Badge label={`${strikes} strike${strikes === 1 ? "" : "s"}`} color={colors.danger} />;
}

/* ------------------------------------------------------------------ */
/* People                                                              */
/* ------------------------------------------------------------------ */

export function Avatar({ user, size = 44 }) {
  const url = assetUrl(user?.avatarUrl);
  return url ? (
    <Image source={{ uri: url }} style={{ width: size, height: size, borderRadius: size / 2 }} />
  ) : (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: colors.primary,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Text style={{ color: colors.onPrimary, fontWeight: "800", fontSize: size * 0.36 }}>
        {user?.initials ?? "??"}
      </Text>
    </View>
  );
}

export const Rating = ({ value, count }) => (
  <Text style={s.muted}>
    <Text style={{ color: colors.warning }}>★ </Text>
    <Text style={{ color: colors.text, fontWeight: "700" }}>{Number(value ?? 5).toFixed(1)}</Text>
    {count != null ? ` (${count})` : ""}
  </Text>
);

/* ------------------------------------------------------------------ */
/* The progress status bar                                             */
/* ------------------------------------------------------------------ */

export function ProgressBar({ milestones = [], progress = 0 }) {
  if (!milestones.length) {
    return <Muted>No progress steps agreed yet.</Muted>;
  }

  const approved = milestones.filter((m) => m.status === "approved").length;

  return (
    <View>
      <Row style={{ justifyContent: "space-between", marginBottom: spacing.sm }}>
        <Muted>{approved} of {milestones.length} steps approved</Muted>
        <Text style={{ color: colors.primary, fontWeight: "800" }}>{progress}%</Text>
      </Row>
      <Row gap={4}>
        {milestones.map((m) => (
          <View
            key={m.id}
            style={{
              flex: 1,
              height: 8,
              borderRadius: radius.pill,
              overflow: "hidden",
              backgroundColor: colors.surface2,
            }}
          >
            <View
              style={{
                height: "100%",
                width: m.status === "approved" ? "100%" : m.status === "submitted" ? "60%" : m.status === "rejected" ? "30%" : "0%",
                backgroundColor:
                  m.overdue && m.status !== "approved" ? colors.danger : milestoneColors[m.status],
                borderRadius: radius.pill,
              }}
            />
          </View>
        ))}
      </Row>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* States                                                              */
/* ------------------------------------------------------------------ */

export const Loading = ({ label }) => (
  <View style={{ paddingVertical: 48, alignItems: "center", gap: spacing.md }}>
    <ActivityIndicator color={colors.primary} />
    {label ? <Muted>{label}</Muted> : null}
  </View>
);

export function Empty({ title, description, action }) {
  return (
    <View style={s.empty}>
      <H2 style={{ textAlign: "center" }}>{title}</H2>
      <Muted style={{ textAlign: "center", marginTop: spacing.sm }}>{description}</Muted>
      {action ? <View style={{ marginTop: spacing.lg, alignSelf: "stretch" }}>{action}</View> : null}
    </View>
  );
}

export const Price = ({ value, style }) => (
  <Text style={[{ color: colors.primary, fontWeight: "800", fontSize: 17 }, style]}>{money(value)}</Text>
);

/* ------------------------------------------------------------------ */

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  screenContent: { padding: spacing.lg, paddingBottom: spacing.xxl * 2, gap: spacing.md },

  h1: { color: colors.text, fontSize: 26, fontWeight: "800", letterSpacing: -0.5 },
  h2: { color: colors.text, fontSize: 18, fontWeight: "700" },
  body: { color: colors.text, fontSize: 15, lineHeight: 22 },
  muted: { color: colors.textMuted, fontSize: 13, lineHeight: 19 },

  card: {
    backgroundColor: colors.surface1,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  cardPressed: { borderColor: colors.primary, opacity: 0.92 },

  divider: { height: 1, backgroundColor: colors.border, marginVertical: spacing.md },

  button: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    paddingVertical: 14,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  buttonText: { fontSize: 15, fontWeight: "700" },

  label: { color: colors.text, fontSize: 13, fontWeight: "700", marginBottom: 6 },
  hint: { color: colors.textFaint, fontSize: 12, marginTop: 5 },
  error: { color: colors.danger, fontSize: 13, marginTop: 5 },

  input: {
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 13,
    color: colors.text,
    fontSize: 15,
  },

  badge: {
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: 9,
    paddingVertical: 3,
    alignSelf: "flex-start",
  },
  badgeText: { fontSize: 11, fontWeight: "700" },

  empty: {
    paddingVertical: 48,
    paddingHorizontal: spacing.lg,
    alignItems: "center",
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: colors.border,
    borderRadius: radius.lg,
  },
});

export const styles = s;
