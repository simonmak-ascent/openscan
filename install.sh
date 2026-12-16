#!/bin/sh
# One-command install for OpenScan.
#
#   curl -fsSL https://raw.githubusercontent.com/simonmak-ascent/openscan/main/install.sh | sh
#   ./install.sh
#
# Requires Node.js >= 24 (it points at nodejs.org rather than installing system packages).
# Installs the CLI globally and runs a post-install check. No secrets are read or written.
set -eu

PACKAGE="@simonmak-ascent/openscan"

if ! command -v node >/dev/null 2>&1; then
  echo "install: Node.js >= 24 is required. Install it from https://nodejs.org/en/download and re-run." >&2
  exit 1
fi
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$NODE_MAJOR" -lt 24 ]; then
  echo "install: Node.js >= 24 is required (found $(node --version))." >&2
  exit 1
fi

if command -v pnpm >/dev/null 2>&1; then
  pnpm add -g "$PACKAGE"
elif command -v npm >/dev/null 2>&1; then
  npm install -g "$PACKAGE"
else
  echo "install: neither pnpm nor npm is on PATH (they ship with Node.js)." >&2
  exit 1
fi

if command -v openscan >/dev/null 2>&1; then
  echo "install: openscan $(openscan --version 2>/dev/null || true) is on PATH; running the doctor check:"
  openscan doctor || true
else
  echo "install: $PACKAGE was installed, but openscan is not on PATH; check your global bin directory." >&2
  exit 1
fi
