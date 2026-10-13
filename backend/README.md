# SKILL LINK — Backend

The server. Node.js and Express 4, written as ES modules, with Socket.IO for
live updates.

Everything the marketplace knows lives in one JSON file on disk
(`data/db.json`), written atomically through `src/store.js`. There is no
database engine to install and nothing leaves the machine: pull the plug, start
the server again, and the same marketplace is there.

## Layout

| Path | What it is |
| :--- | :--- |
| `src/index.js` | Boots Express, mounts the routers, serves the built web app |
| `src/routes/` | `auth`, `tasks`, `chat`, `users`, `admin` — the whole HTTP surface |
| `src/model.js` | The domain: users, tasks, ratings, strikes, the money ledger |
| `src/store.js` | The JSON store — debounced, atomic writes |
| `src/auth.js` | Sessions, password hashing, one-time codes |
| `src/security.js` | Security headers, CSP, rate limiting |
| `src/google.js` | Verifies Google ID tokens against Google's JWKS |
| `src/sms.js`, `src/email.js` | Optional OTP delivery providers |
| `src/realtime.js` | Socket.IO rooms and events |
| `src/uploads.js` | Multer storage for proof photos and licences |
| `public/admin.html` | The admin console, served at `/admin` |

## Running it

```bash
npm install
npm start          # or, from the repository root: npm run dev
```

Listens on 4500 by default. `GET /api/health` answers without a session, which
is how a phone checks it can see the server.

## Configuration

Copy `.env.example` to `.env`. Nothing in it is required — with no SMS or email
provider configured, one-time codes are printed to the terminal. See that file
for Google sign-in, SMS and email setup.
