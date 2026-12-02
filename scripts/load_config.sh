#!/usr/bin/env bash
# Reads the single DEPLOY_CONFIG secret (JSON) into masked environment variables for later steps.
set -euo pipefail
[ -n "${DEPLOY_CONFIG:-}" ] || { echo "::error::Add the DEPLOY_CONFIG repository secret (Settings > Secrets and variables > Actions)"; exit 1; }
EOV="EOV_$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')"  # unguessable heredoc delimiter
for k in DB_PASSWORD PROJECT_REF DB_REGION GROQ_API_KEY GEMINI_API_KEY ADMIN_USERNAME ADMIN_FULL_NAME ADMIN_PASSWORD SUPABASE_ANON_KEY; do
  v=$(printf '%s' "$DEPLOY_CONFIG" | jq -r --arg k "$k" '.[$k] // empty')
  if [ -n "$v" ]; then
    # one line only: a newline could smuggle extra variables (BASH_ENV, NODE_OPTIONS...) into later steps
    case "$v" in *$'\n'*|*$'\r'*) echo "::error::$k in DEPLOY_CONFIG must be a single line"; exit 1 ;; esac
    case "$k" in
      PROJECT_REF) [[ "$v" =~ ^[a-z0-9]{10,40}$ ]] || { echo "::error::PROJECT_REF looks wrong"; exit 1; } ;;
      DB_REGION) [[ "$v" =~ ^[a-z0-9-]{3,30}$ ]] || { echo "::error::DB_REGION looks wrong"; exit 1; } ;;
      ADMIN_USERNAME) [[ "$v" =~ ^[a-zA-Z0-9][a-zA-Z0-9._-]{2,31}$ ]] || { echo "::error::ADMIN_USERNAME looks wrong"; exit 1; } ;;
      SUPABASE_ANON_KEY) [[ "$v" =~ ^(sb_publishable_[A-Za-z0-9_-]+|[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$ ]] || { echo "::error::SUPABASE_ANON_KEY looks wrong"; exit 1; } ;;
    esac
    case "$k" in PROJECT_REF|DB_REGION|ADMIN_USERNAME|ADMIN_FULL_NAME|SUPABASE_ANON_KEY) ;; *) echo "::add-mask::$v" ;; esac
    { echo "$k<<$EOV"; printf '%s\n' "$v"; echo "$EOV"; } >> "$GITHUB_ENV"
  fi
done
v=$(printf '%s' "$DEPLOY_CONFIG" | jq -r '.DB_PASSWORD // empty'); { echo "PGPASSWORD<<$EOV"; printf '%s\n' "$v"; echo "$EOV"; } >> "$GITHUB_ENV"
