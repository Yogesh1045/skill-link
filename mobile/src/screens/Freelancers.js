import React, { useState } from "react";
import { View, Text, Alert, Pressable, RefreshControl } from "react-native";
import { useStore } from "../store";
import { api, assetUrl } from "../api";
import {
  Screen, H1, H2, Body, Muted, Card, Row, Button, Input, Field, Avatar, Badge,
  Rating, VerifiedBadge, Empty, Price,
} from "../ui";
import { colors, spacing, radius, money } from "../theme";

/**
 * Who is around you — the people side of the 3 km rule.
 *
 * Only approved acceptors who are sharing their location appear here, and only
 * within the radius the server enforces. Teams are the same idea for a crew: a
 * company lists itself once, and clients nearby can hire the whole group.
 */

function Segmented({ value, onChange, options }) {
  return (
    <Row gap={0} style={{ backgroundColor: colors.surface2, borderRadius: radius.md, padding: 3 }}>
      {options.map(([key, label]) => {
        const active = value === key;
        return (
          <Pressable
            key={key}
            onPress={() => onChange(key)}
            style={{
              flex: 1,
              paddingVertical: 9,
              alignItems: "center",
              borderRadius: radius.sm,
              backgroundColor: active ? colors.primary : "transparent",
            }}
          >
            <Text
              style={{
                color: active ? colors.onPrimary : colors.textMuted,
                fontWeight: "700",
                fontSize: 13,
              }}
            >
              {label}
            </Text>
          </Pressable>
        );
      })}
    </Row>
  );
}

