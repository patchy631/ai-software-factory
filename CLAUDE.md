# Paper Tracker

A small reading-list app for AI papers. It exists to demonstrate an AI
software factory: most changes here are made by agents running the `/factory`
skill, not by hand.

## Stack

- Server: Node 22.18+ running TypeScript directly (type stripping), `node:http`, `node:sqlite`. No framework.
- Client: plain HTML, CSS and JavaScript in `public/`. No build step.
- Data: `data/seed-papers.json` seeds a SQLite database on first run.

## Commands

- `npm start` runs the app on http://localhost:3000
- `npm run check` type checks and runs unit tests. Must pass before any commit.
- `npm run e2e` runs Playwright tests. Set `PW_CHANNEL=chrome` to use installed Chrome.
- `npm run screenshot -- --out <file.png>` renders the app to an image.
- `npm run factory -- <command>` is the factory CLI (see `scripts/factory/cli.ts`).

## Conventions

- Keep the client dependency-free. Styles go in `public/styles.css`, not inline.
- Give interactive elements an accessible label or a `data-testid` so tests can find them.
- Every user-visible behavior gets a Playwright test in `e2e/`. Server logic gets a `node:test` test in `test/`.
- Do not change the database schema without a ticket that says so.

## The factory

- Tickets live in `factory/tickets/`, specs in `factory/specs/`, run records in `factory/runs/`.
- Only the `/factory` skill writes to `factory/`, through the CLI.
- Builders work in git worktrees under `.claude/worktrees/` and never touch the main checkout.
