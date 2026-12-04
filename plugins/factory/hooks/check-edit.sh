#!/usr/bin/env bash
# PostToolUse hook for Write|Edit: error-proof each edit as it happens.
# Runs the per-file checks listed under `editChecks` in factory/config.json
# for the edited file. A failing check goes straight back to the agent that
# made the edit (exit 2 sends stderr to Claude), so mistakes are caught at the
# station instead of three stages later.
#
#   "editChecks": { "*.ts": "npx --no-install tsc --noEmit -p .", "*.py": "ruff check {file}" }
#
# Keys are globs matched against the path relative to the repository root
# (`*` also matches `/`). `{file}` is replaced with that path. Commands run
# from the root of the checkout the file lives in.
set -uo pipefail

input=$(cat)
file=$(jq -r '.tool_input.file_path // empty' <<<"$input")
[[ -z "$file" || ! -f "$file" ]] && exit 0

# Work out which checkout the file lives in. Builders edit inside their own
# worktree, so this is usually .claude/worktrees/<name>, not the main checkout.
root=$(git -C "$(dirname "$file")" rev-parse --show-toplevel 2>/dev/null) || exit 0
config="$root/factory/config.json"
[[ -f "$config" ]] || config="${CLAUDE_PROJECT_DIR:-}/factory/config.json"
[[ -f "$config" ]] || exit 0

rel="${file#"$root"/}"
while IFS=$'\t' read -r pattern cmd; do
  [[ -z "$pattern" ]] && continue
  # shellcheck disable=SC2053
  [[ "$rel" == $pattern ]] || continue
  cmd="${cmd//\{file\}/$(printf '%q' "$rel")}"
  if ! out=$(cd "$root" && bash -c "$cmd" 2>&1); then
    echo "Check failed after editing $rel ($cmd):" >&2
    head -n 30 <<<"$out" >&2
    exit 2
  fi
done < <(jq -r '.editChecks // {} | to_entries[] | "\(.key)\t\(.value)"' "$config" 2>/dev/null)
exit 0
