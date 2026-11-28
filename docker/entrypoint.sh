#!/bin/sh
set -eu

escape_js() {
  printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'
}

SUPABASE_URL_VAL="$(escape_js "${VITE_SUPABASE_URL:-}")"
SUPABASE_ANON_VAL="$(escape_js "${VITE_SUPABASE_ANON_KEY:-}")"

cat <<EOF > /usr/share/nginx/html/env-config.js
window.__APP_CONFIG__ = {
  VITE_SUPABASE_URL: "${SUPABASE_URL_VAL}",
  VITE_SUPABASE_ANON_KEY: "${SUPABASE_ANON_VAL}"
};
EOF

exec nginx -g 'daemon off;'