export default function Freelancers({ onOpenProfile, onOpenChat }) {
  const {
    account, nearbyPeople, teams, listingFee, radiusKm, wallet,
    refreshNearby, refreshTeams, refreshWallet, shareLocation,
  } = useStore();

  const [tab, setTab] = useState("people");
  const [refreshing, setRefreshing] = useState(false);
  const [locating, setLocating] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [listing, setListing] = useState(false);

  const message = async (userId) => {
    setBusyId(userId);
    try {
      const { conversation } = await api.chat.start(userId);
      onOpenChat(conversation.id);
    } catch (err) {
      Alert.alert("Couldn't open a chat", err.message);
    } finally {
      setBusyId(null);
    }
  };

  const hire = async (team) => {
    setBusyId(team.id);
    try {
      const { conversationId } = await api.users.hireTeam(team.id);
      await refreshTeams();
      onOpenChat(conversationId);
    } catch (err) {
      Alert.alert("Couldn't do that", err.message);
    } finally {
      setBusyId(null);
    }
  };

  /* Location is the gate for this whole screen — say so plainly. */
  if (!account?.shareLocation) {
    return (
      <Screen>
        <H1 style={{ marginTop: spacing.sm }}>People</H1>
        <Empty
          title="Turn on location first"
          description={`People are matched within ${radiusKm} km of you. Others only ever see a blurred point around ±250 m — never your exact spot.`}
          action={
            <Button
              title="Turn on location"
              loading={locating}
              onPress={async () => {
                setLocating(true);
                const result = await shareLocation();
                setLocating(false);
                if (result.ok) await Promise.all([refreshNearby(), refreshTeams()]);
                else Alert.alert("Location needed", result.message);
              }}
            />
          }
        />
      </Screen>
    );
  }

  return (
    <Screen
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          tintColor={colors.primary}
          onRefresh={async () => {
            setRefreshing(true);
            await Promise.all([refreshNearby(), refreshTeams()]);
            setRefreshing(false);
          }}
        />
      }
    >
      <H1 style={{ marginTop: spacing.sm }}>People</H1>
      <Muted>Approved acceptors and teams within {radiusKm} km of you.</Muted>

      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          ["people", `Nearby (${nearbyPeople.length})`],
          ["teams", `Teams (${teams.length})`],
        ]}
      />

      {/* ---- People ---- */}
      {tab === "people" ? (
        nearbyPeople.length === 0 ? (
          <Empty
            title="Nobody within range yet"
            description={`Approved acceptors sharing their location within ${radiusKm} km will appear here. On a small network that often means nobody has been approved yet.`}
          />
        ) : (
          nearbyPeople.map((person) => (
            <Card key={person.id} onPress={() => onOpenProfile(person.id)}>
              <Row>
                <Avatar user={person} size={52} />
                <View style={{ flex: 1 }}>
                  <Row gap={6} style={{ flexWrap: "wrap" }}>
                    <H2 style={{ fontSize: 16 }}>{person.name}</H2>
                    <VerifiedBadge verified={person.verified} />
                  </Row>
                  {person.headline ? (
                    <Muted numberOfLines={1}>{person.headline}</Muted>
                  ) : null}
                  <Row gap={spacing.md} style={{ flexWrap: "wrap", marginTop: 2 }}>
                    <Rating value={person.rating} count={person.reviewCount} />
                    <Muted>{person.completedTasks} done</Muted>
                    {person.distanceLabel ? (
                      <Muted style={{ color: colors.primary }}>{person.distanceLabel}</Muted>
                    ) : null}
                  </Row>
                </View>
                {person.hourlyRate ? (
                  <View style={{ alignItems: "flex-end" }}>
                    <Price value={person.hourlyRate} style={{ fontSize: 15 }} />
                    <Muted style={{ fontSize: 11 }}>/hour</Muted>
                  </View>
                ) : null}
              </Row>

              {person.skills?.length > 0 ? (
                <Row gap={6} style={{ flexWrap: "wrap", marginTop: spacing.xs }}>
                  {person.skills.slice(0, 5).map((skill) => (
                    <Badge key={skill} label={skill} color={colors.textMuted} />
                  ))}
                </Row>
              ) : null}

              <Row gap={spacing.sm} style={{ marginTop: spacing.sm }}>
                <Button
                  title="Message"
                  variant="outline"
                  style={{ flex: 1 }}
                  loading={busyId === person.id}
                  onPress={() => message(person.id)}
                />
                <Button
                  title="View profile"
                  variant="ghost"
                  style={{ flex: 1 }}
                  onPress={() => onOpenProfile(person.id)}
                />
              </Row>
            </Card>
          ))
        )
      ) : null}

      {/* ---- Teams ---- */}
      {tab === "teams" ? (
        <>
          {teams.length === 0 ? (
            <Empty
              title="No teams listed nearby"
              description="A team or company can list itself once and be hired as a whole crew."
            />
          ) : (
            teams.map((team) => {
              const mine = team.ownerId === account.id;
              return (
                <Card key={team.id}>
                  <Row>
                    {assetUrl(team.logoUrl) ? (
                      <Avatar user={{ avatarUrl: team.logoUrl, initials: "◫" }} size={52} />
                    ) : (
                      <View
                        style={{
                          width: 52, height: 52, borderRadius: radius.md,
                          backgroundColor: colors.surface3,
                          alignItems: "center", justifyContent: "center",
                        }}
                      >
                        <Text style={{ color: colors.violet, fontSize: 20 }}>◫</Text>
                      </View>
                    )}
                    <View style={{ flex: 1 }}>
                      <Row gap={6} style={{ flexWrap: "wrap" }}>
                        <H2 style={{ fontSize: 16 }}>{team.name}</H2>
                        <Badge
                          label={team.kind === "company" ? "Company" : "Team"}
                          color={colors.violet}
                        />
                        {mine ? <Badge label="Yours" color={colors.primary} /> : null}
                      </Row>
                      {team.tagline ? <Muted numberOfLines={2}>{team.tagline}</Muted> : null}
                      <Row gap={spacing.md} style={{ flexWrap: "wrap", marginTop: 2 }}>
                        <Rating value={team.rating} />
                        <Muted>{team.hires ?? 0} hires</Muted>
                        {team.distanceKm != null ? (
                          <Muted style={{ color: colors.primary }}>{team.distanceKm} km</Muted>
                        ) : null}
                      </Row>
                    </View>
                    {team.rate ? (
                      <View style={{ alignItems: "flex-end" }}>
                        <Price value={team.rate} style={{ fontSize: 15 }} />
                        <Muted style={{ fontSize: 11 }}>/hour</Muted>
                      </View>
                    ) : null}
                  </Row>

                  {team.about ? <Body style={{ fontSize: 14 }}>{team.about}</Body> : null}

                  {team.skills?.length > 0 ? (
                    <Row gap={6} style={{ flexWrap: "wrap" }}>
                      {team.skills.slice(0, 6).map((skill) => (
                        <Badge key={skill} label={skill} color={colors.textMuted} />
                      ))}
                    </Row>
                  ) : null}

                  {team.members?.length > 0 ? (
                    <Muted>
                      {team.members.length} member{team.members.length === 1 ? "" : "s"} ·{" "}
                      {team.members.map((m) => m.name).filter(Boolean).slice(0, 4).join(", ")}
                    </Muted>
                  ) : null}

                  {!mine ? (
                    <Button
                      title={`Hire ${team.name}`}
                      style={{ marginTop: spacing.sm }}
                      loading={busyId === team.id}
                      onPress={() => hire(team)}
                    />
                  ) : null}
                </Card>
              );
            })
          )}

          <ListTeam
            fee={listingFee}
            balance={wallet.balance}
            open={listing}
            onToggle={() => setListing((v) => !v)}
            onListed={async () => {
              setListing(false);
              await Promise.all([refreshTeams(), refreshWallet()]);
            }}
          />
        </>
      ) : null}
    </Screen>
  );
}

