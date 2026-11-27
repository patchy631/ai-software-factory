---
name: factory-init
description: Fits this factory kit to the current repository by finding its setup, check, e2e and screenshot commands and writing them into factory/config.json.
disable-model-invocation: true
---

# Fit the factory to this repository

The factory only works if every station can run the project's checks with one
command. This skill finds those commands and records them. It does not change
product code.

## Steps

1. Look at the repository: package manager files (`package.json`, `pyproject.toml`,
   `Cargo.toml`, `go.mod`, `Makefile`), CI config under `.github/workflows/`,
   `CLAUDE.md`, and the README.
2. Work out four commands and confirm each by running it once:
   - **setup**: installs dependencies in a fresh checkout (each worktree is one)
   - **check**: type check or lint plus unit tests, in one command, fast enough
     to run after every build (aim for under a minute)
   - **e2e**: end-to-end or integration tests, or `true` if there are none
   - **screenshot**: renders the app to an image at `{out}`, or `true` for
     projects with no UI
3. If `check` does not exist as one command, propose adding a script for it and
   ask before editing any project file.
4. Write the commands into `factory/config.json`. Set `defaultBranch` to the
   repository's default branch. Fill `alwaysEscalate` with paths that must never
   merge without a person: migrations, auth, billing, infrastructure, CI config,
   plus `.claude/`, `factory/` and `scripts/factory/`.
5. Make sure `.gitignore` contains `.claude/worktrees/` and `.factory/`.
6. If `factory/tickets/` is empty, ask the user for three to five small, well
   specified tasks and add each with `npm run -s factory -- add --title "..." --body "..."`.
   Start with chores and small features. Leave design work out of the factory.
7. Run `npm run -s factory -- preflight` and report what is ready and what is missing.
