// Deploys the site to Vercel, from committed code only. Production also has to be `main` as GitHub
// has it, so the live site never drifts from it.
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const dist = join(root, "site/dist");

const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();

const stop = (message) => {
  console.error(`Not deployed: ${message}`);
  process.exit(1);
};

const run = (command, args, cwd = root) => {
  const { status, error } = spawnSync(command, args, { cwd, stdio: "inherit" });
  if (status !== 0) stop(`\`${command} ${args.join(" ")}\` failed${error ? `: ${error.message}` : "."}`);
};

const target = process.argv[2];
if (target !== "preview" && target !== "production") {
  stop("say where to deploy: `preview` or `production`.");
}
if (!existsSync(join(root, ".vercel/project.json"))) {
  stop("link this checkout to the Vercel project first, with `vercel link`.");
}
if (git("status", "--porcelain")) {
  stop("there are uncommitted changes. Commit them or set them aside first.");
}
if (target === "production") {
  const branch = git("branch", "--show-current");
  if (branch !== "main") stop(`production deploys from \`main\`, and this is \`${branch}\`.`);
  git("fetch", "--quiet", "origin", "main");
  if (git("rev-parse", "HEAD") !== git("rev-parse", "FETCH_HEAD")) {
    stop("`main` doesn't match GitHub. Pull or push first.");
  }
}

run("pnpm", ["check"]);
run("pnpm", ["build"]);
cpSync(join(root, ".vercel"), join(dist, ".vercel"), { recursive: true });
cpSync(join(root, "site/vercel.json"), join(dist, "vercel.json"));
run("vercel", ["deploy", "--yes", ...(target === "production" ? ["--prod"] : [])], dist);
