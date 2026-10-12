/**
 * Delivering the OTP to a real phone.
 *
 * Out of the box there is no provider configured, so codes are printed in this
 * terminal and shown on screen — which is the only way a laptop with no SMS
 * gateway can work. Put credentials in server/.env and the same codes start
 * arriving as real text messages instead, with no other change anywhere.
 *
 * Three providers are supported. MSG91 and Fast2SMS are the usual Indian
 * choices; Twilio works everywhere but needs a paid number for Indian delivery.
 *
 * Whichever you pick, the code itself is still generated and verified here —
 * the provider only carries it. That matters: it keeps expiry, attempt limits
 * and the one-number-one-account rule under our own control.
 */

/** Read on every call, so a key added to .env needs only a server restart. */
const provider = () => (process.env.SMS_PROVIDER ?? "console").toLowerCase();

/** True when a real gateway is configured — the client stops seeing the code. */
export function smsEnabled() {
  switch (provider()) {
    case "msg91":
      return !!process.env.MSG91_AUTH_KEY;
    case "twilio":
      return !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM);
    case "fast2sms":
      return !!process.env.FAST2SMS_API_KEY;
    default:
      return false;
  }
}

export const providerName = () => (smsEnabled() ? provider() : "console");

/* ------------------------------------------------------------------ */
/* Providers                                                           */
/* ------------------------------------------------------------------ */

async function sendViaMsg91(phone, code) {
  const url = new URL("https://control.msg91.com/api/v5/otp");
  url.searchParams.set("mobile", `91${phone}`);
  url.searchParams.set("otp", code);
  url.searchParams.set("template_id", process.env.MSG91_TEMPLATE_ID ?? "");
  if (process.env.MSG91_SENDER_ID) url.searchParams.set("sender", process.env.MSG91_SENDER_ID);

  const response = await fetch(url, {
    method: "POST",
    headers: { authkey: process.env.MSG91_AUTH_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  const payload = await response.json().catch(() => ({}));

  // MSG91 answers 200 with {type:"error"} on a bad key, so the body decides.
  if (!response.ok || payload.type === "error") {
    throw new Error(payload.message ?? `MSG91 rejected the request (${response.status})`);
  }
  return payload;
}

async function sendViaTwilio(phone, code) {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const body = new URLSearchParams({
    To: `+91${phone}`,
    From: process.env.TWILIO_FROM,
    Body: `${code} is your SKILL LINK verification code. It expires in 5 minutes.`,
  });

  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: "POST",
    headers: {
      Authorization: "Basic " + Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString("base64"),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });
  const payload = await response.json().catch(() => ({}));

  if (!response.ok) throw new Error(payload.message ?? `Twilio rejected the request (${response.status})`);
  return payload;
}

/** Fast2SMS answers with `message` as either a string or an array of them. */
const fastMessage = (payload) =>
  Array.isArray(payload?.message) ? payload.message.join(" ") : payload?.message;

/**
 * Fast2SMS has two routes worth knowing about, and the choice is really a
 * choice about paperwork:
 *
 *   otp  — the domestic OTP route. Cheapest and most reliable, but TRAI makes
 *          DLT registration mandatory for it, which takes weeks and needs
 *          business documents.
 *   q    — "Quick SMS". Goes out over an international gateway, so the DLT
 *          rules for domestic operators don't apply and it works the moment
 *          you have credit. Costs more per message and carries no sender ID.
 *
 * Default to `otp` because that's the right long-term answer; `q` exists so a
 * demo isn't dead in the water waiting on a DLT approval.
 */
const fastRoute = () => (process.env.FAST2SMS_ROUTE ?? "otp").toLowerCase();

async function sendViaFast2Sms(phone, code) {
  const route = fastRoute();

  // The two routes don't take the same parameters — `otp` fills a template
  // server-side from variables_values, `q` carries the whole message text.
  const body =
    route === "otp"
      ? { route: "otp", variables_values: code, numbers: phone }
      : {
          route: "q",
          message: `${code} is your SKILL LINK verification code. It expires in 5 minutes.`,
          numbers: phone,
          flash: 0,
        };

  const response = await fetch("https://www.fast2sms.com/dev/bulkV2", {
    method: "POST",
    headers: {
      authorization: process.env.FAST2SMS_API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));

  if (!response.ok || payload.return === false) {
    const reason = fastMessage(payload) ?? `Fast2SMS rejected the request (${response.status})`;
    // The DLT refusal is the one people hit first and understand least, so name
    // the way out of it rather than passing the provider's wording straight on.
    if (route === "otp" && /dlt|template|entity|sender/i.test(reason)) {
      throw new Error(`${reason} — this is the DLT rule on the "otp" route. Set FAST2SMS_ROUTE=q in server/.env to send over the international route instead, which needs no DLT registration.`);
    }
    throw new Error(reason);
  }
  return payload;
}

/* ------------------------------------------------------------------ */
/* Entry point                                                         */
/* ------------------------------------------------------------------ */

/**
 * The box is drawn rather than typed out because the thing being named is no
 * longer always a ten-digit phone number — an email signup prints an address,
 * and hand-counted padding cannot line up behind both.
 */
const WIDTH = 43;
const rule = (l, r) => `  ${l}${"─".repeat(WIDTH + 2)}${r}\n`;
const row = (text) => `  │ ${String(text).slice(0, WIDTH).padEnd(WIDTH + 1)}│\n`;

const banner = (label, code, note) =>
  `\n${rule("┌", "┐")}` +
  row("SKILL LINK OTP") +
  row(`Sent to : ${label}`) +
  row(`Code    : ${code}`) +
  row(note) +
  rule("└", "┘");

/**
 * The terminal fallback, exported so email delivery can fall back to it too.
 *
 * `subject` is a bare 10-digit phone number from the SMS paths and an email
 * address from the website's email signup; both are printed as themselves.
 */
export const printOtp = (subject, code, note) =>
  console.log(banner(/^\d{10}$/.test(String(subject)) ? `+91 ${subject}` : subject, code, note));

/**
 * Hands the code to whichever gateway is configured. Never throws: if delivery
 * fails we still print the code, because a broken SMS account should not lock
 * everyone out of the app.
 *
 * `silent` is set when email is going to carry this code as well — printing it
 * here anyway would put a live code on screen for no reason. The caller prints
 * it itself if that other channel then fails too.
 */
export async function deliverOtp(phone, code, { silent = false } = {}) {
  if (!smsEnabled()) {
    if (!silent) printOtp(phone, code, "No SMS provider — shown on screen");
    return { delivered: false, provider: "console" };
  }

  const which = provider();
  try {
    if (which === "msg91") await sendViaMsg91(phone, code);
    else if (which === "twilio") await sendViaTwilio(phone, code);
    else if (which === "fast2sms") await sendViaFast2Sms(phone, code);

    console.log(`[sms] code sent to +91 ${phone} via ${which}`);
    return { delivered: true, provider: which };
  } catch (err) {
    console.error(`[sms] ${which} failed for +91 ${phone}: ${err.message}`);
    if (!silent) printOtp(phone, code, "SMS failed — use this code");
    return { delivered: false, provider: which, error: err.message };
  }
}
