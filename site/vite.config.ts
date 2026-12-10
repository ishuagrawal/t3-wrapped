import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite-plus";

import vercel from "../vercel.json" with { type: "json" };

// The T3 Code release this site was extracted from. The shared connection code compares it with
// the paired server's version to word its version warnings.
const T3_CODE_VERSION = "0.1.13";

export default defineConfig({
  plugins: [react({ compiler: true }), tailwindcss()],
  // Keeps hosts from baking their own VITE_ settings into the site; Vercel adds its analytics config.
  envPrefix: "T3_WRAPPED_",
  define: {
    "import.meta.env.APP_VERSION": JSON.stringify(T3_CODE_VERSION),
  },
  resolve: {
    tsconfigPaths: true,
    dedupe: ["react", "react-dom"],
  },
  worker: { format: "es" },
  // Source maps stay off: the site is deployed as static files, and the repository is private.
  build: { sourcemap: false },
  // `pnpm preview` sends the live site's headers, so a content policy that blocks something shows up.
  preview: {
    headers: Object.fromEntries(
      vercel.headers
        .filter(({ source }) => source === "/(.*)")
        .flatMap(({ headers }) => headers.map(({ key, value }) => [key, value])),
    ),
  },
  fmt: { ignorePatterns: ["dist/**", "node_modules/**"] },
  lint: { ignorePatterns: ["dist/**", "node_modules/**"] },
});
