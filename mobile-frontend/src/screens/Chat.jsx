import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  View, Text, Image, FlatList, KeyboardAvoidingView, Platform, Alert, RefreshControl,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import { useStore } from "../store";
import { api, asUpload, assetUrl } from "../api";
import { on, emit } from "../socket";
import {
  Screen, H1, H2, Body, Muted, Card, Row, Button, Avatar, Input, Empty, Loading, Divider,
} from "../ui";
import { colors, spacing, radius, timeAgo } from "../theme";

/** The list of conversations. */
export function Conversations({ onOpen }) {
  const { conversations, refreshChat } = useStore();
  const [refreshing, setRefreshing] = useState(false);

  return (
    <Screen
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          tintColor={colors.primary}
          onRefresh={async () => { setRefreshing(true); await refreshChat(); setRefreshing(false); }}
        />
      }
    >
      <H1 style={{ marginTop: spacing.sm }}>Messages</H1>

      {conversations.length === 0 ? (
        <Empty
          title="No conversations yet"
          description="A chat opens automatically when a poster hires someone for a task."
        />
      ) : (
        conversations.map((conversation) => (
          <Card key={conversation.id} onPress={() => onOpen(conversation.id)}>
            <Row>
              <Avatar user={conversation.with} size={44} />
              <View style={{ flex: 1 }}>
                <Row style={{ justifyContent: "space-between" }}>
                  <H2 style={{ fontSize: 16 }}>{conversation.with?.name}</H2>
                  <Muted>{timeAgo(conversation.lastMessageAt)}</Muted>
                </Row>
                <Text style={{ color: colors.primary, fontSize: 12 }} numberOfLines={1}>
                  {conversation.taskTitle}
                </Text>
                <Muted numberOfLines={1}>{conversation.lastMessage}</Muted>
              </View>
              {conversation.unread > 0 ? (
                <View
                  style={{
                    minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6,
                    backgroundColor: colors.primary, alignItems: "center", justifyContent: "center",
                  }}
                >
                  <Text style={{ color: colors.onPrimary, fontSize: 11, fontWeight: "800" }}>
                    {conversation.unread}
                  </Text>
                </View>
              ) : null}
            </Row>
          </Card>
        ))
      )}
    </Screen>
  );
}

/**
 * A single thread. Proof submitted against a milestone appears here too, so the
 * conversation stays the whole record of what happened.
 */
