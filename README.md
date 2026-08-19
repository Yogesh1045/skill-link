# SKILL LINK

A hyper-local task marketplace that runs entirely on your own laptop. Post a
task, and only people within **3 km** of you see it. Accept a task, and the
poster tracks your progress step by step until they release payment.

Three surfaces, one server:

| Surface | What it is | Where |
| --- | --- | --- |
| **Web app** | The marketplace — post, browse, chat, track progress | `http://<your-ip>:8080` |
| **Admin page** | A separate page of its own, for approving task acceptors | `http://<your-ip>:8080/admin` |
| **Mobile app** | Expo app, opens in Expo Go, real GPS and camera | scan the QR from `npm start` in `mobile/` |

Everything is stored on this laptop: `server/data/db.json` for records and
`server/data/uploads/` for proof photos, videos and licence files. No cloud, no
external database, no third-party account.

---

## Running it

One-time setup:

```bash
npm run setup
```

Then start the server and the web app together:

```bash
npm run dev
```

The server prints the addresses to use:

```
┌──────────────────────────────────────────────────────────┐
│  SKILL LINK server is running                            │
├──────────────────────────────────────────────────────────┤
│  On this laptop : http://localhost:4500                  │
│  On the network : http://192.168.1.5:4500                │
├──────────────────────────────────────────────────────────┤
│  ADMIN PAGE     : http://192.168.1.5:4500/admin          │
│  Phone (Expo)   : set API to http://192.168.1.5:4500     │
└──────────────────────────────────────────────────────────┘
```

Both the app and the admin page are on **one address**:

- **App:** `http://localhost:8080`
- **Admin page:** `http://localhost:8080/admin`

(The dev server proxies `/admin`, `/api`, `/uploads` and the socket through to
port 4500, so you never need two ports open.)

## Opening it on someone else's laptop or phone

1. Both machines must be on the **same network** — the same Wi-Fi, or both
   plugged into the same router.
2. Read the `SHARE THESE` block the server prints when it starts. It lists the
   address for every network this laptop is on, with the adapter name.
3. On the other machine, open `http://<that address>:8080` in any browser.
   The admin page is the same address with `/admin` on the end.
4. They pick an account from the list the website shows. The website has no
   sign-in — see *Getting into the website* below.

If it doesn't load on the other machine:

- **Check the address is current.** It changes when you switch between Wi-Fi and
  Ethernet, and routers hand out new ones. Restart the server and re-read the
  banner.
- **Windows Firewall.** The first time Node accepts a connection, Windows asks —
  say yes for *Private networks*. If you dismissed it, allow it again with an
  admin PowerShell:
  ```powershell
  New-NetFirewallRule -DisplayName "SKILL LINK" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8080,4500
  ```
- **Test the plumbing first.** On the other machine open
  `http://<address>:8080/api/health`. JSON means the network is fine and the
  problem is elsewhere; a timeout means the two machines can't reach each other.
- **Campus and public Wi-Fi often block device-to-device traffic** (client
  isolation), and nothing on this end can change that. Put both machines on a
  phone hotspot instead — it's the quickest way to rule the network out.

> On another machine the address is `http://<ip>:8080`, which is not a secure
> origin, so **the browser refuses GPS**. The location screen detects this and
> offers manual coordinate entry — long-press your spot in Google Maps and copy
> the two numbers. The Expo app has real GPS and isn't affected.

### Running the site on the other laptop too

The steps above need nothing installed on the other machine — a browser is
enough, and that is usually what you want.

If you'd rather have the project running on both laptops (two dev servers, one
shared marketplace), copy the folder across and on the **second** laptop:

```bash
npm install
echo "VITE_API_URL=http://172.23.51.211:4500" > .env.local   # the FIRST laptop's address
npm run web
```

`npm run web` starts only the website — **not** a second server. Both machines
then talk to the one server, so they share the same tasks, chats and accounts.

> Don't run `npm run dev` on the second laptop. That starts another server with
> its own empty database, and the two would never see each other's tasks.

**The first account created on an empty database becomes the admin.** Create
yours first, then hand the app to everyone else.

To serve the built web app from the server itself (one address, one port):

```bash
npm run serve
```

The marketplace is then at `http://<your-ip>:4500` and the admin page at
`http://<your-ip>:4500/admin`.

### The mobile app

```bash
cd mobile
npm start
```

Scan the QR code with **Expo Go**. On first launch it asks for the server
address — it pre-fills the machine that served the bundle, which is usually
right, so you can normally just tap **Connect**.

---

## How it works

### Getting into the website

**The website has no login page.** It asks the server who exists, shows the
accounts as a list, and signs you in as whichever one you tap — no code, no
password. Signing out returns to that list.

