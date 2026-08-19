import React, { useState } from "react";
import { View, Text, Alert, RefreshControl } from "react-native";
import { useStore } from "../store";
import { api } from "../api";
import {
  Screen, H1, H2, Body, Muted, Card, Row, Button, Input, Empty, Price, Divider,
} from "../ui";
import { colors, spacing, radius, money, timeAgo } from "../theme";

/**
 * The wallet behind escrow, on the phone.
 *
 * No real money moves — this is a ledger on the laptop's server. It exists so
 * the trust sequence works end to end: the poster funds escrow when they hire,
 * the amount is held while the work happens, and it reaches the acceptor only
 * once every step is approved.
 *
 * The "You" tab shows a summary of this; here it is in full, with what's locked
 * up, what's owed, and the ledger behind both.
 */

const PRESETS = [500, 1000, 2500, 5000];

/** Ledger rows read as money-in or money-out, so each type gets a face. */
const txnMeta = {
  topup: { label: "Wallet top-up", icon: "↓" },
  escrow_hold: { label: "Held in escrow", icon: "🔒" },
  payout: { label: "Payment received", icon: "↓" },
  fine: { label: "Fine paid", icon: "⚠" },
  listing_fee: { label: "Team listing fee", icon: "▤" },
};

function Stat({ label, value, tint = colors.primary }) {
  return (
    <View
      style={{
        flex: 1,
        minWidth: 100,
        backgroundColor: colors.surface1,
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: colors.border,
        padding: spacing.md,
        gap: 2,
      }}
    >
      <Muted style={{ fontSize: 11 }}>{label}</Muted>
      <Text style={{ color: tint, fontWeight: "800", fontSize: 19 }}>{money(value)}</Text>
    </View>
  );
}

