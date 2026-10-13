import React, { useState, useEffect, useCallback } from "react";
import { View, Text, Alert, RefreshControl, Linking } from "react-native";
import { useStore } from "../store";
import { api, getOrigin } from "../api";
import {
  Screen, H1, H2, Body, Muted, Card, Row, Button, Avatar, Rating, VerifiedBadge,
  StrikeBadge, Badge, Divider, Loading, Price,
} from "../ui";
import { colors, spacing, radius, money, timeAgo, dateShort } from "../theme";

/**
 * Your account on the phone: location (which everything depends on), the
 * wallet, your verification status, and your strike record.
 */
export default function Me({ onOpenProfile, onOpenWallet, onOpenSettings }) {
  const { account, wallet, logout, shareLocation, refreshWallet, refreshAccount, nearbyPeople, radiusKm } = useStore();
  const [locating, setLocating] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  if (!account) return <Screen><Loading /></Screen>;

  const verification = account.verification ?? { status: "not_required", licences: [] };

  return (
    <Screen
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          tintColor={colors.primary}
          onRefresh={async () => {
            setRefreshing(true);
            await Promise.all([refreshWallet(), refreshAccount()]);
            setRefreshing(false);
          }}
        />
      }
    >
      <H1 style={{ marginTop: spacing.sm }}>You</H1>

      {/* Identity */}
      <Card onPress={() => onOpenProfile(account.id)}>
        <Row>
          <Avatar user={account} size={60} />
          <View style={{ flex: 1 }}>
            <Row gap={6} style={{ flexWrap: "wrap" }}>
              <H2>{account.name}</H2>
              <VerifiedBadge verified={verification.status === "approved"} />
              {account.isAdmin ? <Badge label="Admin" color={colors.violet} /> : null}
            </Row>
            <Muted>@{account.username} · +91 {account.phone}</Muted>
            <Rating value={account.rating} count={account.reviewCount} />
          </View>
        </Row>
      </Card>

      {/* Location */}
      <Card>
        <H2>Location</H2>
        <Muted style={{ marginTop: 4 }}>
          {account.shareLocation
            ? `Sharing your approximate location. Tasks and people are matched within ${radiusKm} km; others only ever see a blurred point around ±250 m.`
            : "Location is off — you can't see tasks around you or be found by people nearby."}
        </Muted>
        <Row gap={spacing.sm} style={{ marginTop: spacing.md }}>
          <Button
            title={account.shareLocation ? "Update my location" : "Turn on location"}
            style={{ flex: 1 }}
            loading={locating}
            onPress={async () => {
              setLocating(true);
              const result = await shareLocation();
              setLocating(false);
              if (!result.ok) Alert.alert("Location needed", result.message);
            }}
          />
          {account.shareLocation ? (
            <Button
              title="Turn off"
              variant="outline"
              onPress={async () => {
                try { await api.auth.setLocation({ share: false }); await refreshAccount(); }
                catch (err) { Alert.alert("Couldn't do that", err.message); }
              }}
            />
          ) : null}
        </Row>
        {account.shareLocation ? (
          <Muted style={{ marginTop: spacing.sm }}>
            {nearbyPeople.length} verified {nearbyPeople.length === 1 ? "person" : "people"} within {radiusKm} km
          </Muted>
        ) : null}
      </Card>

      {/* Wallet — a summary; the full ledger and top-up live on its own screen */}
      <Card onPress={onOpenWallet}>
        <Row style={{ justifyContent: "space-between" }}>
          <H2>Wallet</H2>
          <Price value={wallet.balance} style={{ fontSize: 20 }} />
        </Row>
        <Muted>
          Simulated — no real money moves. It exists so the escrow flow works end to end.
        </Muted>

        {wallet.finesOwed > 0 ? (
          <View
            style={{
              marginTop: spacing.md, padding: spacing.md, borderRadius: radius.md,
              backgroundColor: `${colors.danger}18`, borderWidth: 1, borderColor: `${colors.danger}44`,
            }}
          >
            <Text style={{ color: colors.text }}>
              {money(wallet.finesOwed)} in fines outstanding from strikes.
            </Text>
          </View>
        ) : null}

        <Row style={{ justifyContent: "space-between", marginTop: spacing.sm }}>
          <Muted>Top up, escrow and transactions</Muted>
          <Text style={{ color: colors.primary, fontWeight: "700" }}>Open →</Text>
        </Row>
      </Card>

      {/* Verification */}
      <Card>
        <H2>Verification</H2>
        <Row gap={spacing.sm} style={{ marginTop: spacing.sm, flexWrap: "wrap" }}>
          <Badge
            label={verification.status.replace("_", " ")}
            color={
              verification.status === "approved" ? colors.success
                : verification.status === "pending" ? colors.warning
                : verification.status === "rejected" ? colors.danger
                : colors.textMuted
            }
          />
          <Muted style={{ flex: 1 }}>
            {verification.status === "approved"
              ? "You can accept tasks around you."
              : verification.status === "pending"
                ? "The admin is reviewing your details."
                : verification.status === "rejected"
                  ? verification.adminNote ?? "Your submission was sent back."
                  : "Only needed if you want to accept tasks."}
          </Muted>
        </Row>
      </Card>

      {/* Record */}
      <Card>
        <H2>Your record</H2>
        <Row style={{ justifyContent: "space-between", marginTop: spacing.sm }}>
          <View><Muted>Rating</Muted><Body>{Number(account.rating).toFixed(1)}</Body></View>
          <View><Muted>Completed</Muted><Body>{account.completedTasks}</Body></View>
          <View>
            <Muted>Strikes</Muted>
            <Text style={{ color: account.strikes ? colors.danger : colors.text, fontWeight: "700" }}>
              {account.strikes} of 3
            </Text>
          </View>
        </Row>
        {(account.strikeLog ?? []).map((strike) => (
          <Muted key={strike.id} style={{ marginTop: spacing.xs }}>
            {strike.reason} — {money(strike.fine)} fine
          </Muted>
        ))}
      </Card>

      {/* Admin shortcut */}
      {account.isAdmin ? (
        <Card>
          <H2>Admin</H2>
          <Muted>
            Approvals, strikes and reports live in the web console. Open it on any
            browser on this Wi-Fi.
          </Muted>
          <Button
            title="Open the admin console"
            variant="outline"
            style={{ marginTop: spacing.md }}
            onPress={() => Linking.openURL(`${getOrigin()}/admin`)}
          />
        </Card>
      ) : null}

      <Card>
        <Button title="Settings" variant="outline" onPress={onOpenSettings} />
        <Muted style={{ marginTop: spacing.sm }}>Connected to {getOrigin()}</Muted>
        <Button title="Sign out" variant="danger" style={{ marginTop: spacing.sm }} onPress={logout} />
      </Card>
    </Screen>
  );
}

