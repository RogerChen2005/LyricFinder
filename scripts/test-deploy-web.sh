#!/usr/bin/env bash
set -euo pipefail

# Simulate the SSH action starting outside the service directory. No network,
# systemd service or privileges are needed.
script=$(cat "$(dirname "$0")/deploy-web.sh")
root=$(mktemp -d)
trap 'rm -rf -- "${root:?}"' EXIT
export service="$root/service"
mkdir -p "$service/.incoming" "$root/package"/{src,static,node_modules} "$root/login"
cd "$root/login"
printf 'old\n' > "$service/package.json"
printf 'new\n' > "$root/package/package.json"
touch "$root/package/License.txt"
archive="$service/.incoming/web.tar.gz"
tar -czf "$archive" -C "$root/package" src static node_modules package.json License.txt
export WEB_SHA256
WEB_SHA256=$(sha256sum "$archive" | cut -d' ' -f1)

systemctl() {
  [[ "$*" == "show --property=WorkingDirectory --value lyricfinder.service" ]] || return 1
  printf '%s\n' "${TEST_WORKDIR-$service}"
}
sudo() {
  [[ "$PWD" == "$service" && "$*" == "systemctl restart lyricfinder" ]] || return 1
  cat package.json >> "$service/restarts"
}
export TEST_RESPONSE='{"ok":true}'
curl() { printf '%s\n' "$TEST_RESPONSE"; }
sleep() { :; }
export -f systemctl sudo curl sleep

expect_rejected() {
  if bash -c "$script" 2>"$root/error"; then
    echo "Expected deployment to fail" >&2
    exit 1
  fi
  grep -q "$1" "$root/error"
  [[ $(cat "$service/package.json") == old && ! -e "$service/restarts" ]]
}

unset DEPLOY_PATH
expect_rejected 'WorkingDirectory'
export DEPLOY_PATH="$service"
TEST_WORKDIR='' expect_rejected 'WorkingDirectory'
TEST_WORKDIR="$root/login" expect_rejected 'WorkingDirectory'
DEPLOY_PATH="$root/login" TEST_WORKDIR="$root/login" expect_rejected 'Missing or mismatched'
WEB_SHA256=$(printf '%064d' 0) expect_rejected 'Missing or mismatched'

# An HTTP 200 HTML page from the old site must not pass the JSON health check.
if TEST_RESPONSE='<html></html>' bash -c "$script"; then exit 1; fi
[[ $(cat "$service/package.json") == old && ! -e "$service/License.txt" ]]
[[ $(cat "$service/restarts") == $'new\nold' ]]

bash -c "$script"
[[ $(cat "$service/package.json") == new && -e "$service/License.txt" ]]
[[ $(cat "$service/restarts") == $'new\nold\nnew' ]]
