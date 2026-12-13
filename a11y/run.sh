#!/usr/bin/env bash
# Accessibility scan of the status page: axe-core, WCAG 2.0 to 2.2 level A and AA, light and dark
# colour scheme, desktop and phone width, plus a sideways-scroll check at phone width.
# Everything runs in Docker; nothing installs on the host. Results land in a11y/out/ (not committed).
#
#   a11y/run.sh        scan index.html from this checkout (the CI gate)
#   a11y/run.sh live   scan the published page
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p a11y/out
if [ "${1:-}" = live ]; then
  printf '%s\n' '[{"name":"status","url":"https://chattanooga-digital.github.io/cd-status/","schemes":["light","dark"]}]' > a11y/out/pages.json
else
  printf '%s\n' '[{"name":"status","file":"/w/index.html","schemes":["light","dark"]}]' > a11y/out/pages.json
fi
timeout 600 docker run --rm --cpus 2 --memory 2g --ipc=host -v "$PWD:/w" -w /w mcr.microsoft.com/playwright:v1.55.0-noble bash -c '
  set -e
  mkdir -p /tmp/s && cp a11y/package.json a11y/scan.mjs /tmp/s/
  (cd /tmp/s && npm install --silent --no-audit --no-fund)
  cd /tmp/s && node scan.mjs /w/a11y/out/pages.json /w/a11y/out/results.json
'
