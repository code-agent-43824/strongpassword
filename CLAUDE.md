@AGENTS.md

# CLAUDE.md

The line above imports the shared rules; nothing from them is restated here. This file holds
only what the code does not show.

## Commands

```bash
npm test                                  # node --test: discovers test/*.test.js
node --test test/password-core.test.js    # a single test file
npm run check                             # node --check on app.js, src/password-core.js, mcp-server.js
npm start                                 # static site on http://localhost:3002
npm run start:mcp                         # read-only MCP endpoint on http://127.0.0.1:3003/mcp
```

The work is done when `npm test` and `npm run check` pass. CI (`.github/workflows/check.yml`, Node 22)
runs both on every push. There is no linter, formatter or build step, and no npm dependencies.

## What the code does not show

- The generator page exists three times: `index.html`, `ru/index.html`, `en/index.html`.
  `ru/index.html` is a byte copy of `index.html` whose canonical is `/`; `en/index.html` differs in
  `lang`, URLs and localized text. A markup change goes into all three; `test/seo.test.js` fails
  when the two Russian copies differ or the sitemap and canonicals disagree.
- UI strings live in the `dictionary` object in `app.js`, one block per language; both change together.
- `index.md` is the markdown home page served for `Accept: text/markdown`. Its `x-markdown-tokens`
  header is the word count of `index.md` (`wc -w`): the deploy writes it to `.markdown-tokens` in
  the release, Caddy reads that file through `{file.*}` (`deploy/caddy.example`), and the deploy
  rolls back if the live header disagrees. A server whose Caddy still has a fixed number fails
  every deploy that changes `index.md`.
- MCP metadata is duplicated by value: the server version in `.well-known/mcp.json`,
  `.well-known/mcp/server-card.json`, `.well-known/openapi.json` and `serverInfo` in `mcp-server.js`;
  the protocol version in `PROTOCOL_VERSION` (`mcp-server.js`) and the two `.well-known` MCP files.
  Change them together; `test/mcp-server.test.js` fails when they differ.
- `PRESETS` in `src/password-core.js` is an alias of `PURPOSE_PROFILES`.

## Settled decisions

- The MCP endpoint is read-only and exposes no tools: it never generates, receives, stores or logs
  passwords or goal text. Reason: passwords and goals must stay on the user's device (`README.md`,
  `docs/ROADMAP.md`).
- No analytics and no password backend; the site is static (`docs/ROADMAP.md`).
- No OAuth, A2A, commerce or other integrations added only to raise an agent-readiness score
  (`docs/ROADMAP.md`, section 5).
- Deployment is automatic on push to `main` (owner's decision, 2026-12-12), following the
  pipeline of the owner's other projects.
- The goal-password bit count is an explicit full-character-search estimate that excludes dictionary
  and goal-aware guessing; the UI and docs must keep saying so (`README.md`).

## Deployment

- **A push to `main` deploys to production** through CI (job `deploy-production` in
  `.github/workflows/check.yml`), after the `test` job and unless the head commit message
  contains `[skip deploy]`. Commits that change no runtime file (docs, agent instructions) carry
  `[skip deploy]`. The deploy needs no manual work on the server, so any agent may push and
  thereby deploy.
- `scripts/deploy-production.sh` runs on the server: it builds an immutable release, reruns the
  tests on the server's Node, smoke-tests an MCP canary, switches the `/var/www/strongpassword`
  symlink atomically, restarts the MCP unit and rolls back on any failed check.
  `test/deploy-production.test.js` runs it against a fake server.
- Until the `production` environment on GitHub has its `PRODUCTION_*` settings the job only warns
  and deploys nothing. One-time setup, verification and manual rollback: `docs/OPERATIONS.md`.
- After a deploy, read the `deploy-production` job log (a successful run prints `deployed <sha>`)
  and check https://strongpassword.site/mcp/health.
- A release holds only the site: after the server-side tests the deploy drops every top-level
  entry listed in `scripts/dev-only.txt`. A new top-level file or directory that is not for the
  site goes into that list, or it becomes public.
- The files in `deploy/` are reference copies that CI never applies; changing them is manual
  work on the server.
- `.github/workflows/uptime.yml` checks production every half hour and opens an issue on an outage.
