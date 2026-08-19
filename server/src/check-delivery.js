/**
 * `npm run check:otp` — answers "did my keys paste in correctly" without making
 * anyone sit through a sign-in to find out.
 *
 * It reads server/.env exactly the way the server does, reports what each
 * channel is configured for, and dials the mail server for real. Pass an
 * address or a 10-digit mobile number — or both — to send yourself a live test:
 *
 *   npm run check:otp
 *   npm run check:otp -- you@gmail.com
 *   npm run check:otp -- 9876543210
 *   npm run check:otp -- you@gmail.com 9876543210
 *
 * The number is the real proof for SMS: a key can look right, sit in .env, and
 * still be refused for want of credit or a template. Better to find that out
 * here than from someone who cannot sign in.
 */
import "./env.js";
import { smsEnabled, providerName, deliverOtp } from "./sms.js";
import { emailEnabled, emailProviderName, verifyEmailConfig, deliverOtpEmail } from "./email.js";

const tick = (ok) => (ok ? "OK  " : "--  ");

/* Sort the arguments by shape, so the order they're typed in never matters. */
const args = process.argv.slice(2);
const testEmail = args.find((a) => a.includes("@"));
const testPhone = args.find((a) => /^(\+?91)?\d{10}$/.test(a.replace(/[\s-]/g, "")))?.replace(/[\s-]/g, "").slice(-10);

console.log("\nSKILL LINK — OTP delivery check\n");

/* ---- SMS ---- */

console.log(`${tick(smsEnabled())}SMS   : ${smsEnabled() ? `ready via ${providerName()}` : "not configured"}`);
if (!smsEnabled() && process.env.SMS_PROVIDER) {
  console.log(`      SMS_PROVIDER is "${process.env.SMS_PROVIDER}" but its key is missing.`);
}

if (smsEnabled()) {
  if (testPhone) {
    console.log(`\n      Sending a test code to +91 ${testPhone} …`);
    // deliverOtp never throws — it reports the provider's own words instead.
    const sent = await deliverOtp(testPhone, "123456", { silent: true });
    if (sent.delivered) {
      console.log(`      Sent. It should arrive within a few seconds.`);
      console.log(`      Nothing there? Check the provider's delivery log — it was`);
      console.log(`      accepted by ${sent.provider}, so the hold-up is downstream.`);
    } else {
      console.log(`      Failed: ${sent.error}`);
      if (/credit|balance|insufficient|wallet/i.test(sent.error ?? "")) {
        console.log(`      That is the provider saying the wallet is empty. Top it up`);
        console.log(`      in their dashboard — the key itself is fine.`);
      }
      if (/template|dlt|entity/i.test(sent.error ?? "")) {
        console.log(`      That is India's DLT rules, not a bad key. The sender ID and`);
        console.log(`      template have to be registered before anything will go out.`);
      }
      if (/auth|invalid|unauthor|key/i.test(sent.error ?? "")) {
        console.log(`      That is the key being rejected. Copy it again from the`);
        console.log(`      provider's dashboard — a stray space is enough to break it.`);
      }
    }
  } else {
    console.log(`\n      Tip: pass a mobile number to send a real test message:`);
    console.log(`      npm run check:otp -- 9876543210`);
  }
} else if (testPhone) {
  console.log(`      You asked to text +91 ${testPhone}, but no SMS provider is set,`);
  console.log(`      so there is nothing to send it with. See server/.env.example.`);
}

/* ---- Email ---- */

console.log(`${tick(emailEnabled())}Email : ${emailEnabled() ? `ready via ${emailProviderName()}` : "not configured"}`);
if (!emailEnabled() && process.env.EMAIL_PROVIDER) {
  console.log(`      EMAIL_PROVIDER is "${process.env.EMAIL_PROVIDER}" but its credentials are missing.`);
}

if (emailEnabled()) {
  const result = await verifyEmailConfig();
  if (result.ok) {
    console.log(`      Connection accepted${result.note ? ` — ${result.note}` : "."}`);
  } else {
    console.log(`      Connection REFUSED: ${result.error}`);
    if (/username and password not accepted|invalid login|535/i.test(result.error)) {
      console.log(`      That is Gmail rejecting the password. Use a 16-character App`);
      console.log(`      Password from myaccount.google.com/apppasswords — your normal`);
      console.log(`      Google password will never work here.`);
    }
    // A timeout is the network, not the credentials — and on college or office
    // Wi-Fi it is usually deliberate. Worth saying, because the natural reaction
    // is to go and regenerate a password that was never the problem.
    if (/ETIMEDOUT|ECONNREFUSED|EHOSTUNREACH/i.test(result.error)) {
      console.log(`      Nothing reached the mail server, so your password was never`);
      console.log(`      tested. This network blocks outbound SMTP — campus, office and`);
      console.log(`      many ISPs do, to stop spam. Your options:`);
      console.log(`        - move this laptop onto a phone hotspot, or`);
      console.log(`        - switch to EMAIL_PROVIDER=resend, which sends over HTTPS, or`);
      console.log(`        - use SMS_PROVIDER=fast2sms, also HTTPS, for codes by text.`);
    }
  }

  if (testEmail) {
    console.log(`\n      Sending a test code to ${testEmail} …`);
    const sent = await deliverOtpEmail(testEmail, "123456", "login");
    console.log(sent.delivered ? "      Sent. Check the inbox (and spam)." : `      Failed: ${sent.error}`);
  } else {
    console.log(`\n      Tip: pass an address to send a real test message:`);
    console.log(`      npm run check:otp -- you@gmail.com`);
  }
}

if (!smsEnabled() && !emailEnabled()) {
  console.log(`\n      Nothing configured, so codes print in the server terminal and`);
  console.log(`      show on the sign-in screen. Copy server/.env.example to`);
  console.log(`      server/.env and fill in one provider to change that.`);
}

console.log("");
