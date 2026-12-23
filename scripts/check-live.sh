#!/usr/bin/env bash
# Checks from outside that the public site and the MCP server answer. Prints one line per
# problem and exits 1 if there is any. Run on a schedule by .github/workflows/uptime.yml.
#
#   check-live.sh [base URL]
set -uo pipefail

base_url="${1:-https://strongpassword.site}"
retry_delay="${RETRY_DELAY:-20}"

# path, then text the answer must contain
checks=(
  '/' 'data-generate'
  '/en/' 'data-generate'
  '/security/' '<h1>'
  '/privacy.html' '<h1>'
  '/app.js' 'password-core.js'
  '/src/password-core.js' 'export function generatePassword'
  '/styles.css' '.generator'
  '/.well-known/mcp.json' 'strongpassword'
  '/mcp/health' '"ok":true'
)

problems() {
  local index path expected body
  for (( index = 0; index < ${#checks[@]}; index += 2 )); do
    path="${checks[index]}"
    expected="${checks[index + 1]}"
    if ! body="$(curl --fail --silent --show-error --max-time 15 "${base_url}${path}" 2>&1)"; then
      echo "${path}: ${body}"
    elif [[ "${body}" != *"${expected}"* ]]; then
      echo "${path}: the answer does not contain ${expected}"
    fi
  done
}

# A deploy restarts the MCP server, and networks blink: report only what persists.
for attempt in 1 2 3; do
  found="$(problems)"
  if [[ -z "${found}" ]]; then
    echo "${base_url} is up"
    exit 0
  fi
  if (( attempt < 3 )); then sleep "${retry_delay}"; fi
done

echo "${found}"
exit 1
