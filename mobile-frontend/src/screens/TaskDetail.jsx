import React, { useState, useEffect, useCallback } from "react";
import { View, Text, Image, Alert, Linking, RefreshControl } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { useStore } from "../store";
import { api, asUpload, assetUrl } from "../api";
import { on } from "../socket";
import {
  Screen, H1, H2, Body, Muted, Card, Row, Button, Badge, TagBadge, StatusBadge,
  Avatar, Rating, VerifiedBadge, StrikeBadge, ProgressBar, Loading, Divider,
  Field, Input, Price,
} from "../ui";
import { colors, spacing, radius, money, timeAgo, dateShort, milestoneColors } from "../theme";

/**
 * One task on the phone: the progress status bar, submitting proof with the
 * camera, approvals, the TOO LATE and SCAM/FRAUD reports, and escrow.
 *
 * This is the screen the blueprint really cares about — an acceptor standing in
 * front of the work, photographing it and handing it in step by step.
 */
export default function TaskDetail({ taskId, onBack, onOpenChat, onOpenProfile }) {
  const { refreshTasks, refreshWallet, wallet } = useStore();
  const [task, setTask] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const { task: next } = await api.tasks.one(taskId);
      setTask(next);
    } catch (err) {
      Alert.alert("Couldn't load that task", err.message);
    } finally {
      setLoading(false);
    }
  }, [taskId]);

  useEffect(() => { load(); }, [load]);

  // The other side approving a step shows up here without a pull-to-refresh.
  useEffect(() => on("task:update", (incoming) => {
    if (incoming?.id === taskId) setTask(incoming);
  }), [taskId]);

  const after = async (next) => {
    if (next) setTask(next); else await load();
    refreshTasks();
    refreshWallet();
  };

  if (loading) return <Screen><Loading label="Loading task…" /></Screen>;
  if (!task) return <Screen><Button title="Back" variant="outline" onPress={onBack} /></Screen>;

  const other = task.isOwner ? task.acceptor : task.poster;

  return (
    <Screen refreshControl={
      <RefreshControl
        refreshing={refreshing}
        tintColor={colors.primary}
        onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }}
      />
    }>
      <Button title="← Back" variant="ghost" onPress={onBack} style={{ alignSelf: "flex-start" }} />

      {/* Header */}
      <Card>
        <Row gap={6} style={{ flexWrap: "wrap" }}>
          <TagBadge tag={task.tag} />
          <StatusBadge status={task.status} />
          {task.urgency !== "flexible" && (
            <Badge label={task.urgency} color={task.urgency === "urgent" ? colors.danger : colors.warning} />
          )}
        </Row>

        <H1 style={{ fontSize: 22, marginTop: spacing.sm }}>{task.title}</H1>
        <Body style={{ marginTop: spacing.xs }}>{task.description}</Body>

        {task.skills?.length > 0 && (
          <Row gap={6} style={{ flexWrap: "wrap", marginTop: spacing.sm }}>
            {task.skills.map((skill) => (
              <View key={skill} style={{ backgroundColor: colors.surface2, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 }}>
                <Text style={{ color: colors.textMuted, fontSize: 11 }}>{skill}</Text>
              </View>
            ))}
          </Row>
        )}

        <Divider />
        <Row style={{ justifyContent: "space-between" }}>
          <View><Muted>Budget</Muted><Price value={task.budget} /></View>
          <View><Muted>Due</Muted><Body>{dateShort(task.dueDate)}</Body></View>
          <View><Muted>Distance</Muted><Body>{task.distanceLabel ?? "Nearby"}</Body></View>
        </Row>
        {task.location?.approximate && (
          <Muted style={{ marginTop: spacing.sm, fontStyle: "italic" }}>
            Location shown is approximate (±250 m)
          </Muted>
        )}
      </Card>

      {/* Who */}
      {other && (
        <Card onPress={() => onOpenProfile(other.id)}>
          <Muted>{task.isOwner ? "WORKING ON IT" : "POSTED BY"}</Muted>
          <Row style={{ marginTop: spacing.xs }}>
            <Avatar user={other} size={48} />
            <View style={{ flex: 1 }}>
              <Row gap={6} style={{ flexWrap: "wrap" }}>
                <H2>{other.name}</H2>
                <VerifiedBadge verified={other.verified} />
                <StrikeBadge strikes={other.strikes} />
              </Row>
              <Rating value={other.rating} count={other.reviewCount} />
            </View>
          </Row>
        </Card>
      )}

      {/*
        Somebody else got it. Shown only to a bystander — the poster and the
        person doing the work both get the status bar below instead. Without
        this the screen looks like an open task that has simply lost its apply
        button, and the reason is left to guesswork.
      */}
      {task.acceptorId && !task.isOwner && !task.isAcceptor ? (
        <Card>
          <Text style={{ color: colors.text, fontWeight: "700", fontSize: 15 }}>
            Already assigned to someone else
          </Text>
          <Muted style={{ marginTop: 6 }}>
            The poster picked another applicant. Tasks near you are still open — pull
            down on the feed to refresh.
          </Muted>
        </Card>
      ) : null}

      {/* Progress */}
      {task.acceptorId ? <StatusBarSection task={task} onChange={after} /> : null}

      {/* Applications, poster's view */}
      {task.isOwner && task.status === "open" ? (
        <Applications task={task} onChange={after} onOpenProfile={onOpenProfile} />
      ) : null}

      {/* Apply, acceptor's view */}
      {!task.isOwner && task.status === "open" ? <Apply task={task} onChange={after} /> : null}

      {/* Money */}
      {task.isOwner && task.acceptorId ? (
        <Escrow task={task} onChange={after} balance={wallet.balance} />
      ) : null}

      {/* Reports */}
      {(task.isOwner || task.isAcceptor) && task.acceptorId ? (
        <Reports task={task} onChange={after} />
      ) : null}

      {task.conversationId ? (
        <Button title="Open conversation" variant="outline" onPress={() => onOpenChat(task.conversationId)} />
      ) : null}
    </Screen>
  );
}

