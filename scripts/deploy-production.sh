#!/usr/bin/env bash
# Runs on the production server, from the revision being deployed (CI job
# deploy-production in .github/workflows/check.yml). Builds an immutable
# release, runs the tests on the server's Node, smoke-tests an MCP canary,
# switches the webroot symlink atomically and rolls back on any later failure.
#
#   deploy-production.sh <40-character Git SHA> <release archive .tar.gz>
set -euo pipefail
# Caddy reads the release as another user.
umask 0022

revision="${1:-}"
archive="${2:-}"
site_root="${SITE_ROOT:-/var/www/strongpassword}"
releases_dir="${RELEASES_DIR:-/var/www/strongpassword-releases}"
service_name="${SERVICE_NAME:-strongpassword-mcp.service}"
node_bin="${NODE_BIN:-/usr/bin/node}"
mcp_url="${MCP_URL:-http://127.0.0.1:3003}"
public_url="${PUBLIC_URL:-https://strongpassword.site}"
keep_releases="${KEEP_RELEASES:-5}"

if [[ ! "${revision}" =~ ^[0-9a-f]{40}$ ]]; then
  echo "revision must be a 40-character lowercase Git SHA" >&2
  exit 2
fi
if [[ ! -f "${archive}" ]]; then
  echo "release archive not found: ${archive}" >&2
  exit 2
fi

if [[ ! -d "${releases_dir}" ]]; then
  sudo -n install -d -o "$(id -un)" -g "$(id -gn)" -m 0755 -- "${releases_dir}"
fi
exec 9>"${releases_dir}/.deploy.lock"
flock -n 9 || { echo "another deployment is running" >&2; exit 1; }

release_dir="${releases_dir}/${revision}"
staging_dir="${releases_dir}/.${revision}.staging"
timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
previous_target=""
switched=0
canary_pid=""

# The parent of the webroot belongs to root, so the swap needs sudo. rename(2)
# over the old symlink is atomic: the site is never without a webroot.
switch_to() {
  sudo -n ln -sfn -- "$1" "${site_root}.next"
  sudo -n mv -Tf -- "${site_root}.next" "${site_root}"
}

wait_for_health() {
  local attempt body
  for attempt in $(seq 1 30); do
    body="$(curl --fail --silent --show-error --max-time 3 "$1/mcp/health" 2>/dev/null || true)"
    if [[ "${body}" == *'"ok":true'* ]]; then
      return 0
    fi
    sleep 1
  done
  echo "no healthy MCP answer at $1/mcp/health" >&2
  return 1
}

stop_canary() {
  if [[ -n "${canary_pid}" ]] && kill -0 "${canary_pid}" 2>/dev/null; then
    kill "${canary_pid}" 2>/dev/null || true
    wait "${canary_pid}" 2>/dev/null || true
  fi
  canary_pid=""
}

on_exit() {
  local status=$?
  stop_canary
  rm -rf -- "${staging_dir}"
  if (( status != 0 && switched == 1 )); then
    echo "deployment failed; rolling back to ${previous_target}" >&2
    switch_to "${previous_target}"
    sudo -n systemctl restart "${service_name}" || true
    wait_for_health "${mcp_url}" || true
    echo "rollback completed" >&2
  fi
  exit "${status}"
}
trap on_exit EXIT

# Append the Node directory rather than prepend: on servers whose Node lives in
# /usr/bin this would otherwise shadow PATH stubs (curl) in deploy self-tests.
PATH="${PATH}:$(dirname -- "${node_bin}")"
echo "node $("${node_bin}" --version)"

if [[ -e "${release_dir}" ]]; then
  if [[ "$(cat -- "${release_dir}/.release-revision" 2>/dev/null || true)" != "${revision}" ]]; then
    echo "existing release ${release_dir} has an invalid revision marker" >&2
    exit 1
  fi
