import React, { useState } from "react";
import { View, Text, RefreshControl, Alert } from "react-native";
import { useStore } from "../store";
import { api } from "../api";
import {
  Screen, H1, H2, Body, Muted, Card, Row, Button, Badge, TagBadge, Empty,
  Loading, Price, Divider, Field, Input,
} from "../ui";
import { colors, spacing, timeAgo, dateShort } from "../theme";

/**
 * The neighbourhood feed. The 3 km cut is made on the server, so everything
 * that arrives here is already within range — the distance on each card is how
 * far away it actually is.
 */
export default function Feed({ onOpenTask, onPostTask }) {
  const { feed, needsLocation, refreshFeed, shareLocation, account } = useStore();
  const [refreshing, setRefreshing] = useState(false);
  const [locating, setLocating] = useState(false);

  const refresh = async () => {
    setRefreshing(true);
    await refreshFeed();
    setRefreshing(false);
  };

  if (needsLocation || !account?.shareLocation) {
    return (
      <Screen>
        <H1 style={{ marginTop: spacing.lg }}>Tasks near you</H1>
        <Card style={{ marginTop: spacing.md, borderColor: `${colors.primary}55`, backgroundColor: `${colors.primary}10` }}>
          <H2>Turn on your location</H2>
          <Body style={{ marginTop: spacing.xs }}>
            SKILL LINK only shows work within 3 km of where you are. Others see an
            approximate area — never your exact position.
          </Body>
          <Button
            title="Enable location"
            style={{ marginTop: spacing.lg }}
            loading={locating}
            onPress={async () => {
              setLocating(true);
              const result = await shareLocation();
              setLocating(false);
              if (!result.ok) Alert.alert("Location needed", result.message);
            }}
          />
        </Card>
      </Screen>
    );
  }

  return (
    <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}>
      <Row style={{ justifyContent: "space-between", marginTop: spacing.sm }}>
        <View>
          <Text style={{ color: colors.primary, fontSize: 11, fontWeight: "800", letterSpacing: 1.5 }}>
            WITHIN 3 KM OF YOU
          </Text>
          <H1>Tasks near you</H1>
        </View>
      </Row>

      <Button title="+ Post a task" onPress={onPostTask} style={{ marginVertical: spacing.sm }} />

      {feed.length === 0 ? (
        <Empty
          title="Nothing posted nearby yet"
          description="No open tasks within 3 km right now. New ones appear here the moment somebody nearby posts them."
        />
      ) : (
        feed.map((task) => (
          <Card key={task.id} onPress={() => onOpenTask(task.id)}>
            <Row style={{ justifyContent: "space-between" }}>
              <TagBadge tag={task.tag} />
              <Muted>{timeAgo(task.createdAt)}</Muted>
            </Row>

            <H2 style={{ marginTop: spacing.xs }}>{task.title}</H2>
            <Muted numberOfLines={2}>{task.description}</Muted>

            {task.skills?.length > 0 && (
              <Row gap={6} style={{ flexWrap: "wrap", marginTop: spacing.xs }}>
                {task.skills.slice(0, 3).map((skill) => (
                  <View
                    key={skill}
                    style={{
                      backgroundColor: colors.surface2, borderRadius: 6,
                      paddingHorizontal: 8, paddingVertical: 3,
                    }}
                  >
                    <Text style={{ color: colors.textMuted, fontSize: 11 }}>{skill}</Text>
                  </View>
                ))}
              </Row>
            )}

            <Divider />
            <Row style={{ justifyContent: "space-between" }}>
              <Price value={task.budget} />
              <Row gap={spacing.md}>
                <Muted>📍 {task.distanceLabel ?? "Nearby"}</Muted>
                <Muted>👥 {task.applicationCount}</Muted>
              </Row>
            </Row>
            <Muted>Due {dateShort(task.dueDate)}</Muted>
          </Card>
        ))
      )}
    </Screen>
  );
}

/* ------------------------------------------------------------------ */
/* Posting                                                             */
/* ------------------------------------------------------------------ */

const TAGS = ["Technical", "Creative", "Manual", "Tutoring", "Consultation", "Delivery", "Household", "Other"];
const MODES = [
  { value: "in_person", label: "In person" },
  { value: "online", label: "Online" },
  { value: "hybrid", label: "Hybrid" },
];
const URGENCIES = [
  { value: "flexible", label: "Flexible" },
  { value: "soon", label: "Soon" },
  { value: "urgent", label: "Urgent" },
];

