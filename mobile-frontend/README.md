# SKILL LINK — Mobile Frontend

The phone app. React Native 0.86 on Expo SDK 57, written in JavaScript.

Deliberately dependency-light: navigation is a small hand-rolled stack rather
than a library, because a short dependency list is what makes "scan the QR code
and it runs" reliable in Expo Go.

## Layout

| Path | What it is |
| :--- | :--- |
| `App.js` | The navigation stack and the five tabs |
| `src/screens/` | One file per screen — feed, task detail, chat, wallet, profile |
| `src/screens/Connect.js` | Asks for the server address on first launch |
| `src/screens/Auth.js` | Sign in with a one-time code |
| `src/api.js` | Talks to the server; remembers the address and the session |
| `src/store.js` | App-wide state |
| `src/socket.js` | Live updates |
| `src/theme.js`, `src/ui.js` | Colours, spacing and shared components |
| `app.json` | Expo configuration, permissions and plugins |

## Running it

```bash
npm install
npx expo start --tunnel     # then scan the QR with Expo Go
```

`--tunnel` is worth the extra startup: plain LAN mode fails on any network that
isolates clients from each other, which most campus and office Wi-Fi does.

The app asks for the server's address on first launch and checks it against
`/api/health` before saving it.
