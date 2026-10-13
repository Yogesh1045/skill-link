import React, { useState } from "react";
import { View, Text, RefreshControl } from "react-native";
import { useStore } from "../store";
import {
  Screen, H1, H2, Muted, Card, Row, Button, StatusBadge, ProgressBar, Empty, Price, Divider,
} from "../ui";
import { colors, spacing, timeAgo } from "../theme";

/**
 * Both sides of the ledger: work you posted, and work you took on. The status
 * bar sits on every card so progress reads at a glance.
 */
export default function MyTasks({ onOpenTask }) {
  const { myTasks, assignedTasks, refreshTasks } = useStore();
  const [tab, setTab] = useState("posted");
  const [refreshing, setRefreshing] = useState(false);

  const list = tab === "posted" ? myTasks : assignedTasks;

  return (
    <Screen
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          tintColor={colors.primary}
          onRefresh={async () => { setRefreshing(true); await refreshTasks(); setRefreshing(false); }}
        />
      }
    >
      <H1 style={{ marginTop: spacing.sm }}>My tasks</H1>

      <Row gap={spacing.sm} style={{ marginVertical: spacing.sm }}>
        <Button
          title={`Posted (${myTasks.length})`}
          variant={tab === "posted" ? "primary" : "outline"}
          style={{ flex: 1 }}
          onPress={() => setTab("posted")}
        />
        <Button
          title={`Working on (${assignedTasks.length})`}
          variant={tab === "working" ? "primary" : "outline"}
          style={{ flex: 1 }}
          onPress={() => setTab("working")}
        />
      </Row>

      {list.length === 0 ? (
        <Empty
          title={tab === "posted" ? "You haven't posted anything yet" : "No work assigned to you"}
          description={
            tab === "posted"
              ? "Post a task and everyone within 3 km with the right skills will see it."
              : "Apply for tasks near you. Once a poster hires you, the task lands here with its progress steps."
          }
        />
      ) : (
        list.map((task) => (
          <Card key={task.id} onPress={() => onOpenTask(task.id)}>
            <Row style={{ justifyContent: "space-between" }}>
              <H2 style={{ fontSize: 16, flex: 1 }}>{task.title}</H2>
              <StatusBadge status={task.status} />
            </Row>

            <Muted>
              {tab === "posted"
                ? task.acceptor
                  ? `${task.acceptor.name} is on it`
                  : `${task.applicationCount} application${task.applicationCount === 1 ? "" : "s"}`
                : `for ${task.poster?.name}`}
              {" · "}{timeAgo(task.createdAt)}
            </Muted>

            {task.acceptorId ? (
              <View style={{ marginTop: spacing.sm }}>
                <ProgressBar milestones={task.milestones} progress={task.progress} />
              </View>
            ) : null}

            {task.overdueCount > 0 ? (
              <Text style={{ color: colors.danger, fontSize: 12, fontWeight: "700", marginTop: spacing.sm }}>
                {task.overdueCount} step{task.overdueCount === 1 ? "" : "s"} overdue
              </Text>
            ) : null}

            {tab === "working" && task.milestones.length > 0 && !task.milestonesAgreed ? (
              <Text style={{ color: colors.primary, fontSize: 12, fontWeight: "700", marginTop: spacing.sm }}>
                Waiting on you to agree to the steps.
              </Text>
            ) : null}

            <Divider />
            <Row style={{ justifyContent: "space-between" }}>
              <Price value={task.budget} />
              {task.escrow?.funded && !task.escrow.releasedAt ? (
                <Muted style={{ color: colors.warning }}>In escrow</Muted>
              ) : null}
            </Row>
          </Card>
        ))
      )}
    </Screen>
  );
}
