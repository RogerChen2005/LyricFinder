#!/usr/bin/env bash
# Run from the systemd service directory. Only replace files owned by this release.
set -euo pipefail
release=$(mktemp -d .incoming/release.XXXXXXXX)
previous=$(mktemp -d .incoming/previous.XXXXXXXX)
tar -xzf .incoming/web.tar.gz -C "$release"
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