/* ------------------------------------------------------------------ */
/* Status bar                                                          */
/* ------------------------------------------------------------------ */

function StatusBarSection({ task, onChange }) {
  const [editing, setEditing] = useState(false);

  return (
    <Card>
      <Row style={{ justifyContent: "space-between" }}>
        <H2>Progress</H2>
        {task.isOwner && task.status !== "completed" ? (
          <Button
            title={editing ? "Cancel" : task.milestones.length ? "Edit steps" : "Set steps"}
            variant="ghost"
            onPress={() => setEditing((e) => !e)}
          />
        ) : null}
      </Row>

      <Muted>
        {task.milestonesAgreed
          ? "Both sides agreed these steps."
          : task.milestones.length
            ? "Waiting for the acceptor to agree to these steps."
            : "The poster sets the steps and how long each one gets."}
      </Muted>

      {editing ? (
        <MilestoneEditor task={task} onDone={(next) => { setEditing(false); onChange(next); }} />
      ) : (
        <>
          <View style={{ marginTop: spacing.md }}>
            <ProgressBar milestones={task.milestones} progress={task.progress} />
          </View>

          {task.lateCount > 0 && (
            <View
              style={{
                marginTop: spacing.md, padding: spacing.md, borderRadius: radius.md,
                backgroundColor: `${colors.danger}18`, borderWidth: 1, borderColor: `${colors.danger}44`,
              }}
            >
              <Text style={{ color: colors.text, fontSize: 13 }}>
                {task.lateCount} deadline{task.lateCount === 1 ? "" : "s"} missed on this task.
                {task.canMarkNotApproved ? " You can now mark steps as not approved." : ""}
              </Text>
            </View>
          )}

          {task.milestones.map((milestone, index) => (
            <MilestoneRow
              key={milestone.id}
              task={task}
              milestone={milestone}
              index={index}
              onChange={onChange}
            />
          ))}

          {task.isAcceptor && task.milestones.length > 0 && !task.milestonesAgreed ? (
            <View style={{ marginTop: spacing.md }}>
              <Muted style={{ marginBottom: spacing.sm }}>
                Happy with these steps and timings? Agreeing starts the clock on each one.
              </Muted>
              <Button
                title="Agree to these steps"
                onPress={async () => {
                  try { onChange((await api.tasks.agreeMilestones(task.id)).task); }
                  catch (err) { Alert.alert("Couldn't agree", err.message); }
                }}
              />
            </View>
          ) : null}
        </>
      )}
    </Card>
  );
}