/**
 * Posting from the phone. The task inherits the phone's GPS fix, which is what
 * makes "post it while standing there" work.
 */
export function PostTask({ onDone, onCancel }) {
  const { account, refreshFeed, refreshTasks } = useStore();
  const [form, setForm] = useState({
    title: "", description: "", tag: "", budget: "",
    days: "3", workMode: "in_person", urgency: "flexible", area: "",
  });
  const [skills, setSkills] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));

  const valid =
    form.title.trim().length >= 5 &&
    form.description.trim().length >= 15 &&
    form.tag &&
    Number(form.budget) > 0;

  const submit = async () => {
    setBusy(true); setError(null);
    try {
      const days = Math.max(1, Number(form.days) || 3);
      const { task } = await api.tasks.create({
        title: form.title.trim(),
        description: form.description.trim(),
        tag: form.tag,
        skills: skills.split(",").map((s) => s.trim()).filter(Boolean),
        budget: Number(form.budget),
        dueDate: new Date(Date.now() + days * 86400000).toISOString(),
        workMode: form.workMode,
        urgency: form.urgency,
        location: account?.location
          ? { ...account.location, label: form.area.trim() || account.location.label }
          : undefined,
      });
      await Promise.all([refreshFeed(), refreshTasks()]);
      onDone(task.id);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };

  return (
    <Screen>
      <Row style={{ justifyContent: "space-between", marginTop: spacing.sm }}>
        <H1>Post a task</H1>
        <Button title="Cancel" variant="ghost" onPress={onCancel} />
      </Row>
      <Muted style={{ marginBottom: spacing.md }}>
        People within 3 km will see this. They see an approximate area, never your exact address.
      </Muted>

      <Card>
        <Field label="Title">
          <Input value={form.title} onChangeText={set("title")} placeholder="Fix the leaking kitchen tap" />
        </Field>

        <Field label="Description" hint={`${form.description.trim().length}/15 characters minimum`}>
          <Input
            value={form.description}
            onChangeText={set("description")}
            placeholder="What needs doing, and anything they should bring."
            multiline
            style={{ height: 100, textAlignVertical: "top" }}
          />
        </Field>

        <Field label="Tag">
          <Row gap={6} style={{ flexWrap: "wrap" }}>
            {TAGS.map((tag) => (
              <View key={tag} style={{ opacity: form.tag === tag ? 1 : 0.45 }}>
                <Text onPress={() => set("tag")(tag)}>
                  <TagBadge tag={tag} />
                </Text>
              </View>
            ))}
          </Row>
        </Field>

        <Field label="Required skills" hint="Comma separated">
          <Input value={skills} onChangeText={setSkills} placeholder="Plumbing, Wiring" />
        </Field>

        <Field label="Budget ₹">
          <Input
            value={form.budget}
            onChangeText={(v) => set("budget")(v.replace(/\D/g, ""))}
            placeholder="1500"
            keyboardType="number-pad"
          />
        </Field>

        <Field label="Due in (days)">
          <Input
            value={form.days}
            onChangeText={(v) => set("days")(v.replace(/\D/g, ""))}
            placeholder="3"
            keyboardType="number-pad"
          />
        </Field>

        <Field label="Work mode">
          <Row gap={6} style={{ flexWrap: "wrap" }}>
            {MODES.map((mode) => (
              <Text key={mode.value} onPress={() => set("workMode")(mode.value)}>
                <Badge
                  label={mode.label}
                  color={form.workMode === mode.value ? colors.primary : colors.textFaint}
                />
              </Text>
            ))}
          </Row>
        </Field>

        <Field label="Urgency">
          <Row gap={6} style={{ flexWrap: "wrap" }}>
            {URGENCIES.map((u) => (
              <Text key={u.value} onPress={() => set("urgency")(u.value)}>
                <Badge
                  label={u.label}
                  color={form.urgency === u.value ? colors.warning : colors.textFaint}
                />
              </Text>
            ))}
          </Row>
        </Field>

        <Field label="Area name (optional)" hint="A landmark helps. Don't put your full address." error={error}>
          <Input value={form.area} onChangeText={set("area")} placeholder="Anna Nagar, near the bus stop" />
        </Field>

        <Button title="Post task" onPress={submit} disabled={!valid} loading={busy} />
      </Card>
    </Screen>
  );
}
