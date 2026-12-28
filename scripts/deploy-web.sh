#!/usr/bin/env bash
# Sent directly by the SSH action. Only replace files owned by this release.
set -euo pipefail

# Keep the upload target and the service in sync, including for manual runs.
deploy_path=${DEPLOY_PATH:-/opt/lyricfinder}
workdir=$(systemctl show --property=WorkingDirectory --value lyricfinder.service)
if [[ "$workdir" != /* || "$workdir" == / || "$workdir" != "$deploy_path" ]] || ! cd -- "$workdir"; then
  echo "DEPLOY_PATH must match an accessible WorkingDirectory for lyricfinder.service" >&2
  exit 1
fi

archive=.incoming/web.tar.gz
if [[ ! -f "$archive" || ! ${WEB_SHA256:-} =~ ^[0-9a-f]{64}$ ]] ||
   ! printf '%s  %s\n' "$WEB_SHA256" "$archive" | sha256sum --check --status; then
  echo "Missing or mismatched release archive. Check DEPLOY_PATH against the service WorkingDirectory." >&2
  exit 1
fi

release=$(mktemp -d .incoming/release.XXXXXXXX)
previous=$(mktemp -d .incoming/previous.XXXXXXXX)
umask 0027
tar -xzf "$archive" -C "$release"
files=(src static node_modules package.json License.txt)
for file in "${files[@]}"; do
  test -e "$release/$file"
done

rollback() {
  trap - ERR
  echo "Activation failed, restoring the previous release" >&2
  for file in "${files[@]}"; do
    if [[ ! -e "$release/$file" ]]; then mv -- "$file" "$release/"; fi
    if [[ -e "$previous/$file" ]]; then mv -- "$previous/$file" .; fi
  done
  sudo systemctl restart lyricfinder
  exit 1
}

healthy() {
  for attempt in {1..10}; do
    if curl --max-time 2 -fsS "http://127.0.0.1:${HEALTH_PORT:-3030}/api/health" | grep -q '"ok":true'; then
      return 0
    fi
    sleep 1
  done
  return 1
}

trap rollback ERR
for file in "${files[@]}"; do
  if [[ -e "$file" ]]; then mv -- "$file" "$previous/"; fi
  mv -- "$release/$file" .
done
sudo systemctl restart lyricfinder
healthy
trap - ERR
rm -rf -- "$previous" "$release"
