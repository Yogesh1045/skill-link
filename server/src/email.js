/**
 * Delivering the OTP to an inbox.
 *
 * This is the sibling of sms.js and works the same way: with nothing configured
 * it does nothing and the code falls back to the terminal, and the moment
 * credentials appear in server/.env the same codes start arriving as real mail.
 *
 * Gmail is the default because it is the one channel that works in five minutes
 * from a laptop with no company domain, no DLT paperwork and no bill — a Google
 * account with 2-Step Verification on can mint an App Password and send through
 * smtp.gmail.com immediately.
 *
 * As with SMS, the code is still generated and verified by this server. The
 * provider only carries it.
 */

/** Read on every call, so a key added to .env needs only a server restart. */
const provider = () => (process.env.EMAIL_PROVIDER ?? "none").toLowerCase();

/** The longest a sign-in may ever wait on the mail channel before falling back. */
const DELIVERY_DEADLINE_MS = 10_000;

/* ------------------------------------------------------------------ */
/* Not dialling a number that is already known to be dead              */
/* ------------------------------------------------------------------ */

/**
 * When the network blocks SMTP, every single sign-in waits the full connection
 * timeout to learn what the previous one already found out. One slow login is
 * a diagnosis; making everybody queue behind the same dead socket for the rest
 * of the evening is a broken app.
 *
 * So a failure to *reach* the server — as opposed to being rejected by it, which
 * means credentials and is worth retrying — parks the channel for a few minutes.
 * Sign-in falls straight through to the printed code during that window, and the
 * next attempt after it re-dials properly, so a network that comes back is picked
 * up on its own.
 */
const OUTAGE_MS = 5 * 60 * 1000;
let outageUntil = 0;
let outageReason = "";

/** Nothing answered, versus something answered and said no. */
const isUnreachable = (err) =>
  ["ETIMEDOUT", "ECONNREFUSED", "ECONNRESET", "ESOCKET", "EDNS", "ENOTFOUND", "EHOSTUNREACH"].includes(
    err?.code ?? "",
  ) || /did not answer within|timed out|ETIMEDOUT|ECONNREFUSED|ENOTFOUND/i.test(err?.message ?? "");

function noteFailure(err) {
  if (!isUnreachable(err)) return;
  outageUntil = Date.now() + OUTAGE_MS;
  outageReason = err.message;
  // Build a fresh connection next time rather than reusing one tied to a
  // network that has since changed.
  transport = null;
  console.warn(
    `[email] cannot reach the mail server — pausing email OTP for ${OUTAGE_MS / 60000} minutes. ` +
      `Codes keep working; they appear in this terminal and on the sign-in screen.`,
  );
}

/** True when a real mailer is configured — the client stops seeing the code. */
export function emailEnabled() {
  switch (provider()) {
    case "gmail":
      return !!(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD);
    case "smtp":
      return !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
    case "resend":
      return !!process.env.RESEND_API_KEY;
    default:
      return false;
  }
}

export const emailProviderName = () => (emailEnabled() ? provider() : "none");

/** What the recipient sees in the From line. */
const fromAddress = () =>
  process.env.EMAIL_FROM ||
  (provider() === "gmail" ? `SKILL LINK <${process.env.GMAIL_USER}>` : "SKILL LINK <onboarding@resend.dev>");

/* ------------------------------------------------------------------ */
/* The message                                                         */
/* ------------------------------------------------------------------ */

const subjectFor = (code) => `${code} is your SKILL LINK code`;

const textBody = (code, purpose) =>
  [
    purpose === "signup" ? "Welcome to SKILL LINK." : "Signing in to SKILL LINK.",
    "",
    `Your verification code is ${code}`,
    "",
    "It expires in 5 minutes and can only be used once.",
    "If you didn't ask for this, ignore this email — nobody can get in without the code.",
  ].join("\n");

/**
 * Deliberately plain. Inline styles only, no images, no external stylesheet —
 * that is what survives Gmail, Outlook and every mobile client unchanged, and
 * it keeps the message out of the Promotions tab.
 */
