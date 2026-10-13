import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  /**
   * Where the SKILL LINK server is.
   *
   * Defaults to this machine. On a second laptop that should join someone
   * else's marketplace, put their address in `.env.local`:
   *
   *   VITE_API_URL=http://192.168.1.5:4500
   *
   * loadEnv is what makes that file visible here — Vite does not put it on
   * process.env for the config itself.
   */
  const env = loadEnv(mode, process.cwd(), "");
  const SERVER = env.VITE_API_URL || "http://localhost:4500";

  return {
    /**
     * The app lives in this folder, not at the repository root. Passing
     * --config does not move Vite's root, so it is set explicitly here —
     * otherwise index.html is looked for one level up and the build fails.
     */
    root: __dirname,
    server: {
      host: "::",
      port: 8080,
      hmr: { overlay: false },
      /**
       * Vite refuses requests whose Host header it does not recognise, which
       * is right for a dev server but blocks every tunnel — the phone arrives
       * as `something.loca.lt`, not `localhost`. These are the hostnames used
       * to put the app on a real phone when the Wi-Fi isolates clients.
       */
      allowedHosts: [".loca.lt", ".ngrok-free.app", ".ngrok.io", ".exp.direct", ".trycloudflare.com"],
      /**
       * Everything reachable on one address.
       *
       * Without this the marketplace is on :8080 and the admin page is on
       * :4500, and typing /admin on the app's own address lands on its 404 —
       * exactly the wrong answer. Proxying means http://<your-ip>:8080/admin
       * works, and so do the API, uploads and the live socket.
       */
      proxy: {
        "/admin": { target: SERVER, changeOrigin: true },
        "/api": { target: SERVER, changeOrigin: true },
        "/uploads": { target: SERVER, changeOrigin: true },
        "/socket.io": { target: SERVER, changeOrigin: true, ws: true },
      },
    },
    /**
     * The built site goes to /dist at the repository root, not inside this
     * folder: the server serves it from there (backend/src/index.js), so the
     * two have to agree on one location.
     */
    build: {
      outDir: path.resolve(__dirname, "..", "dist"),
      emptyOutDir: true,
    },
    plugins: [react()],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
  };
});
