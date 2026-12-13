# T3 Wrapped

[![Your year in T3 Code: a pixel-art rocket launching past the year 2026](site/public/wrapped-og.png)](https://t3-wrapped.vercel.app/)

A look back at your year in [T3 Code](https://github.com/pingdotgg/t3code), as a standalone
website. It connects to T3 Code running on your own computers, one or several, and reads your year
from them; nothing is uploaded or collected. Work that appears on more than one computer, such as a
thread handed from one to another, is counted once.

Connections last only as long as they're needed. Their credentials stay in memory, and they end when
the story reaches its last chapter, on Disconnect, or when the tab closes. What each computer
reported stays in the browser, so the story still plays.

Unofficial. Not affiliated with or endorsed by T3 Tools, Inc.

## Layout

```
site/src/
  main.tsx    entry point
  story/      the Wrapped story: its page, chapters/, art/, stats/ and audio/
  scenarios/  made-up years that push the slides to their limits
  setup/      connecting computers: the setup panel, pairing and its clips/
  t3code/     the parts of the T3 Code web app the site runs on
packages/
  text/       the site's copy helpers
  ...         trimmed copies of the T3 Code packages the site imports
vercel.json   how Vercel builds the site, and its caching and security headers
```

Tests sit next to the code they cover. In `site/src`, `~/` means `t3code/`.

`t3code/` and T3 Code's packages were extracted from the T3 Code monorepo and keep its layout,
so they can still be compared with it. They hold only what Wrapped uses: it reads, and never changes
anything on a computer. Every dependency is pinned to the version the monorepo used.

## Commands

Requires Node 26 and pnpm 12.

```sh
pnpm install
pnpm dev        # local dev server; /scenarios.html on it shows every slide with awkward data
pnpm build      # production build into site/dist
pnpm preview    # serve the production build, with the live site's headers
pnpm check      # formatting, lint, types and tests
pnpm format     # fix formatting
```

## Deploying

Vercel deploys every push to `main` to https://t3-wrapped.vercel.app, and gives every other branch
a preview URL. It runs `pnpm check` before building, so a commit that fails never goes live.

## License

T3 Code's source is MIT licensed; see [LICENSE](LICENSE). That license covers the source code only,
not T3 Code's name or branding.