const htmlBody = (code, purpose) => `
<div style="margin:0;padding:32px 16px;background:#0b0b0f;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif">
  <div style="max-width:440px;margin:0 auto;background:#15151c;border:1px solid #26263a;border-radius:16px;padding:32px">
    <p style="margin:0 0 4px;font-size:13px;font-weight:700;letter-spacing:.14em;color:#8b8bff;text-transform:uppercase">Skill Link</p>
    <h1 style="margin:0 0 20px;font-size:20px;line-height:1.3;color:#fff;font-weight:700">
      ${purpose === "signup" ? "Confirm your email" : "Sign in to your account"}
    </h1>
    <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#a1a1b5">
      Enter this code in the app to continue.
    </p>
    <div style="margin:0 0 20px;padding:18px;background:#0b0b0f;border:1px solid #26263a;border-radius:12px;text-align:center">
      <span style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:32px;font-weight:700;letter-spacing:.34em;color:#fff">${code}</span>
    </div>
    <p style="margin:0 0 8px;font-size:13px;line-height:1.6;color:#a1a1b5">
      It expires in <strong style="color:#fff">5 minutes</strong> and works only once.
    </p>
    <p style="margin:0;font-size:12px;line-height:1.6;color:#6b6b80">
      Didn't ask for this? Ignore this email — your account is safe without the code.
    </p>
  </div>
</div>`;

/* ------------------------------------------------------------------ */
/* Providers                                                           */
/* ------------------------------------------------------------------ */

/**
 * One transport, reused. Nodemailer is imported lazily so that the Resend path
 * — which is plain fetch — keeps working even if the dependency was never
 * installed.
 */
let transport = null;

async function transporter() {
  if (transport) return transport;

  let nodemailer;
  try {
    ({ default: nodemailer } = await import("nodemailer"));
  } catch {
    throw new Error("nodemailer is not installed — run: npm --prefix server install");
  }

  /**
   * Somebody is staring at a sign-in screen while this runs, so every dial has
   * to fail fast. Left to itself the OS gives up on a silently-dropped SMTP
   * connection after about twenty seconds — and networks that block port 465
   * (campus, office, many ISPs) drop rather than refuse, so that is the normal
   * case, not the rare one. These three caps turn that into a couple of seconds.
   */
  const timeouts = { connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 8000 };

  transport =
    provider() === "gmail"
      ? nodemailer.createTransport({
          service: "gmail",
          auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD },
          ...timeouts,
        })
      : nodemailer.createTransport({
          host: process.env.SMTP_HOST,
          port: Number(process.env.SMTP_PORT ?? 587),
          // 465 is implicit TLS; 587 starts plaintext and upgrades with STARTTLS.
          secure: String(process.env.SMTP_SECURE ?? "") === "true" || Number(process.env.SMTP_PORT) === 465,
          auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
          ...timeouts,
        });

  return transport;
}

async function sendViaSmtp(to, code, purpose) {
  const mailer = await transporter();
  return mailer.sendMail({
    from: fromAddress(),
    to,
    subject: subjectFor(code),
    text: textBody(code, purpose),
    html: htmlBody(code, purpose),
  });
}

async function sendViaResend(to, code, purpose) {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: fromAddress(),
      to: [to],
      subject: subjectFor(code),
      text: textBody(code, purpose),
      html: htmlBody(code, purpose),
    }),
  });
  const payload = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(payload.message ?? `Resend rejected the request (${response.status})`);
  }
  return payload;
}

/* ------------------------------------------------------------------ */
/* Entry point                                                         */
/* ------------------------------------------------------------------ */

/**
 * Mails the code to an address. Never throws: a dead mail account should not
 * lock anyone out, so a failure is logged and reported back as undelivered,
 * which puts the caller back on the terminal fallback.
 */
export async function deliverOtpEmail(to, code, purpose = "login") {
  if (!emailEnabled() || !to) return { delivered: false, provider: "none" };

  const which = provider();

  if (Date.now() < outageUntil)
    return { delivered: false, provider: which, error: outageReason, paused: true };

  try {
    const send = which === "resend" ? sendViaResend(to, code, purpose) : sendViaSmtp(to, code, purpose);

    // A backstop under the per-socket caps above. Whatever goes wrong — a DNS
    // black hole, a proxy that accepts and never answers, a provider having a
    // bad day — sign-in falls back to the printed code instead of hanging.
    await Promise.race([
      send,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error(`${which} did not answer within 10s`)), DELIVERY_DEADLINE_MS),
      ),
    ]);

    outageUntil = 0;
    console.log(`[email] code sent to ${to} via ${which}`);
    return { delivered: true, provider: which };
  } catch (err) {
    console.error(`[email] ${which} failed for ${to}: ${err.message}`);
    noteFailure(err);
    return { delivered: false, provider: which, error: err.message };
  }
}

/**
 * Proves the credentials work without waiting for someone to sign in — used by
 * `npm run check:email`, because "did my App Password paste correctly" is the
 * question every setup asks first.
 */
export async function verifyEmailConfig() {
  if (!emailEnabled()) return { ok: false, error: "No email provider configured in server/.env." };
  if (provider() === "resend") return { ok: true, note: "Resend uses HTTPS — nothing to dial." };

  try {
    const mailer = await transporter();
    await mailer.verify();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}