/* ------------------------------------------------------------------ */
/* Listing your own team                                               */
/* ------------------------------------------------------------------ */

/**
 * A one-off fee from the simulated wallet, matching the web. Kept collapsed by
 * default so the list of teams stays the point of the tab.
 */
function ListTeam({ fee, balance, open, onToggle, onListed }) {
  const [form, setForm] = useState({ name: "", kind: "team", tagline: "", about: "", skills: "", members: "", rate: "" });
  const [busy, setBusy] = useState(false);
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));

  if (!open) {
    return (
      <Button
        title={`List your own team · ${money(fee)}`}
        variant="outline"
        style={{ marginTop: spacing.sm }}
        onPress={onToggle}
      />
    );
  }

  const affordable = balance >= fee;

  const submit = async () => {
    if (form.name.trim().length < 2) {
      Alert.alert("Name needed", "Give the team a name.");
      return;
    }
    setBusy(true);
    try {
      const data = new FormData();
      data.append("name", form.name.trim());
      data.append("kind", form.kind);
      data.append("tagline", form.tagline.trim());
      data.append("about", form.about.trim());
      data.append("skills", form.skills);
      data.append("members", form.members);
      if (form.rate) data.append("rate", form.rate);
      await api.users.createTeam(data);
      await onListed();
    } catch (err) {
      Alert.alert("Couldn't list that", err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card style={{ marginTop: spacing.sm }}>
      <Row style={{ justifyContent: "space-between" }}>
        <H2>List your team</H2>
        <Text onPress={onToggle} style={{ color: colors.textMuted, fontSize: 13 }}>Cancel</Text>
      </Row>
      <Muted>
        A one-off {money(fee)} from your wallet. Clients within range then see the
        whole crew and can hire you together.
      </Muted>

      {!affordable ? (
        <Muted style={{ color: colors.danger, marginTop: spacing.xs }}>
          Your balance is {money(balance)} — top up in the wallet first.
        </Muted>
      ) : null}

      <View style={{ marginTop: spacing.md }}>
        <Field label="Name">
          <Input value={form.name} onChangeText={set("name")} placeholder="Saveetha Study Crew" />
        </Field>
        <Field label="Tagline">
          <Input value={form.tagline} onChangeText={set("tagline")} placeholder="Assignments, notes and last-minute rescues" />
        </Field>
        <Field label="About">
          <Input
            value={form.about}
            onChangeText={set("about")}
            placeholder="What the team does."
            multiline
            style={{ minHeight: 80, textAlignVertical: "top" }}
          />
        </Field>
        <Field label="Skills" hint="Comma separated.">
          <Input value={form.skills} onChangeText={set("skills")} placeholder="writing, design, tutoring" />
        </Field>
        <Field label="Members" hint="Comma separated names.">
          <Input value={form.members} onChangeText={set("members")} placeholder="Yogesh, Priya, Arun" />
        </Field>
        <Field label="Hourly rate" hint="Optional.">
          <Input
            value={form.rate}
            onChangeText={(v) => set("rate")(v.replace(/\D/g, ""))}
            placeholder="₹ per hour"
            keyboardType="number-pad"
          />
        </Field>
      </View>

      <Button
        title={`Pay ${money(fee)} and list`}
        disabled={!affordable}
        loading={busy}
        onPress={submit}
      />
    </Card>
  );
}
