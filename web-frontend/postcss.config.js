import path from "path";
import { fileURLToPath } from "url";

const HERE = path.dirname(fileURLToPath(import.meta.url));

/**
 * Tailwind looks for its config starting at the working directory, and the
 * build is started from the repository root — one level above this app. Without
 * an explicit path it finds nothing, falls back to an empty `content`, and
 * emits a stylesheet with none of the project's classes in it.
 */
export default {
  plugins: {
    tailwindcss: { config: path.join(HERE, "tailwind.config.ts") },
    autoprefixer: {},
  },
};
