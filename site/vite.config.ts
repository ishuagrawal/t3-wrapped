import { vite as gtCompiler } from "@generaltranslation/compiler";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite-plus";

import vercel from "../vercel.json" with { type: "json" };

// The T3 Code release this site was extracted from. The shared connection code compares it with
// the paired server's version to word its version warnings.
const T3_CODE_VERSION = "0.1.13";

// The site only talks to a T3 Code server the visitor pairs with, so the app's cloud, relay and
// hosted-app settings stay empty, as they were in the monorepo's Wrapped build.
const unset = [
  "VITE_WS_URL",
  "VITE_HTTP_URL",
  "VITE_T3CODE_RELAY_URL",
  "VITE_CLERK_PUBLISHABLE_KEY",
  "VITE_CLERK_JWT_TEMPLATE",
  "VITE_CLERK_CLI_OAUTH_CLIENT_ID",
  "VITE_RELAY_OTLP_TRACES_URL",
  "VITE_RELAY_OTLP_TRACES_DATASET",
  "VITE_RELAY_OTLP_TRACES_TOKEN",
  "VITE_HOSTED_APP_URL",
  "VITE_HOSTED_APP_CHANNEL",
  "T3CODE_DESKTOP_UPDATE_REPOSITORY",
  "VITE_RELEASE_CHANNEL",
];

export default defineConfig({
  plugins: [
    // Hashes each <T> and message template before React Compiler reads the file.
    { ...gtCompiler(), apply: "build" },
    react({ compiler: true }),
    tailwindcss(),
  ],
  // Keeps hosts from baking their own VITE_ settings into the site; Vercel adds its analytics config.
  envPrefix: "T3_WRAPPED_",
  define: {
    ...Object.fromEntries(unset.map((key) => [`import.meta.env.${key}`, JSON.stringify("")])),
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