This is a deliberate trade for a marketplace that runs on one laptop: switching
between a poster and an acceptor to try something out costs one click instead of
two rounds of OTP. It is also exactly as open as it sounds — **anyone who can
reach the server can become any account, the admin included.** Only run it on a
network you trust, and don't expose port 4500 to the internet.

Accounts are still *created* through the phone app, which kept the real gate.

### One phone number, one account

That gate still exists, and the **phone app** is where it lives. Sign-in there is
phone + OTP: the server generates a real six-digit code with a CSPRNG, expires it
after five minutes, limits attempts, and enforces a resend cooldown. Registering
a second account against a number that already exists is impossible.

Out of the box there is no SMS gateway, so the code is printed in the server
terminal, returned to the sign-in screen, and listed in the admin page's OTP log.

### Sending the code for real

Copy `server/.env.example` to `server/.env`, uncomment one provider, paste your
key, and restart. Nothing else changes anywhere in the app.

**By email** — free, and working in about five minutes:

```env
EMAIL_PROVIDER=gmail
GMAIL_USER=you@gmail.com
GMAIL_APP_PASSWORD=abcd efgh ijkl mnop
```

That App Password is *not* your Google password — Google blocks those for mail
sending. Turn on 2-Step Verification at
[myaccount.google.com/security](https://myaccount.google.com/security), then
generate one at
[myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords)
(the page only appears once 2-Step Verification is on) and paste the sixteen
characters in. Any other SMTP host works too with `EMAIL_PROVIDER=smtp`, and
Resend is there if you'd rather use an HTTP API than SMTP.

**By SMS** — every option costs money, or paperwork, or both:

| Provider | Best for | What you need |
| --- | --- | --- |
| **Fast2SMS** | Quickest start in India | An API key from *Dev API*, plus wallet credit. |
| **MSG91** | Production use in India | Auth Key + an OTP Template ID. Needs DLT registration. |
| **Twilio** | Outside India | Account SID, Auth Token, and a paid number. Indian delivery also needs DLT. |

```env
SMS_PROVIDER=fast2sms
FAST2SMS_API_KEY=your_key_here
FAST2SMS_ROUTE=q
```

That `FAST2SMS_ROUTE` line is the one that decides whether you send today or in a
month. TRAI requires **DLT registration** — business documents, two to six weeks —
for the domestic OTP route that every provider defaults to. Fast2SMS's `q`
("Quick SMS") route leaves over an international gateway, where the domestic DLT
rules don't apply, so it works the moment the wallet has credit. It costs more per
message and carries no sender ID, which is a fair trade for not being blocked.
Move to `FAST2SMS_ROUTE=otp` once DLT clears. If you leave it on `otp` without
DLT, the provider's refusal is caught and reported with this way out.

The two are independent — run either, or both, and the same code goes down every
channel that's switched on. Check what the server thinks is configured, and send
yourself a live test message, without sitting through a sign-in:

```bash
npm run check:otp -- you@gmail.com 9876543210
```

Pass an address, a 10-digit mobile number, or both — each one that's given gets a
real test message through the channel that carries it. This is worth doing before
handing the app to anyone: a key can look right, sit in `server/.env`, and still
be refused for want of wallet credit or an unregistered DLT template. The check
reads the provider's own error and says which of those it is.

The startup banner then reads `OTP by email via gmail` (and/or `OTP by SMS via
fast2sms`) instead of `OTP codes are printed here`.

### Signing in with an email

Once email delivery works, the sign-in screen offers **Email me the code
instead**. It only accepts an address already on an account — the phone number
is still the identity, and signing up still starts with the number. The reason
is not politeness: if you could name any address at request time, anyone could
ask for a code on someone else's number and have it mailed to themselves.

Signing in that way never tells the browser which number the account uses. It
gets an opaque handle to verify against and a masked hint like `98•••••210`, so
knowing an address doesn't reveal the number behind it.

Two things happen automatically the moment delivery works:

- **The code stops being sent to the browser.** While there's no gateway it has
  to come back, or nobody could sign in; once it reaches a phone or an inbox,
  returning it would hand every account to anyone who can call the endpoint.
- **The admin OTP log masks codes** to `••••••`, so an admin can't read their
  way into someone else's account.

If your provider rejects a request — expired credit, bad key, unregistered
template — the app does **not** lock everyone out. It logs the failure, prints
the code in the terminal as before, and sign-in keeps working.

The code itself is always generated and verified by this server; the provider
only carries it. That keeps expiry, attempt limits and the one-number-one-account
rule under your control rather than a third party's.

### The 3 km rule

Turning on location stores an exact fix on the server — and that exact fix never
leaves it. Everything sent to a client is snapped to a ~250 m grid with a
deterministic per-owner offset, so the blur is stable and can't be averaged away
across refreshes. Feeds are cut by great-circle distance server-side, so nothing
outside 3 km ever reaches a device.

> **Browsers only hand out GPS on a secure origin.** On this laptop
> (`localhost`) that's satisfied. Opening the web app on a phone or second
> machine over `http://192.168.x.x` is *not* a secure origin, so Chrome refuses
> without even prompting. The app detects this and offers manual coordinate
> entry instead. The Expo app has full GPS and isn't affected.

### Becoming a task acceptor

Posting tasks needs no approval. Accepting them does:

1. Pick "I'm here to accept tasks" during onboarding.
2. Submit full name, qualification, Aadhaar, skills, interests, experience,
   social profiles and licence/certificate files.
3. The submission appears on the **admin page** under *Pending approvals*, with
   the Aadhaar unmasked (checking it is the point) and every licence openable.
4. The admin approves or sends it back with a note.
5. Only after approval can the account apply for tasks or be discovered nearby.

Everyone else sees the Aadhaar masked to its last four digits, and a licence
only shows a verified tick once an admin has cleared it.

### The progress status bar

Once a poster hires someone, the two get a conversation and a status bar:

- The poster lays out steps, each with a time allowance.
- The acceptor agrees, or asks for a step to be **amplified** — the clock on
  every step starts only once both sides have signed off.
- For each step the acceptor submits proof: a photo, a video, a meeting link or
  a note. It's mirrored into the chat, so the thread is the whole record.
- The poster approves step by step, or marks one **not approved** with a reason.

### TOO LATE and SCAM / FRAUD

- A step past its deadline is flagged automatically. **Report too late** unlocks
  the moment anything is overdue; three misses also unlock marking steps as not
  approved. Each report dents the rating, and every third becomes a strike.
- **Report scam or fraud** goes to the admin rather than auto-punishing on one
  person's word. If upheld it's a strike.
- Strikes carry escalating fines (₹500 → ₹1,500 → ₹3,000). **Three strikes bans
  the account** and signs it out of every device.

### Payment

The wallet is an **in-app ledger — no real money moves anywhere.** It exists so
the trust sequence works end to end: the poster funds escrow when they hire, the
amount is held while work happens, and it's released to the acceptor only once
every step is approved. Swapping in a real gateway means replacing the two
handlers under `/tasks/:id/escrow` and the top-up endpoint; nothing else changes.

### Teams

A team or company can list itself for a one-off ₹499 (from the same simulated
wallet) with its members, skills and rate. Clients within 3 km then see the whole
crew and can hire them together.

---

## Layout

```
server/                 Node + Express + Socket.IO — the only source of truth
  src/store.js          Atomic JSON persistence to server/data/db.json
  src/auth.js           OTP, sessions, admin gate
  src/model.js          Strikes, fines, ratings, location blurring, projections
  src/routes/           auth · tasks · chat · users · admin
  public/admin.html     The admin page — standalone, its own sign-in
  data/                 db.json + uploads/  ← everything lives here

src/                    The web marketplace (React + Vite + Tailwind)
  lib/api.ts            Every server call
  lib/socket.ts         Live updates
  auth/AuthStore.tsx    Sign-in and onboarding state
  store/AppStore.tsx    Everything loaded, kept in sync by socket

mobile/                 Expo app for Expo Go
  src/api.js            Server discovery + the same API
  src/screens/          Auth · Feed · TaskDetail · Chat · MyTasks · Me
```

## Live sync

Every client — a browser on this laptop, a browser on another machine, the Expo
app on a phone — holds a session token and joins a private room named after its
user id. Approving a milestone on a phone redraws the browser within the same
second, and vice versa. Reconnecting after a Wi-Fi drop triggers a full reload
rather than trusting a stale screen.

## Commands

| Command | What it does |
| --- | --- |
| `npm run setup` | Installs both the web and server dependencies |
| `npm run dev` | Runs the server and the web dev server together |
| `npm run server` | Just the server |
| `npm run web` | Just the web dev server |
| `npm run serve` | Builds the web app and serves everything from the server |
| `npm run check:otp` | Reports which OTP channels are configured; pass an email and/or mobile number to send a live test |
| `node reset-data.mjs` | Wipes all data (asks for confirmation first) |

Run the server on a different port if 4500 is taken:

```bash
SKILLLINK_PORT=4600 npm run server
```

...and point the web app at it with `VITE_API_URL=http://localhost:4600`.
