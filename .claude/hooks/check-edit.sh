#!/usr/bin/env bash
# PostToolUse hook for Write|Edit: error-proof each edit as it happens.
# Type errors and JS syntax errors go straight back to the agent that made
# the edit (exit 2 sends stderr to Claude), so mistakes are caught at the
# station instead of three stages later.
set -uo pipefail

input=$(cat)
file=$(jq -r '.tool_input.file_path // empty' <<<"$input")
[[ -z "$file" || ! -f "$file" ]] && exit 0

# Work out which checkout the file lives in. Builders edit inside their own
# worktree, so this is usually .claude/worktrees/<name>, not the main checkout.
root=$(git -C "$(dirname "$file")" rev-parse --show-toplevel 2>/dev/null) || exit 0
[[ -d "$root/node_modules" ]] || exit 0

case "$file" in
  *.ts)
    if ! out=$(cd "$root" && npx --no-install tsc --noEmit -p . 2>&1); then
      echo "Type check failed after editing $file:" >&2
      head -n 30 <<<"$out" >&2
      exit 2
    fi
    ;;
  *.js | *.mjs)
    if ! out=$(node --check "$file" 2>&1); then
      echo "Syntax error in $file:" >&2
      head -n 20 <<<"$out" >&2
      exit 2
    fi
    ;;
esac
exit 0
