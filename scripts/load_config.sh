#!/usr/bin/env bash
# Reads the single DEPLOY_CONFIG secret (JSON) into masked environment variables for later steps.
set -euo pipefail
[ -n "${DEPLOY_CONFIG:-}" ] || { echo "::error::Add the DEPLOY_CONFIG repository secret (Settings > Secrets and variables > Actions)"; exit 1; }
for k in DB_PASSWORD PROJECT_REF DB_REGION GROQ_API_KEY GEMINI_API_KEY ADMIN_USERNAME ADMIN_FULL_NAME ADMIN_PASSWORD SUPABASE_ANON_KEY; do
  v=$(printf '%s' "$DEPLOY_CONFIG" | jq -r --arg k "$k" '.[$k] // empty')
  if [ -n "$v" ]; then
    case "$k" in PROJECT_REF|DB_REGION|ADMIN_USERNAME|ADMIN_FULL_NAME|SUPABASE_ANON_KEY) ;; *) echo "::add-mask::$v" ;; esac
    { echo "$k<<__EOV__"; printf '%s\n' "$v"; echo "__EOV__"; } >> "$GITHUB_ENV"
  fi
done
v=$(printf '%s' "$DEPLOY_CONFIG" | jq -r '.DB_PASSWORD // empty'); { echo "PGPASSWORD<<__EOV__"; printf '%s\n' "$v"; echo "__EOV__"; } >> "$GITHUB_ENV"
