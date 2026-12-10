# T3 Wrapped

A look back at your year in [T3 Code](https://github.com/pingdotgg/t3code), as a standalone
website. It connects to T3 Code running on your own computers, one or several, and reads your year
from them; nothing is uploaded or collected. Work that appears on more than one computer, such as a
thread handed from one to another, is counted once.

Unofficial. Not affiliated with or endorsed by T3 Tools, Inc.

## Layout

This repository was extracted from the T3 Code monorepo (branch `feat/wrapped-site`, commit
`a2ad4a137a`). It keeps the monorepo's layout so the code is unchanged:

- `site/` is the website: the Wrapped page, its setup flow, and the parts of the T3 Code web app it
  uses to connect to a server.
- `packages/` holds trimmed copies of the shared T3 Code packages the site imports. Only the files
  the site actually reaches are included.

Every dependency is pinned to the version the monorepo used, and `patches/` carries the monorepo's
patch to `effect`.

## Commands

Requires Node 26 and pnpm 12.

```sh
pnpm install
pnpm dev        # local dev server
pnpm build      # production build into site/dist
pnpm preview    # serve the production build, with the live site's headers
pnpm check      # formatting, lint, types and tests; GitHub runs this on every push
pnpm format     # fix formatting
```

## Deploying

The site is served as static files from the `t3code-wrapped` Vercel project, at
https://t3-wrapped.vercel.app. Link this checkout once with `vercel link` (it writes the
git-ignored `.vercel/` folder), then:

```sh
pnpm deploy:preview      # a preview URL; production is untouched
pnpm deploy:production   # t3-wrapped.vercel.app
```

Both run the checks first and refuse to deploy uncommitted changes. Production also has to be `main`,
matching GitHub. `site/vercel.json` sets the live site's caching and security headers.

## License

T3 Code's source is MIT licensed; see [LICENSE](LICENSE). That license covers the source code only,
not T3 Code's name or branding.
