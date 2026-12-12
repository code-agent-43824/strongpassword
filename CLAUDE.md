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

- The generator page exists three times: `index.html`, `ru/index.html`, `en/index.html`. They differ
  in `lang`, canonical and alternate URLs and localized text; a markup change goes into all three.
- UI strings live in the `dictionary` object in `app.js`, one block per language; both change together.
- `index.md` is the markdown home page served for `Accept: text/markdown`. `deploy/caddy.example`
  advertises its size in the `x-markdown-tokens` header, which has been updated by hand whenever
  `index.md` changed; nothing checks it.
- MCP metadata is duplicated by value: the server version in `.well-known/mcp.json`,
  `.well-known/mcp/server-card.json`, `.well-known/openapi.json` and `serverInfo` in `mcp-server.js`;
  the protocol version in `PROTOCOL_VERSION` (`mcp-server.js`) and the two `.well-known` MCP files.
  Change them together.
- `PRESETS` in `src/password-core.js` is an alias of `PURPOSE_PROFILES`.

## Settled decisions

- The MCP endpoint is read-only and exposes no tools: it never generates, receives, stores or logs
  passwords or goal text. Reason: passwords and goals must stay on the user's device (`README.md`,
  `ROADMAP.md`).
- No analytics and no password backend; the site is static (`ROADMAP.md`).
- No OAuth, A2A, commerce or other integrations added only to raise an agent-readiness score
  (`ROADMAP.md`, section 5).
- The goal-password bit count is an explicit full-character-search estimate that excludes dictionary
  and goal-aware guessing; the UI and docs must keep saying so (`README.md`).

## Deployment

Production is https://strongpassword.site. Per the examples in `deploy/`, Caddy serves the static files from
`/var/www/strongpassword` and proxies `/mcp` to `mcp-server.js`, which runs as a systemd unit.
No workflow in this repository deploys, so deployment is manual (AGENTS.md §6).
