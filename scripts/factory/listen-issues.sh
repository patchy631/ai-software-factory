#!/usr/bin/env bash
# Intake for the factory: turns GitHub issues into tickets and runs them.
#
# Label an issue `factory` and this script, running on your machine, picks
# it up, files it as a ticket, runs the line on it with Claude Code in
# headless mode, and comments the outcome back on the issue.
#
#   scripts/factory/listen-issues.sh            # poll every 60s
#   POLL_SECONDS=30 scripts/factory/listen-issues.sh
#   scripts/factory/listen-issues.sh --once     # one pass, then exit
#
# Needs: gh (logged in), jq, claude. Runs on your Claude plan like any other session.
set -euo pipefail

LABEL="${FACTORY_LABEL:-factory}"
PICKED="${LABEL}:picked"
POLL_SECONDS="${POLL_SECONDS:-60}"
ROOT=$(git rev-parse --show-toplevel)
cd "$ROOT"

for bin in gh jq claude; do
  command -v "$bin" >/dev/null || { echo "listen-issues: '$bin' is not installed" >&2; exit 1; }
done

# Make sure the labels exist so the first `gh issue edit` doesn't fail.
gh label create "$LABEL" --color 5319e7 --description "Send this issue to the AI software factory" 2>/dev/null || true
gh label create "$PICKED" --color c5def5 --description "The factory has picked this issue up" 2>/dev/null || true

process_issue() {
  local number="$1" title="$2" body="$3" url="$4"

  if ! npm run -s factory -- preflight >/dev/null; then
    echo "listen-issues: main checkout not ready, skipping #$number for now" >&2
    return
  fi

  local body_file id
  body_file=$(mktemp)
  printf '%s\n\nGitHub issue: %s\n' "$body" "$url" >"$body_file"
  id=$(npm run -s factory -- add --title "$title" --body-file "$body_file" --source "github#$number")
  rm -f "$body_file"
  npm run -s factory -- commit-ledger "factory: intake github #$number as $id" >/dev/null

  gh issue edit "$number" --add-label "$PICKED" >/dev/null
  gh issue comment "$number" --body "Picked up by the factory as \`$id\`. Running the line now." >/dev/null
  echo "listen-issues: #$number -> $id, running the line"

  # Headless Claude Code runs the same /factory skill you run by hand.
  # Permissions come from .claude/settings.json. Nothing can prompt, so
  # anything not allowed there is denied instead of waiting forever.
  claude -p "/factory run $id" \
    --output-format json \
    --permission-mode acceptEdits \
    --permission-prompts none \
    >"factory/runs/$id.claude.json" || true

  local status cost
  status=$(npm run -s factory -- show "$id" | sed -n 's/^status: //p' | head -n1)
  cost=$(jq -r '.total_cost_usd // empty' "factory/runs/$id.claude.json" 2>/dev/null || true)
  npm run -s factory -- commit-ledger "factory: $id finished as $status" >/dev/null

  local summary="The factory finished \`$id\` with status **$status**."
  case "$status" in
    merged) summary+=" The change is merged into the default branch locally." ;;
    needs-human) summary+=" It needs a person: run \`/factory board\` to see why, then \`/factory approve $id\` or \`/factory reject $id <reason>\`." ;;
  esac
  [[ -n "$cost" ]] && summary+=" Estimated cost of the run: \$$cost."
  gh issue comment "$number" --body "$summary" >/dev/null
  echo "listen-issues: $id -> $status"
}

while true; do
  issues=$(gh issue list --label "$LABEL" --state open --json number,title,body,url,labels --limit 20 |
    jq -c --arg picked "$PICKED" '[.[] | select(all(.labels[]; .name != $picked))]')

  count=$(jq 'length' <<<"$issues")
  for ((i = 0; i < count; i++)); do
    process_issue \
      "$(jq -r ".[$i].number" <<<"$issues")" \
      "$(jq -r ".[$i].title" <<<"$issues")" \
      "$(jq -r ".[$i].body" <<<"$issues")" \
      "$(jq -r ".[$i].url" <<<"$issues")"
  done

  [[ "${1:-}" == "--once" ]] && break
  sleep "$POLL_SECONDS"
done
