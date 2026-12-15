import React, { useState } from "react";
import { View, Text, KeyboardAvoidingView, Platform } from "react-native";
import { useStore } from "../store";
import { guessHost } from "../api";
import { Screen, H1, Body, Muted, Field, Input, Button, Card } from "../ui";
import { colors, spacing } from "../theme";

/**
 * First run: the phone has no idea which machine on the Wi-Fi is running SKILL
 * LINK, so it asks once and remembers. The address is checked against
 * /api/health before it's accepted, so a typo fails here rather than later.
 */
export default function Connect() {
  const { connect } = useStore();
  const [address, setAddress] = useState(guessHost());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const submit = async () => {
    const value = address.trim();
    if (!value) return;
    setBusy(true);
    setError(null);
    const ok = await connect(value);
    setBusy(false);
    if (!ok) {
      setError(
        "No SKILL LINK server answered there. Check the laptop is running it, that the address matches the one printed in its terminal, and that this phone is on the same Wi-Fi.",
      );
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Screen>
        <View style={{ alignItems: "center", marginTop: spacing.xxl, marginBottom: spacing.xl }}>
          <View
            style={{
              width: 64, height: 64, borderRadius: 20, backgroundColor: colors.primary,
              alignItems: "center", justifyContent: "center", marginBottom: spacing.md,
            }}
          >
            <Text style={{ fontSize: 30 }}>⚡</Text>
          </View>
          <H1>SKILL LINK</H1>
          <Muted style={{ marginTop: 4 }}>Work happening within 3 km of you</Muted>
        </View>

        <Card>
          <H1 style={{ fontSize: 19 }}>Connect to the server</H1>
          <Body style={{ marginTop: spacing.xs, marginBottom: spacing.lg }}>
            SKILL LINK runs on a laptop on your Wi-Fi. Type the address its
            terminal prints when it starts.
          </Body>

          <Field
            label="Server address"
            hint="Looks like http://192.168.1.5:4500"
            error={error}
          >
            <Input
              value={address}
              onChangeText={setAddress}
              placeholder="http://192.168.1.5:4500"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              onSubmitEditing={submit}
            />
          </Field>

          <Button title="Connect" onPress={submit} loading={busy} />
        </Card>

        <Card>
          <Muted>
            On the laptop, run <Text style={{ color: colors.primary }}>npm run dev</Text> in the
            project folder. It prints a line like{" "}
            <Text style={{ color: colors.primary }}>On the network: http://192.168.1.5:4500</Text> —
            that's the address to type above.
          </Muted>
        </Card>
      </Screen>
    </KeyboardAvoidingView>
  );
}