export function Thread({ conversationId, onBack, onOpenTask }) {
  const { account, refreshChat } = useStore();
  const [messages, setMessages] = useState([]);
  const [header, setHeader] = useState(null);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const listRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const result = await api.chat.thread(conversationId);
      setMessages(result.messages);
      setHeader(result.conversation);
      refreshChat();
    } catch (err) {
      Alert.alert("Couldn't open that", err.message);
    } finally {
      setLoading(false);
    }
  }, [conversationId, refreshChat]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    emit("conversation:join", conversationId);
    const off = on("message:new", (message) => {
      if (message.conversationId !== conversationId) return;
      setMessages((prev) =>
        prev.some((m) => m.id === message.id)
          ? prev
          : [...prev, { ...message, isOwn: message.senderId === account?.id }],
      );
    });
    return () => { emit("conversation:leave", conversationId); off && off(); };
  }, [conversationId, account?.id]);

  const send = async () => {
    if (!draft.trim() || sending) return;
    setSending(true);
    try {
      await api.chat.send(conversationId, draft.trim());
      setDraft("");
    } catch (err) { Alert.alert("Couldn't send", err.message); }
    finally { setSending(false); }
  };

  const attach = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (permission.status !== "granted") return;
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.All,
      quality: 0.7,
    });
    if (result.canceled) return;

    setSending(true);
    try {
      const data = new FormData();
      data.append("body", draft.trim());
      result.assets.forEach((asset) => data.append("attachments", asUpload(asset, "attachments")));
      await api.chat.send(conversationId, data);
      setDraft("");
    } catch (err) { Alert.alert("Couldn't send", err.message); }
    finally { setSending(false); }
  };

  if (loading) return <Screen><Loading /></Screen>;

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.background }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={90}
    >
      {/* Header */}
      <Row
        style={{
          paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
          borderBottomWidth: 1, borderBottomColor: colors.border,
        }}
      >
        <Text onPress={onBack} style={{ color: colors.primary, fontSize: 16 }}>←</Text>
        <Avatar user={header?.with} size={36} />
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, fontWeight: "700" }}>{header?.with?.name}</Text>
          <Text style={{ color: colors.primary, fontSize: 11 }} numberOfLines={1}>
            {header?.taskTitle}
          </Text>
        </View>
        {header?.taskId ? (
          <Text onPress={() => onOpenTask(header.taskId)} style={{ color: colors.primary, fontSize: 12 }}>
            Task
          </Text>
        ) : null}
      </Row>

      <FlatList
        ref={listRef}
        data={messages}
        keyExtractor={(m) => m.id}
        contentContainerStyle={{ padding: spacing.lg, gap: spacing.sm }}
        onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
        renderItem={({ item }) => <Bubble message={item} />}
      />

      <Row
        style={{
          padding: spacing.md, borderTopWidth: 1, borderTopColor: colors.border,
        }}
      >
        <Text onPress={attach} style={{ color: colors.textMuted, fontSize: 20, paddingHorizontal: 4 }}>＋</Text>
        <Input
          style={{ flex: 1 }}
          value={draft}
          onChangeText={setDraft}
          placeholder="Write a message…"
          onSubmitEditing={send}
        />
        <Button title="Send" onPress={send} loading={sending} />
      </Row>
    </KeyboardAvoidingView>
  );
}

function Bubble({ message }) {
  if (message.kind === "system") {
    return (
      <View style={{ alignSelf: "center", backgroundColor: colors.surface2, borderRadius: radius.pill, paddingHorizontal: spacing.md, paddingVertical: 6 }}>
        <Text style={{ color: colors.textMuted, fontSize: 12, textAlign: "center" }}>{message.body}</Text>
      </View>
    );
  }

  const own = message.isOwn;
  const isProof = message.kind === "proof";

  return (
    <View
      style={{
        alignSelf: own ? "flex-end" : "flex-start",
        maxWidth: "82%",
        backgroundColor: isProof ? `${colors.success}18` : own ? colors.primary : colors.surface2,
        borderRadius: radius.lg,
        borderWidth: isProof ? 1 : 0,
        borderColor: `${colors.success}55`,
        padding: spacing.md,
      }}
    >
      {isProof ? (
        <Text style={{ color: colors.success, fontSize: 10, fontWeight: "800", marginBottom: 4 }}>
          PROGRESS: {message.meta?.milestoneTitle?.toUpperCase()}
        </Text>
      ) : null}

      {message.body ? (
        <Text style={{ color: own && !isProof ? colors.onPrimary : colors.text, fontSize: 15 }}>
          {message.body}
        </Text>
      ) : null}

      {message.attachments?.length > 0 && (
        <Row gap={6} style={{ flexWrap: "wrap", marginTop: spacing.sm }}>
          {message.attachments.map((file) =>
            file.kind === "image" ? (
              <Image
                key={file.id}
                source={{ uri: assetUrl(file.url) }}
                style={{ width: 110, height: 110, borderRadius: radius.sm }}
              />
            ) : (
              <View
                key={file.id}
                style={{
                  width: 110, height: 110, borderRadius: radius.sm, backgroundColor: colors.surface3,
                  alignItems: "center", justifyContent: "center",
                }}
              >
                <Text style={{ color: colors.textMuted, fontSize: 11 }}>{file.kind}</Text>
              </View>
            ),
          )}
        </Row>
      )}

      <Text
        style={{
          color: own && !isProof ? `${colors.onPrimary}aa` : colors.textFaint,
          fontSize: 10,
          marginTop: 4,
        }}
      >
        {timeAgo(message.createdAt)}
      </Text>
    </View>
  );
}
