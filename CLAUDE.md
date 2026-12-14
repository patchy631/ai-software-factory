# Paper Tracker

A personal research inbox for AI papers: papers come in, you triage them, read
them, and track progress. It exists to demonstrate an AI software factory: most
changes here are made by agents running the factory plugin's `/factory:run`, not by hand.

## Stack

- Server: Node 22.18+ running TypeScript directly (type stripping), `node:http`, `node:sqlite`. No framework.
- Client: plain HTML, CSS and ES modules in `public/`. No build step, no runtime dependencies.
- Data: SQLite. The schema comes from numbered SQL files in `migrations/`; `data/seed-papers.json` seeds an empty database.
- LLM: `src/llm.ts` calls OpenRouter chat completions. Tests use saved fixtures, never the network.

## Commands

- `npm start` runs the app on http://localhost:3000 and loads `.env` if present (see `.env.example`).
- `npm run check` type checks and runs unit tests. Must pass before any commit.
- `npm run e2e` runs Playwright tests. Set `PW_CHANNEL=chrome` to use installed Chrome.
- `npm run screenshot -- --out <file.png> [--path '/#/paper/1706.03762'] [--width 390] [--theme dark]` renders the app to an image.
- `npm run factory -- <command>` is the factory CLI (see `plugins/factory/scripts/cli.ts`). Inside Claude Code it is also on PATH as `factory`.
- Delete `data/papers.db` to reseed your local database.

`test`, `e2e` and `screenshot` set `LLM_FIXTURES=1`, so they run offline.

## Layout

```
src/server.ts          HTTP server: GET /api/papers, PATCH /api/papers/:id, static files
src/db.ts              migrations runner, seeding, queries
src/llm.ts             OpenRouter client with fixture mode
migrations/NNN-*.sql   schema, applied in order, tracked in schema_migrations
public/index.html      app shell (sidebar, main pane, toast region)
public/css/            tokens.css (design tokens) -> base.css -> layout.css -> components.css
public/js/main.js      boot, render loop, routing, focus, sidebar drawer
public/js/             state.js (store + selectors), api.js, router.js, status.js, tags.js, icons.js, dom.js (h helper)
public/js/views/       sidebar, list, detail, reader, states, menu, status-menu, toast
public/js/arxiv.js     arXiv abstract and PDF URLs
test/                  node:test unit tests; test/fixtures/llm/ holds LLM fixtures
e2e/                   Playwright specs, one per area; screenshot.ts
```

Routes are hash based: `#/`, `#/to-read`, `#/reading`, `#/read`, each with optional `?tag=<name>`, `#/paper/<arxiv-id>`, and `#/paper/<arxiv-id>/read` (the in-app reader, which embeds the arXiv PDF in an iframe).

e2e tests that open the reader must answer arXiv requests with `page.route` (see `e2e/reader.spec.ts`) so they stay offline.

## Conventions

- Styles go in `public/css/`, never inline. Use the tokens in `tokens.css` for every color, size, space and radius; add a token rather than a raw value. Both light and dark themes must work.
- One client module per view under `public/js/views/`. Build DOM with `h()` from `dom.js`. Render from `state`; change state with `update()`.
- Give interactive elements an accessible name and a `data-testid` so tests and the evaluator can find them. Every control must work from the keyboard with a visible focus ring, and color must never be the only signal.
- Every user-visible behavior gets a Playwright test in `e2e/`. Server logic gets a `node:test` test in `test/`.
- e2e tests share one server and database and run one at a time. A test that changes data puts it back (see `e2e/status.spec.ts`).
- Schema changes: add a new numbered file in `migrations/` and never edit one that exists. Additive migrations merge without a human; any migration containing `DROP`, `RENAME` or `DELETE`, or any edit to an existing migration, escalates to a human.
- LLM calls go through `chat()` in `src/llm.ts`. Each request a test makes needs a fixture in `test/fixtures/llm/<key>.json`; a missing one fails with the exact path to create.
- Keep the existing API shape; extend it only when the data model changes.

## The factory

- Tickets live in `factory/tickets/`, specs in `factory/specs/`, run records in `factory/runs/`.
- Only the factory skills (`/factory:run`, `/factory:approve`, ...) write to `factory/`, through the CLI.
- The factory itself is a Claude Code plugin in `plugins/factory/`: agents, skills, hooks and the CLI.
- Builders work in git worktrees under `.claude/worktrees/` and never touch the main checkout.
- The ledger backend is set by `"state"` in `factory/config.json`: files (the default) or an optional Omnigraph graph (`factory/omnigraph/`, see the README). Omnigraph holds ledger state only; code stays in git and worktrees. `npm run test:factory` tests both backends.
