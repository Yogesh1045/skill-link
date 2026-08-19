import React, { useState } from "react";
import { View, Text, Alert, Pressable } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { useStore } from "../store";
import { api, asUpload, getOrigin } from "../api";
import {
  Screen, H1, H2, Body, Muted, Card, Row, Button, Input, Field, Avatar, Badge, Loading,
} from "../ui";
import { colors, spacing, radius } from "../theme";

/**
 * Everything about this account that can be changed from the phone.
 *
 * The "You" tab is the read-only view — who you are, what you've done. This is
 * the editing surface behind it: photo, profile, skills, links, location and
 * role. Verification is deliberately *not* editable here; it goes through the
 * admin, and re-submitting is a separate flow.
 */

/** Skills and links are stored as lists but typed as text, so both directions. */
const toList = (text) => text.split(",").map((s) => s.trim()).filter(Boolean);
const fromList = (list) => (list ?? []).join(", ");

export default function Settings({ onBack }) {
  const { account, logout, shareLocation, refreshAccount, refreshNearby, radiusKm } = useStore();

  const [form, setForm] = useState(() => ({
    name: account?.name ?? "",
    headline: account?.headline ?? "",
    bio: account?.bio ?? "",
    hourlyRate: account?.hourlyRate ? String(account.hourlyRate) : "",
    skills: fromList(account?.skills),
    linkedin: account?.links?.linkedin ?? "",
    instagram: account?.links?.instagram ?? "",
    facebook: account?.links?.facebook ?? "",
    website: account?.links?.website ?? "",
  }));
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [uploading, setUploading] = useState(false);

  if (!account) return <Screen><Loading /></Screen>;

  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const verification = account.verification ?? { status: "not_required" };

  const save = async () => {
    if (form.name.trim().length < 2) {
      Alert.alert("Name needed", "Enter the name other people should see.");
      return;
    }
    setSaving(true);
    try {
      await api.users.updateMe({
        name: form.name.trim(),
        headline: form.headline.trim() || null,
        bio: form.bio.trim() || null,
        hourlyRate: form.hourlyRate ? Number(form.hourlyRate) : null,
        skills: toList(form.skills),
        links: {
          linkedin: form.linkedin.trim() || null,
          instagram: form.instagram.trim() || null,
          facebook: form.facebook.trim() || null,
          website: form.website.trim() || null,
        },
      });
      await refreshAccount();
      Alert.alert("Saved", "Your profile is up to date.");
    } catch (err) {
      Alert.alert("Couldn't save that", err.message);
    } finally {
      setSaving(false);
    }
  };

  /** The phone's camera roll is the one thing a browser on a LAN address can't do well. */
  const pickAvatar = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert("Photos needed", "Allow photo access to change your picture.");
      return;
    }
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
    });
    if (picked.canceled) return;

    setUploading(true);
    try {
      const data = new FormData();
      data.append("avatar", asUpload(picked.assets[0], "avatar"));
      await api.users.uploadAvatar(data);
      await refreshAccount();
    } catch (err) {
      Alert.alert("Couldn't upload that", err.message);
    } finally {
      setUploading(false);
    }
  };

  const setRole = async (role) => {
    try {
      await api.auth.setRole(role);
      await refreshAccount();
    } catch (err) {
      Alert.alert("Couldn't change that", err.message);
    }
  };

  return (
    <Screen>
      <Button title="← Back" variant="ghost" onPress={onBack} style={{ alignSelf: "flex-start" }} />
      <H1>Settings</H1>
      <Muted>Your profile, location and role.</Muted>

      {/* Photo */}
      <Card>
        <H2>Photo</H2>
        <Row style={{ marginTop: spacing.sm }}>
          <Avatar user={account} size={64} />
          <View style={{ flex: 1 }}>
            <Body>{account.name}</Body>
            <Muted>@{account.username}</Muted>
          </View>
          <Button
            title={account.avatarUrl ? "Change" : "Add photo"}
            variant="outline"
            loading={uploading}
            onPress={pickAvatar}
          />
        </Row>
      </Card>

      {/* Profile */}
      <Card>
        <H2>Profile</H2>
        <View style={{ marginTop: spacing.sm }}>
          <Field label="Display name">
            <Input value={form.name} onChangeText={set("name")} placeholder="Your name" />
          </Field>
          <Field label="Headline" hint="One line under your name on your profile.">
            <Input
              value={form.headline}
              onChangeText={set("headline")}
              placeholder="Final-year CSE student · quick with handwriting"
            />
          </Field>
          <Field label="About">
            <Input
              value={form.bio}
              onChangeText={set("bio")}
              placeholder="What you do, and what you're good at."
              multiline
              style={{ minHeight: 92, textAlignVertical: "top" }}
            />
          </Field>
          <Field label="Hourly rate" hint="Leave blank if you'd rather quote per task.">
            <Input
              value={form.hourlyRate}
              onChangeText={(v) => set("hourlyRate")(v.replace(/\D/g, ""))}
              placeholder="₹ per hour"
              keyboardType="number-pad"
            />
          </Field>
          <Field label="Skills" hint="Separate them with commas.">
            <Input
              value={form.skills}
              onChangeText={set("skills")}
              placeholder="good hand writing, typing, tutoring"
            />
          </Field>
        </View>
      </Card>

      {/* Links */}
      <Card>
        <H2>Links</H2>
        <Muted>Optional, and shown on your public profile.</Muted>
        <View style={{ marginTop: spacing.sm }}>
          {[
            ["linkedin", "LinkedIn"],
            ["instagram", "Instagram"],
            ["facebook", "Facebook"],
            ["website", "Website"],
          ].map(([key, label]) => (
            <Field key={key} label={label}>
              <Input
                value={form[key]}
                onChangeText={set(key)}
                placeholder="https://…"
                autoCapitalize="none"
                keyboardType="url"
              />
            </Field>
          ))}
        </View>
      </Card>

      <Button title="Save profile" loading={saving} onPress={save} />

      {/* Role */}
      <Card>
        <H2>What you're here for</H2>
        <Muted>
          Posting tasks never needs approval. Accepting them does — an admin checks
          your details first.
        </Muted>
        <Row gap={spacing.sm} style={{ marginTop: spacing.md, flexWrap: "wrap" }}>
          {[
            ["poster", "Post tasks"],
            ["acceptor", "Accept tasks"],
            ["both", "Both"],
          ].map(([value, label]) => {
            const active = account.role === value;
            return (
              <Pressable
                key={value}
                onPress={() => setRole(value)}
                style={{
                  paddingHorizontal: spacing.md,
                  paddingVertical: 9,
                  borderRadius: radius.md,
                  borderWidth: 1,
                  borderColor: active ? colors.primary : colors.border,
                  backgroundColor: active ? `${colors.primary}18` : colors.surface2,
                }}
              >
                <Text
                  style={{
                    color: active ? colors.primary : colors.textMuted,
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
        <Row gap={spacing.sm} style={{ marginTop: spacing.md, flexWrap: "wrap" }}>
          <Muted>Verification</Muted>
          <Badge
            label={String(verification.status).replace("_", " ")}
            color={
              verification.status === "approved" ? colors.success
                : verification.status === "pending" ? colors.warning
                : verification.status === "rejected" ? colors.danger
                : colors.textMuted
            }
          />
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
              if (result.ok) await refreshNearby();
              else Alert.alert("Location needed", result.message);
            }}
          />
          {account.shareLocation ? (
            <Button
              title="Turn off"
              variant="outline"
              onPress={async () => {
                try {
                  await api.auth.setLocation({ share: false });
                  await refreshAccount();
                } catch (err) {
                  Alert.alert("Couldn't do that", err.message);
                }
              }}
            />
          ) : null}
        </Row>
      </Card>

      {/* Session */}
      <Card>
        <H2>This device</H2>
        <Muted>Connected to {getOrigin()}</Muted>
        <Muted>Signed in as +91 {account.phone}</Muted>
        <Button title="Sign out" variant="danger" style={{ marginTop: spacing.md }} onPress={logout} />
      </Card>
    </Screen>
  );
}
