import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react-swc";
import path from "path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./web-frontend/src/test/setup.ts"],
    include: ["web-frontend/src/**/*.{test,spec}.{ts,tsx}", "tests/**/*.spec.ts"],
    /**
     * The suites under tests/ drive the Express app through supertest and have
     * no DOM at all; each declares `@vitest-environment node` at the top, which
     * overrides the jsdom default set here for the component tests.
     */
    testTimeout: 30000,
  },
  resolve: {
    alias: { "@": path.resolve(__dirname, "./web-frontend/src") },
  },
});