function MilestoneEditor({ task, onDone }) {
  const [rows, setRows] = useState(
    task.milestones.length
      ? task.milestones.map((m) => ({ id: m.id, title: m.title, durationHours: String(m.durationHours) }))
      : [{ id: "", title: "", durationHours: "24" }],
  );
  const [busy, setBusy] = useState(false);

  const update = (index, key, value) =>
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, [key]: value } : r)));

  return (
    <View style={{ marginTop: spacing.md, gap: spacing.md }}>
      {rows.map((row, index) => (
        <View
          key={index}
          style={{
            padding: spacing.md, borderRadius: radius.md,
            backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.border,
          }}
        >
          <Row style={{ justifyContent: "space-between", marginBottom: spacing.sm }}>
            <Text style={{ color: colors.primary, fontSize: 11, fontWeight: "800" }}>STEP {index + 1}</Text>
            {rows.length > 1 ? (
              <Text
                onPress={() => setRows((prev) => prev.filter((_, i) => i !== index))}
                style={{ color: colors.textMuted }}
              >
                Remove
              </Text>
            ) : null}
          </Row>
          <Input
            value={row.title}
            onChangeText={(v) => update(index, "title", v)}
            placeholder="What happens in this step"
          />
          <Row style={{ marginTop: spacing.sm }}>
            <Muted>Hours allowed</Muted>
            <Input
              style={{ width: 80 }}
              value={row.durationHours}
              onChangeText={(v) => update(index, "durationHours", v.replace(/\D/g, ""))}
              keyboardType="number-pad"
            />
          </Row>
        </View>
      ))}

      <Button
        title="+ Add a step"
        variant="outline"
        onPress={() => setRows((prev) => [...prev, { id: "", title: "", durationHours: "24" }])}
      />

      <Button
        title="Save progress steps"
        loading={busy}
        disabled={!rows.every((r) => r.title.trim())}
        onPress={async () => {
          setBusy(true);
          try {
            const { task: next } = await api.tasks.setMilestones(
              task.id,
              rows.map((r) => ({
                id: r.id || undefined,
                title: r.title.trim(),
                durationHours: Number(r.durationHours) || 24,
              })),
            );
            onDone(next);
          } catch (err) { Alert.alert("Couldn't save", err.message); }
          finally { setBusy(false); }
        }}
      />
    </View>
  );
}

const milestoneLabels = {
  pending: "Not started",
  submitted: "Awaiting approval",
  approved: "Approved",
  rejected: "Not approved",
};

