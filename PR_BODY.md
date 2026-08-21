# Land the server, the mobile app, and drop the website's login page

## Scope, up front

This PR is larger than its title suggests, and the reason is worth knowing before you read the diff: **the repository history had fallen a long way behind the working tree.** The Node/Express/Socket.IO server, the Expo mobile app, and the rewiring of the web app from `mockData.ts` onto the real API had never been committed. None of that could be separated out, because the files it touches were untracked in their entirety — there is no earlier version of `AuthStore.tsx` or `api.ts` to diff against.

So the diff is 81 files. Two things are actually happening:

1. **Everything that already existed on disk gets committed** (~the whole backend and mobile app, unchanged, as it has been running).
2. **One behavioural change on top:** the website loses its login page.

Reviewers should focus on (2). Part (1) is pre-existing, already-working code being recorded for the first time.

## The change: no login page on the website

The website no longer asks who you are. It asks the server which accounts exist, lists them, and signs you in as whichever one you tap — no code, no password. Signing out returns to that list.

Two new **unauthenticated** routes back it, in `server/src/routes/auth.js`:

| Route | Does |
| --- | --- |
| `GET /auth/accounts` | Lists who exists — id, username, name, avatar, role, admin, banned |
| `POST /auth/session` | Mints a session for the given `userId`. No proof asked for. |

### Why, and the trade

Switching between a poster and an acceptor to try something out used to cost two rounds of OTP. On a marketplace designed to run on one laptop, that is most of the friction in actually using it.

The cost is real and should not be glossed: **anyone who can reach the server can become any account, the admin included.** There is no credential left on that surface. That is acceptable on a trusted LAN and unacceptable anywhere else — it is written into the README next to the instructions, not buried.

This is also why the OTP routes are **left exactly as they were.** The phone app still proves who it is before it gets a session, and account creation still happens only there.

## What was removed on the web side

- `src/pages/auth/Login.tsx` — deleted, replaced by `src/pages/auth/ChooseAccount.tsx`
- `AuthStore.tsx` — lost `sendOtp`, `verifyOtp`, `resendOtp`, `changeNumber`, `register`, `loginWithPassword`, and the `phone` / `devCode` / `sentTo` state
- The `phone → otp → account` steps collapse to a single `choose` step
- `otpError` became `error` (it was already doing double duty for the provider-profile form)
- `api.ts` — the four now-dead auth wrappers and `OtpChallenge` are gone; `accounts()` and `signInAs()` replace them

Two pieces of copy were corrected because this change made them untrue: the Settings panel promised "signing out and back in with the same number brings you straight back here," and the README documented phone + OTP as the way into the website.

## `server/data/` is now gitignored

It is a live database holding real phone numbers, emails, **unmasked Aadhaar numbers**, exact GPS coordinates, bcrypt password hashes, live session tokens, and an uploaded licence image. It is runtime state, not source. It was not ignored and would have been published by this PR.

Nothing under `server/data/` is included here. `server/.env` was already ignored and remains so.

## Verification

Checked in a real browser against the running server:

- The switcher lists all three accounts on the server
- Clicking `@ewfwef` lands on the dashboard with real data loaded and the socket live
- Sign out returns to the switcher
- Signing in as `@yogeshkannah` drops the "Open the admin page" link — **identity genuinely switches and role gating still holds**
- `POST /auth/session` with an unknown id returns `404 {"error":"No such account."}`
- Zero console errors on a clean tab
- `vitest run` passes; no new `tsc` or `eslint` findings

## Known issue, pre-existing

`npx tsc --noEmit` reports two errors in `src/store/AppStore.tsx:91-92`: the `tasks.feed()` return type omits `nearestKm` and `ownOpenCount`, which the server does send. Unrelated to this change and left alone — the app runs, since Vite does not typecheck.
