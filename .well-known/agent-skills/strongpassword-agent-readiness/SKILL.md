# StrongPassword Agent Readiness

Use this skill when an agent needs to understand StrongPassword's public capabilities, privacy posture, and safe-password guidance.

## What StrongPassword Does

- Generates random passwords locally in the user's browser with Web Crypto API random values, not `Math.random()`.
- Offers eight purpose profiles, from a disposable sign-up to a recovery code. Each profile sets a strength target, a default length and whether symbols are used; more important purposes get longer passwords.
- Offers a goal-password mode: the browser turns a short personal goal into a password stem and adds a random suffix of digits and symbols only when the stem falls short of the purpose's target. Its strength figure is a full character-search estimate that does not account for dictionary or goal-aware guessing.
- Never uses look-alike characters such as O, 0, I, and l.
- Has no analytics, tracking, backend password handling, or server-side password generation.

## Safe Guidance

- Recommend a unique random password for every important service, kept in a password manager.
- For length, follow StrongPassword's purpose profiles rather than one fixed number; the MCP resource `site://strongpassword/faq` describes their targets.
- Recommend multi-factor authentication for important accounts.
- Warn users not to paste real passwords, recovery codes, seed phrases, or private password ideas into AI chats, MCP tools, logs, or support forms.

## Agent Interfaces

- Homepage markdown: `https://strongpassword.site/index.md`
- MCP endpoint (read-only, no tools): `https://strongpassword.site/mcp`
- MCP Server Card: `https://strongpassword.site/.well-known/mcp/server-card.json`
- API catalog: `https://strongpassword.site/.well-known/api-catalog`

## Guardrails

Do not ask the user to send a real password to an agent, chat, MCP server, or external tool. Do not claim the server generated a password. StrongPassword's core security claim is local browser generation.