function MilestoneRow({ task, milestone, index, onChange }) {
  const [busy, setBusy] = useState(false);
  const latest = milestone.proofs?.[milestone.proofs.length - 1];
  const overdue = milestone.overdue && milestone.status !== "approved";

  /**
   * Proof straight from the camera — the shortest path from "I finished it" to
   * the poster seeing it.
   */
  const submitProof = async (fromCamera) => {
    const permission = fromCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (permission.status !== "granted") {
      Alert.alert("Permission needed", "Allow camera and photo access to submit proof.");
      return;
    }

    const picker = fromCamera ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync;
    const result = await picker({
      mediaTypes: ImagePicker.MediaTypeOptions.All,
      quality: 0.7,
    });
    if (result.canceled) return;

    setBusy(true);
    try {
      const data = new FormData();
      data.append("note", `Submitted ${milestone.title}`);
      result.assets.forEach((asset) => data.append("proof", asUpload(asset)));
      const { task: next } = await api.tasks.submitProof(task.id, milestone.id, data);
      onChange(next);
    } catch (err) { Alert.alert("Couldn't submit", err.message); }
    finally { setBusy(false); }
  };

  return (
    <View
      style={{
        marginTop: spacing.md, padding: spacing.md, borderRadius: radius.md,
        backgroundColor: overdue ? `${colors.danger}12` : colors.surface2,
        borderWidth: 1, borderColor: overdue ? `${colors.danger}55` : colors.border,
      }}
    >
      <Row style={{ justifyContent: "space-between" }}>
        <Text style={{ color: colors.text, fontWeight: "700", flex: 1 }}>
          {index + 1}. {milestone.title}
        </Text>
        <Badge label={milestoneLabels[milestone.status]} color={milestoneColors[milestone.status]} />
      </Row>

      <Muted style={{ marginTop: 4 }}>
        {milestone.durationHours}h allowed ·{" "}
        {milestone.dueAt
          ? overdue ? `overdue since ${timeAgo(milestone.dueAt)}` : `due ${timeAgo(milestone.dueAt)}`
          : "no deadline"}
      </Muted>

      {milestone.rejectionNote ? (
        <Text style={{ color: colors.danger, fontSize: 12, marginTop: spacing.sm }}>
          Not approved: {milestone.rejectionNote}
        </Text>
      ) : null}

      {milestone.amendRequest ? (
        <Text style={{ color: colors.warning, fontSize: 12, marginTop: spacing.sm }}>
          Change requested: {milestone.amendRequest.note}
        </Text>
      ) : null}

      {/* What was handed in */}
      {latest ? (
        <View style={{ marginTop: spacing.sm }}>
          <Muted>Submitted {timeAgo(latest.submittedAt)}{latest.late ? " — after the deadline" : ""}</Muted>
          {latest.note ? <Body style={{ marginTop: 2 }}>{latest.note}</Body> : null}
          {latest.meetingLink ? (
            <Text onPress={() => Linking.openURL(latest.meetingLink)} style={{ color: colors.primary, marginTop: 4 }}>
              Open meeting link
            </Text>
          ) : null}
          {latest.files?.length > 0 && (
            <Row gap={6} style={{ flexWrap: "wrap", marginTop: spacing.sm }}>
              {latest.files.map((file) =>
                file.kind === "image" ? (
                  <Image
                    key={file.id}
                    source={{ uri: assetUrl(file.url) }}
                    style={{ width: 72, height: 72, borderRadius: radius.sm }}
                  />
                ) : (
                  <View
                    key={file.id}
                    style={{
                      width: 72, height: 72, borderRadius: radius.sm, backgroundColor: colors.surface3,
                      alignItems: "center", justifyContent: "center",
                    }}
                  >
                    <Text style={{ color: colors.textMuted, fontSize: 11 }}>{file.kind}</Text>
                  </View>
                ),
              )}
            </Row>
          )}
        </View>
      ) : null}

      {/* Actions */}
      {task.isAcceptor && milestone.status !== "approved" && task.milestonesAgreed ? (
        <View style={{ marginTop: spacing.md, gap: spacing.sm }}>
          <Row gap={spacing.sm}>
            <Button title="📷 Camera" onPress={() => submitProof(true)} loading={busy} style={{ flex: 1 }} />
            <Button title="Gallery" variant="outline" onPress={() => submitProof(false)} style={{ flex: 1 }} />
          </Row>
          <AmendButton task={task} milestone={milestone} onChange={onChange} />
        </View>
      ) : null}

      {task.isOwner && milestone.status === "submitted" ? (
        <Row gap={spacing.sm} style={{ marginTop: spacing.md }}>
          <Button
            title="Approve"
            variant="success"
            style={{ flex: 1 }}
            onPress={async () => {
              try { onChange((await api.tasks.approveMilestone(task.id, milestone.id)).task); }
              catch (err) { Alert.alert("Couldn't approve", err.message); }
            }}
          />
          <Button
            title="Not approved"
            variant="danger"
            style={{ flex: 1 }}
            onPress={() =>
              Alert.prompt
                ? Alert.prompt("Why not?", "They'll see this.", async (note) => {
                    try { onChange((await api.tasks.rejectMilestone(task.id, milestone.id, note ?? "")).task); }
                    catch (err) { Alert.alert("Couldn't do that", err.message); }
                  })
                : rejectWithoutPrompt()
            }
          />
        </Row>
      ) : null}
    </View>
  );

  // Alert.prompt is iOS-only, so Android gets a confirm and a generic note.
  async function rejectWithoutPrompt() {
    Alert.alert("Mark not approved?", "They can resubmit this step.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Mark not approved",
        style: "destructive",
        onPress: async () => {
          try {
            onChange((await api.tasks.rejectMilestone(task.id, milestone.id, "Needs another pass.")).task);
          } catch (err) { Alert.alert("Couldn't do that", err.message); }
        },
      },
    ]);
  }
}

