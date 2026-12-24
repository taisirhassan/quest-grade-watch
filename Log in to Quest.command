#!/bin/zsh
cd "${0:A:h}" || exit 1
if ! node -e 'process.exit(parseInt(process.versions.node) >= 24 ? 0 : 1)' 2>/dev/null; then
  echo "This needs Node 24 or newer. Install it from https://nodejs.org, then try again."
  exit 1
fi
node src/cli.ts start