/* ------------------------------------------------------------------ */
/* Someone else's profile                                              */
/* ------------------------------------------------------------------ */

/**
 * "he has to have a specialized page for himself that should have his past
 * tasks and review of the task he done" — this is that page on the phone.
 */
export function Profile({ userId, onBack }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try { setData(await api.users.profile(userId)); }
    catch (err) { Alert.alert("Couldn't load that profile", err.message); }
    finally { setLoading(false); }
  }, [userId]);

  useEffect(() => { load(); }, [load]);

  if (loading) return <Screen><Loading /></Screen>;
  if (!data) return <Screen><Button title="Back" variant="outline" onPress={onBack} /></Screen>;

  const { user, pastTasks, reviews } = data;
  const links = Object.entries(user.links ?? {}).filter(([, value]) => value);

  return (
    <Screen>
      <Button title="← Back" variant="ghost" onPress={onBack} style={{ alignSelf: "flex-start" }} />

      <Card>
        <Row>
          <Avatar user={user} size={68} />
          <View style={{ flex: 1 }}>
            <Row gap={6} style={{ flexWrap: "wrap" }}>
              <H1 style={{ fontSize: 20 }}>{user.name}</H1>
              <VerifiedBadge verified={user.verified} />
              <StrikeBadge strikes={user.strikes} />
            </Row>
            <Muted>{user.headline ?? `@${user.username}`}</Muted>
            <Row gap={spacing.md} style={{ marginTop: 4, flexWrap: "wrap" }}>
              <Rating value={user.rating} count={user.reviewCount} />
              <Muted>{user.completedTasks} done</Muted>
              {user.distanceLabel ? <Muted style={{ color: colors.primary }}>{user.distanceLabel}</Muted> : null}
            </Row>
          </View>
        </Row>

        {user.bio ? <Body style={{ marginTop: spacing.md }}>{user.bio}</Body> : null}

        {user.verified ? (
          <>
            <Divider />
            <Muted>Qualification: {user.qualification ?? "—"}</Muted>
            <Muted>Aadhaar: {user.aadhaarMasked ?? "—"}</Muted>
          </>
        ) : null}

        {links.length > 0 && (
          <Row gap={spacing.sm} style={{ flexWrap: "wrap", marginTop: spacing.md }}>
            {links.map(([key, value]) => (
              <Text
                key={key}
                onPress={() => Linking.openURL(value)}
                style={{ color: colors.primary, fontSize: 12, textTransform: "capitalize" }}
              >
                {key} ↗
              </Text>
            ))}
          </Row>
        )}
      </Card>

      {user.skills?.length > 0 && (
        <Card>
          <H2>Skills</H2>
          <Row gap={6} style={{ flexWrap: "wrap", marginTop: spacing.sm }}>
            {user.skills.map((skill) => <Badge key={skill} label={skill} />)}
          </Row>
        </Card>
      )}

      {user.licences?.length > 0 && (
        <Card>
          <H2>Licences & certificates</H2>
          {user.licences.map((licence) => (
            <Row key={licence.id} style={{ justifyContent: "space-between", marginTop: spacing.sm }}>
              <Muted style={{ flex: 1 }} numberOfLines={1}>{licence.title}</Muted>
              <Text style={{ color: licence.verified ? colors.success : colors.textFaint, fontSize: 11 }}>
                {licence.verified ? "✓ verified" : "unverified"}
              </Text>
            </Row>
          ))}
        </Card>
      )}

      <Card>
        <H2>Past tasks</H2>
        {pastTasks.length === 0 ? (
          <Muted>Nothing completed yet.</Muted>
        ) : (
          pastTasks.map((task) => (
            <Row key={task.id} style={{ justifyContent: "space-between", marginTop: spacing.sm }}>
              <View style={{ flex: 1 }}>
                <Body numberOfLines={1}>{task.title}</Body>
                <Muted>
                  {task.role === "acceptor" ? "Completed the work" : "Posted it"}
                  {task.completedAt ? ` · ${dateShort(task.completedAt)}` : ""}
                </Muted>
              </View>
              <Price value={task.budget} style={{ fontSize: 14 }} />
            </Row>
          ))
        )}
      </Card>

      <Card>
        <H2>Reviews ({reviews.length})</H2>
        {reviews.length === 0 ? (
          <Muted>No reviews yet.</Muted>
        ) : (
          reviews.map((review) => (
            <View key={review.id} style={{ marginTop: spacing.md }}>
              <Row style={{ justifyContent: "space-between" }}>
                <Body>{review.reviewerName}</Body>
                <Text style={{ color: colors.warning }}>{"★".repeat(review.stars)}</Text>
              </Row>
              <Text style={{ color: colors.primary, fontSize: 11 }}>{review.taskTitle}</Text>
              {review.comment ? <Muted style={{ marginTop: 2 }}>{review.comment}</Muted> : null}
              <Muted style={{ fontSize: 11 }}>{timeAgo(review.createdAt)}</Muted>
            </View>
          ))
        )}
      </Card>
    </Screen>
  );
}