function AmendButton({ task, milestone, onChange }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [hours, setHours] = useState("");

  if (!open) return <Button title="Ask for a change" variant="outline" onPress={() => setOpen(true)} />;

  return (
    <View style={{ gap: spacing.sm }}>
      <Input
        value={note}
        onChangeText={setNote}
        placeholder="The part has to be ordered, so this needs longer."
        multiline
        style={{ height: 70, textAlignVertical: "top" }}
      />
      <Input
        value={hours}
        onChangeText={(v) => setHours(v.replace(/\D/g, ""))}
        placeholder="Hours you'd need"
        keyboardType="number-pad"
      />
      <Row gap={spacing.sm}>
        <Button title="Cancel" variant="ghost" onPress={() => setOpen(false)} style={{ flex: 1 }} />
        <Button
          title="Send"
          style={{ flex: 1 }}
          disabled={!note.trim()}
          onPress={async () => {
            try {
              const { task: next } = await api.tasks.requestAmend(task.id, milestone.id, {
                note, suggestedHours: hours ? Number(hours) : undefined,
              });
              setOpen(false);
              onChange(next);
            } catch (err) { Alert.alert("Couldn't send", err.message); }
          }}
        />
      </Row>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Applications                                                        */
/* ------------------------------------------------------------------ */

function Applications({ task, onChange, onOpenProfile }) {
  const pending = (task.applications ?? []).filter((a) => a.status === "pending");

  return (
    <Card>
      <H2>Applications ({pending.length})</H2>
      {pending.length === 0 ? (
        <Muted>Nobody has applied yet. Approved people within 3 km see this in their feed.</Muted>
      ) : (
        pending.map((application) => (
          <View
            key={application.id}
            style={{
              marginTop: spacing.md, padding: spacing.md, borderRadius: radius.md,
              backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.border,
            }}
          >
            <Row>
              <Avatar user={application.user} size={40} />
              <View style={{ flex: 1 }}>
                <Text
                  onPress={() => onOpenProfile(application.userId)}
                  style={{ color: colors.text, fontWeight: "700" }}
                >
                  {application.user?.name}
                </Text>
                <Row gap={spacing.sm} style={{ flexWrap: "wrap" }}>
                  <Rating value={application.user?.rating} count={application.user?.reviewCount} />
                  <Muted>{application.user?.distanceLabel}</Muted>
                </Row>
              </View>
            </Row>

            {application.message ? <Body style={{ marginTop: spacing.sm }}>{application.message}</Body> : null}
            {application.quote != null ? (
              <Muted style={{ marginTop: 4 }}>Quoted {money(application.quote)}</Muted>
            ) : null}

            <Row gap={spacing.sm} style={{ marginTop: spacing.md }}>
              <Button
                title="Hire"
                style={{ flex: 1 }}
                onPress={async () => {
                  try { await api.tasks.decide(task.id, application.id, "accept"); onChange(); }
                  catch (err) { Alert.alert("Couldn't hire", err.message); }
                }}
              />
              <Button
                title="Decline"
                variant="ghost"
                style={{ flex: 1 }}
                onPress={async () => {
                  await api.tasks.decide(task.id, application.id, "decline");
                  onChange();
                }}
              />
            </Row>
          </View>
        ))
      )}
    </Card>
  );
}

function Apply({ task, onChange }) {
  const { account } = useStore();
  const [message, setMessage] = useState("");
  const [quote, setQuote] = useState("");
  const [busy, setBusy] = useState(false);

  if (task.viewerHasApplied) {
    return (
      <Card style={{ borderColor: `${colors.success}55`, backgroundColor: `${colors.success}10` }}>
        <H2 style={{ color: colors.success }}>You've applied</H2>
        <Muted>You'll hear as soon as they decide.</Muted>
      </Card>
    );
  }

  const approved = account?.verification?.status === "approved" || account?.isAdmin;

  return (
    <Card>
      <H2>Want this task?</H2>
      {!approved ? (
        <Muted>Your acceptor details need admin approval before you can apply.</Muted>
      ) : (
        <>
          <Input
            style={{ marginTop: spacing.sm, height: 80, textAlignVertical: "top" }}
            value={message}
            onChangeText={setMessage}
            placeholder="Why you're a good fit, and when you can start."
            multiline
          />
          <Input
            style={{ marginTop: spacing.sm }}
            value={quote}
            onChangeText={(v) => setQuote(v.replace(/\D/g, ""))}
            placeholder={`Your quote (budget ${money(task.budget)})`}
            keyboardType="number-pad"
          />
          <Button
            title="Apply for this task"
            style={{ marginTop: spacing.md }}
            loading={busy}
            onPress={async () => {
              setBusy(true);
              try {
                await api.tasks.apply(task.id, { message, quote: quote ? Number(quote) : undefined });
                onChange();
              } catch (err) { Alert.alert("Couldn't apply", err.message); }
              finally { setBusy(false); }
            }}
          />
        </>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Escrow                                                              */
/* ------------------------------------------------------------------ */

function Escrow({ task, onChange, balance }) {
  const [busy, setBusy] = useState(false);
  const allApproved = task.milestones.length > 0 && task.milestones.every((m) => m.status === "approved");

  return (
    <Card>
      <H2>Payment</H2>
      {!task.escrow?.funded ? (
        <>
          <Muted>
            Put {money(task.budget)} into escrow so they know the money is there. It
            only moves once you approve every step.
          </Muted>
          <Muted style={{ marginTop: 4 }}>Your balance: {money(balance)}</Muted>
          <Button
            title={`Hold ${money(task.budget)} in escrow`}
            style={{ marginTop: spacing.md }}
            loading={busy}
            onPress={async () => {
              setBusy(true);
              try { await api.tasks.fundEscrow(task.id); onChange(); }
              catch (err) { Alert.alert("Couldn't fund escrow", err.message); }
              finally { setBusy(false); }
            }}
          />
        </>
      ) : task.escrow.releasedAt ? (
        <Muted style={{ color: colors.success }}>
          Paid {money(task.escrow.amount)} to {task.acceptor?.name}
        </Muted>
      ) : (
        <>
          <Muted>
            {money(task.escrow.amount)} is held in escrow.
            {allApproved ? "" : " Approve every step to release it."}
          </Muted>
          <Button
            title="Release payment"
            variant="success"
            style={{ marginTop: spacing.md }}
            disabled={!allApproved}
            loading={busy}
            onPress={async () => {
              setBusy(true);
              try { await api.tasks.releaseEscrow(task.id); onChange(); }
              catch (err) { Alert.alert("Couldn't release", err.message); }
              finally { setBusy(false); }
            }}
          />
        </>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* TOO LATE and SCAM / FRAUD                                           */
/* ------------------------------------------------------------------ */

function Reports({ task, onChange }) {
  const [kind, setKind] = useState(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      await api.tasks.report(task.id, kind, reason);
      Alert.alert(
        "Reported",
        kind === "too_late"
          ? "Their rating takes a hit. Three of these becomes a strike."
          : "Sent to the admin for review.",
      );
      setKind(null); setReason("");
      onChange();
    } catch (err) { Alert.alert("Couldn't report", err.message); }
    finally { setBusy(false); }
  };

  if (kind) {
    return (
      <Card>
        <H2>{kind === "too_late" ? "Report for being too late" : "Report scam or fraud"}</H2>
        <Muted style={{ marginTop: spacing.xs }}>
          {kind === "too_late"
            ? "This dents their rating right away. Three reports become a strike, and three strikes ban the account."
            : "This goes to the admin, who decides. If upheld it's a strike and a fine that grows with each one."}
        </Muted>
        <Input
          style={{ marginTop: spacing.md, height: 90, textAlignVertical: "top" }}
          value={reason}
          onChangeText={setReason}
          placeholder="What happened. Be specific."
          multiline
        />
        <Row gap={spacing.sm} style={{ marginTop: spacing.md }}>
          <Button title="Cancel" variant="ghost" style={{ flex: 1 }} onPress={() => setKind(null)} />
          <Button
            title="File report"
            variant="danger"
            style={{ flex: 1 }}
            loading={busy}
            disabled={kind === "scam" && reason.trim().length < 10}
            onPress={submit}
          />
        </Row>
      </Card>
    );
  }

  return (
    <Card>
      <H2>Something wrong?</H2>
      <View style={{ gap: spacing.sm, marginTop: spacing.sm }}>
        <Button
          title="Report too late"
          variant="outline"
          disabled={!task.canReportLate}
          onPress={() => setKind("too_late")}
        />
        {!task.canReportLate ? (
          <Muted>Nothing is overdue yet — this unlocks the moment a step passes its deadline.</Muted>
        ) : null}
        <Button title="Report scam or fraud" variant="danger" onPress={() => setKind("scam")} />
      </View>
    </Card>
  );
}
