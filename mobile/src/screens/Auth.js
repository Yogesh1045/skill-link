import React, { useState, useEffect } from "react";
import { View, Text, KeyboardAvoidingView, Platform, Alert } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { useStore } from "../store";
import { api, asUpload } from "../api";
import { Screen, H1, H2, Body, Muted, Field, Input, Button, Card, Row, Divider } from "../ui";
import { colors, spacing, radius } from "../theme";

/**
 * Sign-in and onboarding on the phone: phone → OTP → account → role → acceptor
 * details → waiting for the admin. Exactly the funnel the web app runs, against
 * the same server.
 */
export default function Auth() {
  const { step } = useStore();

  if (step === "role") return <RoleStep />;
  if (step === "details") return <DetailsStep />;
  if (step === "pending") return <PendingScreen />;
  if (step === "rejected") return <RejectedScreen />;
  if (step === "banned") return <BannedScreen />;
  return <LoginFlow />;
}

/* ------------------------------------------------------------------ */
/* Phone → OTP → account                                               */
/* ------------------------------------------------------------------ */

function LoginFlow() {
  const { finishLogin } = useStore();
  const [stage, setStage] = useState("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [devCode, setDevCode] = useState(null);
  const [ticket, setTicket] = useState(null);
  const [form, setForm] = useState({ name: "", username: "", email: "", password: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const sendOtp = async () => {
    setBusy(true); setError(null);
    try {
      const result = await api.auth.requestOtp(phone);
      setDevCode(result.devCode);
      setStage("otp");
      setCooldown(30);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };

  const verify = async () => {
    setBusy(true); setError(null);
    try {
      const result = await api.auth.verifyOtp(phone, code);
      if (result.registered) await finishLogin(result.token, result.user);
      else { setTicket(result.signupTicket); setStage("account"); }
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };

  const register = async () => {
    setBusy(true); setError(null);
    try {
      const result = await api.auth.register({ phone, signupTicket: ticket, ...form });
      await finishLogin(result.token, result.user);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };

  const validPhone = /^[6-9]\d{9}$/.test(phone);
  const validAccount =
    form.name.trim().length >= 2 &&
    form.username.trim().length >= 3 &&
    /^\S+@\S+\.\S+$/.test(form.email) &&
    form.password.length >= 6;

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Screen>
        <View style={{ alignItems: "center", marginTop: spacing.xl, marginBottom: spacing.lg }}>
          <View
            style={{
              width: 60, height: 60, borderRadius: 18, backgroundColor: colors.primary,
              alignItems: "center", justifyContent: "center", marginBottom: spacing.md,
            }}
          >
            <Text style={{ fontSize: 28 }}>⚡</Text>
          </View>
          <H1>SKILL LINK</H1>
          <Muted style={{ marginTop: 4 }}>Work happening within 3 km of you</Muted>
        </View>

        {stage === "phone" && (
          <Card>
            <H2>Enter your mobile number</H2>
            <Muted style={{ marginBottom: spacing.lg }}>
              We'll send a 6-digit code. One number, one account.
            </Muted>
            <Field label="Mobile number" error={error}>
              <Row>
                <View
                  style={{
                    paddingHorizontal: spacing.md, paddingVertical: 13,
                    backgroundColor: colors.surface2, borderRadius: radius.md,
                    borderWidth: 1, borderColor: colors.border,
                  }}
                >
                  <Text style={{ color: colors.textMuted, fontWeight: "700" }}>+91</Text>
                </View>
                <Input
                  style={{ flex: 1 }}
                  value={phone}
                  onChangeText={(v) => setPhone(v.replace(/\D/g, "").slice(0, 10))}
                  placeholder="9876543210"
                  keyboardType="number-pad"
                  maxLength={10}
                />
              </Row>
            </Field>
            <Button title="Send code" onPress={sendOtp} disabled={!validPhone} loading={busy} />
          </Card>
        )}

        {stage === "otp" && (
          <Card>
            <H2>Enter the 6-digit code</H2>
            <Muted>Sent to +91 {phone}</Muted>

            {/* A laptop has no SMS gateway, so the server hands the code back. */}
            {devCode ? (
              <View
                style={{
                  marginTop: spacing.md, padding: spacing.md, borderRadius: radius.md,
                  backgroundColor: `${colors.primary}18`, borderWidth: 1, borderColor: `${colors.primary}44`,
                }}
              >
                <Text style={{ color: colors.primary, fontWeight: "800", fontSize: 20, letterSpacing: 6 }}>
                  {devCode}
                </Text>
                <Muted style={{ marginTop: 4 }}>
                  Shown here and in the server terminal — a local server can't send real SMS.
                </Muted>
              </View>
            ) : null}

            <Field error={error}>
              <Input
                style={{ marginTop: spacing.md, textAlign: "center", fontSize: 22, letterSpacing: 8 }}
                value={code}
                onChangeText={(v) => setCode(v.replace(/\D/g, "").slice(0, 6))}
                placeholder="······"
                keyboardType="number-pad"
                maxLength={6}
              />
            </Field>

            <Button title="Verify" onPress={verify} disabled={code.length !== 6} loading={busy} />
            <Row style={{ justifyContent: "space-between", marginTop: spacing.md }}>
              <Button title="Change number" variant="ghost" onPress={() => { setStage("phone"); setCode(""); setError(null); }} />
              <Button
                title={cooldown > 0 ? `Resend in ${cooldown}s` : "Resend code"}
                variant="ghost"
                disabled={cooldown > 0}
                onPress={sendOtp}
              />
            </Row>
          </Card>
        )}

        {stage === "account" && (
          <Card>
            <H2>Create your account</H2>
            <Muted style={{ marginBottom: spacing.lg }}>
              +91 {phone} is verified. A few details and you're in.
            </Muted>

            <Field label="Full name">
              <Input value={form.name} onChangeText={(v) => setForm((f) => ({ ...f, name: v }))} placeholder="Yogesh R" />
            </Field>
            <Field label="Username">
              <Input
                value={form.username}
                onChangeText={(v) => setForm((f) => ({ ...f, username: v }))}
                placeholder="yogesh"
                autoCapitalize="none"
              />
            </Field>
            <Field label="Email">
              <Input
                value={form.email}
                onChangeText={(v) => setForm((f) => ({ ...f, email: v }))}
                placeholder="you@example.com"
                autoCapitalize="none"
                keyboardType="email-address"
              />
            </Field>
            <Field label="Password" error={error} hint="At least 6 characters">
              <Input
                value={form.password}
                onChangeText={(v) => setForm((f) => ({ ...f, password: v }))}
                placeholder="••••••"
                secureTextEntry
              />
            </Field>

            <Button title="Create account" onPress={register} disabled={!validAccount} loading={busy} />
          </Card>
        )}
      </Screen>
    </KeyboardAvoidingView>
  );
}

/* ------------------------------------------------------------------ */
/* Role                                                                */
/* ------------------------------------------------------------------ */

const ROLES = [
  { value: "poster", title: "I'm here to post tasks", blurb: "Get work done by verified people nearby.", note: "Straight in — no approval needed." },
  { value: "acceptor", title: "I'm here to accept tasks", blurb: "Find paid work near you.", note: "Needs admin approval of your details." },
  { value: "both", title: "Both", blurb: "Post work, and take work when you're free.", note: "Needs admin approval of your details." },
];

function RoleStep() {
  const { adopt } = useStore();
  const [picked, setPicked] = useState(null);
  const [busy, setBusy] = useState(false);

  return (
    <Screen>
      <H1 style={{ marginTop: spacing.xl }}>What brings you here?</H1>
      <Muted style={{ marginBottom: spacing.md }}>You can change this later in your profile.</Muted>

      {ROLES.map((role) => (
        <Card
          key={role.value}
          onPress={() => setPicked(role.value)}
          style={picked === role.value ? { borderColor: colors.primary, backgroundColor: `${colors.primary}12` } : null}
        >
          <H2>{role.title}</H2>
          <Muted>{role.blurb}</Muted>
          <Text style={{ color: colors.primary, fontSize: 12, fontWeight: "700", marginTop: 4 }}>{role.note}</Text>
        </Card>
      ))}

      <Button
        title="Continue"
        disabled={!picked}
        loading={busy}
        onPress={async () => {
          setBusy(true);
          try { adopt((await api.auth.setRole(picked)).user); }
          catch (err) { Alert.alert("Couldn't save that", err.message); }
          finally { setBusy(false); }
        }}
      />
    </Screen>
  );
}

/* ------------------------------------------------------------------ */
/* Acceptor details                                                    */
/* ------------------------------------------------------------------ */

function DetailsStep() {
  const { account, adopt } = useStore();
  const [form, setForm] = useState({
    fullName: account?.name ?? "",
    qualification: "",
    aadhaar: "",
    experience: "",
    headline: "",
    hourlyRate: "",
    linkedin: "",
    instagram: "",
  });
  const [skills, setSkills] = useState("");
  const [interests, setInterests] = useState("");
  const [licences, setLicences] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const skillList = skills.split(",").map((s) => s.trim()).filter(Boolean);

  const pickLicence = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.7,
      allowsMultipleSelection: true,
      selectionLimit: 6,
    });
    if (!result.canceled) setLicences(result.assets);
  };

  const submit = async () => {
    setBusy(true); setError(null);
    try {
      const data = new FormData();
      data.append("fullName", form.fullName);
      data.append("qualification", form.qualification);
      data.append("aadhaar", form.aadhaar.replace(/\D/g, ""));
      data.append("skills", JSON.stringify(skillList));
      data.append("interests", JSON.stringify(interests.split(",").map((s) => s.trim()).filter(Boolean)));
      data.append("experience", form.experience);
      if (form.headline) data.append("headline", form.headline);
      if (form.hourlyRate) data.append("hourlyRate", form.hourlyRate);
      if (form.linkedin) data.append("linkedin", form.linkedin);
      if (form.instagram) data.append("instagram", form.instagram);
      licences.forEach((asset) => data.append("licences", asUpload(asset, "licences")));

      const { user } = await api.auth.submitVerification(data);
      adopt(user);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };

  const valid =
    form.fullName.trim().length >= 3 &&
    form.qualification.trim().length > 0 &&
    form.aadhaar.replace(/\D/g, "").length === 12 &&
    skillList.length > 0;

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Screen>
        <H1 style={{ marginTop: spacing.lg }}>Your acceptor details</H1>
        <Muted style={{ marginBottom: spacing.md }}>
          The admin checks these before you can take on work. Everything stays on
          the SKILL LINK server on your own network.
        </Muted>

        <Card>
          <Field label="Full name (as on your ID)">
            <Input value={form.fullName} onChangeText={set("fullName")} placeholder="Yogesh R" />
          </Field>
          <Field label="Qualification">
            <Input value={form.qualification} onChangeText={set("qualification")} placeholder="B.E Computer Science" />
          </Field>
          <Field label="Aadhaar number" hint="Only the admin sees this. Everyone else sees the last 4 digits.">
            <Input
              value={form.aadhaar}
              onChangeText={(v) => set("aadhaar")(v.replace(/\D/g, "").slice(0, 12))}
              placeholder="123456789012"
              keyboardType="number-pad"
              maxLength={12}
            />
          </Field>
          <Field label="Skills" hint="Comma separated — Plumbing, Wiring, Tutoring">
            <Input value={skills} onChangeText={setSkills} placeholder="Plumbing, Wiring" />
          </Field>
          <Field label="Interests (optional)">
            <Input value={interests} onChangeText={setInterests} placeholder="Repairs, Home projects" />
          </Field>
          <Field label="Experience">
            <Input
              value={form.experience}
              onChangeText={set("experience")}
              placeholder="Where you've worked and for how long"
              multiline
              style={{ height: 88, textAlignVertical: "top" }}
            />
          </Field>
          <Field label="Headline (optional)">
            <Input value={form.headline} onChangeText={set("headline")} placeholder="Electrician, 6 years" />
          </Field>
          <Field label="Hourly rate ₹ (optional)">
            <Input value={form.hourlyRate} onChangeText={set("hourlyRate")} placeholder="400" keyboardType="number-pad" />
          </Field>
          <Field label="LinkedIn (optional)">
            <Input value={form.linkedin} onChangeText={set("linkedin")} placeholder="https://linkedin.com/in/…" autoCapitalize="none" />
          </Field>
          <Field label="Instagram (optional)">
            <Input value={form.instagram} onChangeText={set("instagram")} placeholder="https://instagram.com/…" autoCapitalize="none" />
          </Field>

          <Field label="Licences & certificates" error={error}>
            <Button
              title={licences.length ? `${licences.length} file(s) selected` : "Attach licences"}
              variant="outline"
              onPress={pickLicence}
            />
          </Field>

          <Button title="Submit for approval" onPress={submit} disabled={!valid} loading={busy} />
        </Card>
      </Screen>
    </KeyboardAvoidingView>
  );
}

/* ------------------------------------------------------------------ */
/* Waiting rooms                                                       */
/* ------------------------------------------------------------------ */

function PendingScreen() {
  const { account, logout, refreshAccount } = useStore();

  return (
    <Screen>
      <View style={{ marginTop: spacing.xxl }}>
        <Card>
          <H1 style={{ fontSize: 22 }}>Waiting for approval</H1>
          <Body style={{ marginTop: spacing.sm }}>
            Your details are with the admin. The moment they approve you, this
            screen moves on by itself — you don't need to refresh.
          </Body>

          <Divider />
          <Muted>Name: {account?.verification?.fullName ?? account?.name}</Muted>
          <Muted>Qualification: {account?.verification?.qualification}</Muted>
          <Muted>Skills: {(account?.skills ?? []).join(", ")}</Muted>
          <Muted>Licences: {account?.verification?.licences?.length ?? 0} uploaded</Muted>

          <View style={{ marginTop: spacing.lg, gap: spacing.sm }}>
            <Button title="Check again" variant="outline" onPress={refreshAccount} />
            <Button title="Sign out" variant="ghost" onPress={logout} />
          </View>
        </Card>
      </View>
    </Screen>
  );
}

function RejectedScreen() {
  const { account, logout, adopt } = useStore();

  return (
    <Screen>
      <View style={{ marginTop: spacing.xxl }}>
        <Card>
          <H1 style={{ fontSize: 22 }}>Your details need another look</H1>
          <Body style={{ marginTop: spacing.sm }}>
            {account?.verification?.adminNote ?? "The admin asked for changes before approving you."}
          </Body>
          <View style={{ marginTop: spacing.lg, gap: spacing.sm }}>
            <Button
              title="Update my details"
              onPress={async () => {
                try { adopt((await api.auth.setRole(account?.role ?? "acceptor")).user); }
                catch (err) { Alert.alert("Couldn't do that", err.message); }
              }}
            />
            <Button title="Sign out" variant="ghost" onPress={logout} />
          </View>
        </Card>
      </View>
    </Screen>
  );
}

function BannedScreen() {
  const { logout } = useStore();

  return (
    <Screen>
      <View style={{ marginTop: spacing.xxl }}>
        <Card>
          <H1 style={{ fontSize: 22, color: colors.danger }}>This account is banned</H1>
          <Body style={{ marginTop: spacing.sm }}>
            Three strikes ends an account. Contact the admin if you think this is a mistake.
          </Body>
          <Button title="Sign out" variant="outline" style={{ marginTop: spacing.lg }} onPress={logout} />
        </Card>
      </View>
    </Screen>
  );
}
