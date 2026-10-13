# SKILL LINK — Web Frontend

The marketplace as a website. React 18 and TypeScript, built with Vite, styled
with Tailwind and shadcn/ui components.

## Layout

| Path | What it is |
| :--- | :--- |
| `src/pages/` | One file per screen — the feed, a task, chat, the wallet, admin |
| `src/pages/auth/` | Sign in, create an account, choose a role, onboarding |
| `src/auth/AuthStore.tsx` | Session state, and every call that changes it |
| `src/components/` | Shared UI, including the shadcn/ui primitives in `ui/` |
| `src/lib/api.ts` | The one place the app talks to the server |
| `src/lib/config.ts` | Works out the server address from the page's own origin |
| `src/lib/types.ts` | The shapes the API returns |
| `src/hooks/` | Reusable behaviour — sockets, toasts, media queries |
| `public/` | Static files served as-is |
| `index.html` | The single page everything mounts into |

## Running it

From the repository root, so the server starts too:

```bash
npm run dev        # web on 8080, API on 4500
```

The dev server proxies `/api`, `/admin`, `/uploads` and `/socket.io` to the
backend, so one address serves the whole product.

## Building

```bash
npm run build      # outputs to /dist at the repository root
```

The backend serves that folder when it exists, so a build plus `npm run server`
is the whole deployment.