export default function Wallet({ onBack, onOpenTask }) {
  const { wallet, myTasks, assignedTasks, refreshWallet, refreshTasks } = useStore();
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // What this account has locked up as a poster, and what's due to come back
  // to it as an acceptor. Both are derived rather than stored, so they can
  // never drift from the tasks themselves.
  const held = myTasks.filter((t) => t.escrow?.funded && !t.escrow.releasedAt);
  const heldTotal = held.reduce((sum, t) => sum + t.escrow.amount, 0);
  const incoming = assignedTasks
    .filter((t) => t.escrow?.funded && !t.escrow.releasedAt)
    .reduce((sum, t) => sum + t.escrow.amount, 0);

  const topUp = async () => {
    const value = Number(amount);
    if (!value || value <= 0) return;
    setBusy(true);
    try {
      await api.users.topUp(value);
      setAmount("");
      await refreshWallet();
    } catch (err) {
      Alert.alert("Couldn't top up", err.message);
    } finally {
      setBusy(false);
    }
  };

  const payFine = async () => {
    try {
      await api.users.payFine();
      await refreshWallet();
    } catch (err) {
      Alert.alert("Couldn't pay that", err.message);
    }
  };

  return (
    <Screen
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          tintColor={colors.primary}
          onRefresh={async () => {
            setRefreshing(true);
            await Promise.all([refreshWallet(), refreshTasks()]);
            setRefreshing(false);
          }}
        />
      }
    >
      <Button title="← Back" variant="ghost" onPress={onBack} style={{ alignSelf: "flex-start" }} />
      <H1>Wallet</H1>
      <Muted>
        Fund escrow before work starts; it only reaches the other side once every
        step is approved.
      </Muted>

      <View
        style={{
          flexDirection: "row",
          alignItems: "flex-start",
          gap: spacing.sm,
          padding: spacing.md,
          borderRadius: radius.lg,
          borderWidth: 1,
          borderColor: `${colors.primary}40`,
          backgroundColor: `${colors.primary}10`,
        }}
      >
        <Text style={{ color: colors.primary, fontSize: 14 }}>ⓘ</Text>
        <Muted style={{ flex: 1 }}>
          This wallet is simulated — no real money moves anywhere. It exists so the
          escrow flow can be demonstrated end to end on your own server.
        </Muted>
      </View>

      <Row gap={spacing.sm} style={{ flexWrap: "wrap" }}>
        <Stat label="Balance" value={wallet.balance} />
        <Stat label="Held in escrow" value={heldTotal} tint={colors.warning} />
        <Stat label="Coming to you" value={incoming} tint={colors.success} />
      </Row>

      {/* Fines — the money side of a strike */}
      {wallet.finesOwed > 0 ? (
        <Card style={{ borderColor: `${colors.danger}55`, backgroundColor: `${colors.danger}12` }}>
          <Row>
            <Text style={{ color: colors.danger, fontSize: 16 }}>⚠</Text>
            <View style={{ flex: 1 }}>
              <Body style={{ fontWeight: "700" }}>
                {money(wallet.finesOwed)} in fines outstanding
              </Body>
              <Muted>Fines come from strikes and grow with each one.</Muted>
            </View>
          </Row>
          <Button
            title={
              wallet.balance < wallet.finesOwed
                ? `Top up to clear ${money(wallet.finesOwed)}`
                : `Pay ${money(wallet.finesOwed)}`
            }
            variant="danger"
            disabled={wallet.balance < wallet.finesOwed}
            style={{ marginTop: spacing.sm }}
            onPress={payFine}
          />
        </Card>
      ) : null}

      {/* Top up */}
      <Card>
        <H2>Add money</H2>
        <Muted>Top up so you can hold a task's budget in escrow.</Muted>

        <Row gap={spacing.sm} style={{ flexWrap: "wrap", marginTop: spacing.sm }}>
          {PRESETS.map((preset) => {
            const active = amount === String(preset);
            return (
              <Text
                key={preset}
                onPress={() => setAmount(String(preset))}
                style={{
                  paddingHorizontal: spacing.md,
                  paddingVertical: 9,
                  borderRadius: radius.md,
                  borderWidth: 1,
                  overflow: "hidden",
                  fontSize: 13,
                  fontWeight: "700",
                  borderColor: active ? colors.primary : colors.border,
                  color: active ? colors.primary : colors.textMuted,
                  backgroundColor: active ? `${colors.primary}18` : colors.surface2,
                }}
              >
                {money(preset)}
              </Text>
            );
          })}
        </Row>

        <Row gap={spacing.sm} style={{ marginTop: spacing.md }}>
          <Input
            style={{ flex: 1 }}
            value={amount}
            onChangeText={(v) => setAmount(v.replace(/\D/g, ""))}
            placeholder="Amount"
            keyboardType="number-pad"
          />
          <Button title="Add" disabled={!amount} loading={busy} onPress={topUp} />
        </Row>
      </Card>

      {/* What's locked up right now */}
      {held.length > 0 ? (
        <Card>
          <H2>Held in escrow</H2>
          {held.map((task) => (
            <Row
              key={task.id}
              style={{ marginTop: spacing.sm }}
              gap={spacing.sm}
            >
              <Text style={{ color: colors.warning }}>🔒</Text>
              <View style={{ flex: 1 }}>
                <Text
                  onPress={() => onOpenTask?.(task.id)}
                  style={{ color: colors.text, fontWeight: "600" }}
                  numberOfLines={1}
                >
                  {task.title}
                </Text>
                <Muted numberOfLines={1}>
                  {task.progress}% approved
                  {task.acceptor?.name ? ` · releases to ${task.acceptor.name}` : ""}
                </Muted>
              </View>
              <Text style={{ color: colors.warning, fontWeight: "800" }}>
                {money(task.escrow.amount)}
              </Text>
            </Row>
          ))}
        </Card>
      ) : null}

      {/* Ledger */}
      <H2 style={{ marginTop: spacing.sm }}>Transactions</H2>
      {wallet.transactions.length === 0 ? (
        <Empty
          title="No transactions yet"
          description="Top-ups, escrow holds, payouts and fines all show up here."
        />
      ) : (
        <Card style={{ gap: 0 }}>
          {wallet.transactions.map((txn, index) => {
            const meta = txnMeta[txn.type] ?? { label: txn.type, icon: "•" };
            const positive = txn.amount > 0;
            return (
              <View key={txn.id}>
                {index > 0 ? <Divider /> : null}
                <Row gap={spacing.sm}>
                  <View
                    style={{
                      width: 34, height: 34, borderRadius: radius.md,
                      alignItems: "center", justifyContent: "center",
                      backgroundColor: positive ? `${colors.success}1F` : colors.surface2,
                    }}
                  >
                    <Text style={{ color: positive ? colors.success : colors.textMuted, fontSize: 13 }}>
                      {meta.icon}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Body numberOfLines={1} style={{ fontSize: 14 }}>{meta.label}</Body>
                    {txn.note ? <Muted numberOfLines={1}>{txn.note}</Muted> : null}
                  </View>
                  <View style={{ alignItems: "flex-end" }}>
                    <Text
                      style={{
                        color: positive ? colors.success : colors.text,
                        fontWeight: "800",
                      }}
                    >
                      {positive ? "+" : "−"}{money(Math.abs(txn.amount))}
                    </Text>
                    <Muted style={{ fontSize: 11 }}>{timeAgo(txn.createdAt)}</Muted>
                  </View>
                </Row>
              </View>
            );
          })}
        </Card>
      )}
    </Screen>
  );
}