else
  rm -rf -- "${staging_dir}"
  mkdir -p -- "${staging_dir}"
  tar -xzf "${archive}" -C "${staging_dir}"
  cd -- "${staging_dir}"
  "${node_bin}" --test
  # The syntax check is the package's own "check" script, not a copy of it.
  sh -c "$("${node_bin}" -p 'JSON.parse(require("fs").readFileSync("package.json", "utf8")).scripts.check')"

  canary_port="$("${node_bin}" -e 'const s = require("net").createServer().listen(0, "127.0.0.1", () => { console.log(s.address().port); s.close(); });')"
  PORT="${canary_port}" HOST=127.0.0.1 "${node_bin}" mcp-server.js 2>/dev/null &
  canary_pid=$!
  wait_for_health "http://127.0.0.1:${canary_port}"
  stop_canary

  # Publish only the site: drop the development files listed in scripts/dev-only.txt.
  mapfile -t dev_only < <(grep -v -e '^#' -e '^$' scripts/dev-only.txt)
  for entry in "${dev_only[@]}"; do
    if [[ "${entry}" == */* || "${entry}" == . || "${entry}" == .. ]]; then
      echo "scripts/dev-only.txt: not a top-level name: ${entry}" >&2
      exit 1
    fi
    rm -rf -- "${staging_dir:?}/${entry}"
  done

  # Caddy sends this as x-markdown-tokens through {file.*} (deploy/caddy.example):
  # the word count of index.md, the measure the header has always used.
  LC_ALL=C wc -w < index.md | tr -d ' ' > .markdown-tokens

  printf '%s\n' "${revision}" > .release-revision
  cd /
  mv -- "${staging_dir}" "${release_dir}"
fi

if [[ -L "${site_root}" ]]; then
  previous_target="$(readlink -f -- "${site_root}")"
elif [[ -d "${site_root}" ]]; then
  # First deploy: the webroot is still the hand-copied directory. It is kept
  # as pre-cicd-* and never pruned: it may hold files that are not in Git.
  previous_target="${releases_dir}/pre-cicd-${timestamp}"
  sudo -n ln -sfn -- "${previous_target}" "${site_root}.next"
  sudo -n mv -T -- "${site_root}" "${previous_target}"
  sudo -n mv -Tf -- "${site_root}.next" "${site_root}"
else
  echo "webroot ${site_root} is missing" >&2
  exit 1
fi

switch_to "${release_dir}"
switched=1
sudo -n systemctl restart "${service_name}"

wait_for_health "${mcp_url}"
wait_for_health "${public_url}"
curl --fail --silent --show-error --max-time 10 "${public_url}/" | cmp -s - "${release_dir}/index.html" \
  || { echo "${public_url}/ does not serve the new release" >&2; exit 1; }
markdown_tokens="$(curl --fail --silent --show-error --max-time 10 --output /dev/null --dump-header - \
  --header 'Accept: text/markdown' "${public_url}/" | tr -d '\r' | sed -n 's/^x-markdown-tokens: *//Ip')"
expected_tokens="$(LC_ALL=C wc -w < "${release_dir}/index.md" | tr -d ' ')"
[[ "${markdown_tokens}" == "${expected_tokens}" ]] \
  || { echo "x-markdown-tokens is '${markdown_tokens}', index.md has ${expected_tokens} words (docs/OPERATIONS.md)" >&2; exit 1; }
[[ "$(readlink -f -- "${site_root}")" == "${release_dir}" ]]
[[ "$(systemctl show "${service_name}" -p ActiveState --value)" == active ]]
switched=0

# Keep the newest releases plus the previous one, for a manual rollback.
find "${releases_dir}" -mindepth 1 -maxdepth 1 -type d -regextype posix-extended \
    -regex '.*/[0-9a-f]{40}' -printf '%T@ %p\n' \
  | sort -rn | tail -n "+$((keep_releases + 1))" | cut -d' ' -f2- \
  | while read -r old; do
      if [[ "${old}" != "${release_dir}" && "${old}" != "${previous_target}" ]]; then
        rm -rf -- "${old}"
      fi
    done

echo "deployed ${revision}"
echo "release=${release_dir}"
echo "previous=${previous_target}"
