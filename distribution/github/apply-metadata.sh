#!/usr/bin/env bash
set -euo pipefail

# Applies verified GitHub repository description, homepage, and topics.
# Usage: ./distribution/github/apply-metadata.sh <owner/repo> [--dry-run]

REPO="${1:?Usage: $0 <owner/repo> [--dry-run]}"
DRY_RUN="${2:-}"
META="distribution/github/repository-metadata.json"

DESC="$(jq -r '.description' "$META")"
HOMEPAGE="https://github.com/${REPO}"
TOPICS_JSON="$(jq -c '.topics' "$META")"

if [ "$DRY_RUN" = "--dry-run" ]; then
  echo "DRY RUN: gh repo edit $REPO --description \"$DESC\" --homepage \"$HOMEPAGE\""
  echo "DRY RUN: gh api -X PUT repos/$REPO/topics -f names=$TOPICS_JSON"
  exit 0
fi

gh repo edit "$REPO" --description "$DESC" --homepage "$HOMEPAGE"
jq '{names: .topics}' "$META" | gh api -X PUT "repos/${REPO}/topics" --input -
echo "Applied metadata and topics to $REPO"
