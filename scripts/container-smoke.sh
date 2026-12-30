#!/usr/bin/env bash
# Container smoke suite: builds openscan:test (or uses OPENSCAN_IMAGE) and verifies the image.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
IMAGE="${OPENSCAN_IMAGE:-openscan:test}"
TMP="$(mktemp -d)"
cleanup() { rm -rf "$TMP"; }
trap cleanup EXIT

fail() { echo "container-smoke FAIL: $*" >&2; exit 1; }

if [ -z "${OPENSCAN_IMAGE:-}" ]; then
  docker build -t "$IMAGE" "$ROOT" || fail "docker build failed"
fi

# CLI help and runtime user.
docker run --rm "$IMAGE" --help | grep -q OpenScan || fail "help did not print OpenScan"
[ "$(docker run --rm --entrypoint id "$IMAGE" -u openscan)" = "10001" ] || fail "openscan uid is not 10001"
docker image inspect "$IMAGE" --format '{{.Config.User}}' | grep -q '^10001:10001$' || fail "image user is not numeric 10001:10001"

# OCI labels.
LABELS="$(docker image inspect "$IMAGE" --format '{{json .Config.Labels}}')"
for key in \
  org.opencontainers.image.title \
  org.opencontainers.image.description \
  org.opencontainers.image.source \
  org.opencontainers.image.version \
  org.opencontainers.image.revision \
  org.opencontainers.image.licenses \
  org.opencontainers.image.base.digest; do
  grep -q "\"$key\"" <<<"$LABELS" || fail "missing OCI label $key"
done

# Image contents, writable dirs, /zap/wrk.
docker run --rm --entrypoint sh "$IMAGE" -c '
  set -e
  test ! -e /app/targets
  test -w /home/openscan
  test "$(stat -c %u:%g /work)" = "10001:10001"
  test "$(stat -c %u:%g /home/openscan/.cache)" = "10001:10001"
  test -d /zap/wrk && test "$(stat -c %u /zap/wrk)" = "10001" && test -w /zap/wrk
  test -s /home/openscan/nuclei-templates/.openscan-template-version
' || fail "image content/permission assertions failed"

# Installed versions against container/versions.json (includes pnpm and /app/package.json).
docker run --rm --entrypoint node "$IMAGE" /opt/openscan/scripts/check-versions.mjs --installed --package /app/package.json \
  || fail "check-versions --installed failed"

# Doctor with the enabled plugins from the mounted smoke config; one row per built-in manifest is discovered (cwd must be /tmp/cfg).
docker run --rm -v "$ROOT/docker/smoke-config.json:/tmp/cfg/openscan.config.json:ro" -w /tmp/cfg "$IMAGE" doctor --json > "$TMP/doctor.json"
# The expected row count is derived from the repository's manifests, never hardcoded: every
# adapter added or removed changes it, and a stale literal would fail here for the wrong reason.
EXPECTED_ROWS=$(find "$ROOT/plugins" -mindepth 2 -maxdepth 2 -name plugin.json | wc -l)
node -e '
  const fs = require("node:fs");
  const rows = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  const expected = Number(process.argv[2]);
  if (!Array.isArray(rows) || rows.length !== expected) { console.error("doctor rows", rows.length, "expected", expected); process.exit(1); }
  for (const row of rows) {
    if (row.missingBinaries && row.missingBinaries.length > 0) { console.error("missing", row.id, row.missingBinaries); process.exit(1); }
    if (row.enabled === true && row.state !== "available") { console.error("unavailable", row.id, row.state); process.exit(1); }
  }
' "$TMP/doctor.json" "$EXPECTED_ROWS" || fail "doctor assertion failed"

# Fixture scan: one finding each from gitleaks, bandit and njsscan.
docker run --rm "$IMAGE" scan --target /opt/openscan-smoke --plugin gitleaks --plugin bandit --plugin njsscan --format json > "$TMP/smoke.json"
node -e '
  const fs = require("node:fs");
  const report = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  for (const plugin of ["gitleaks", "bandit", "njsscan"]) {
    if (!report.findings.some((f) => f.plugin === plugin)) { console.error("no finding from", plugin); process.exit(1); }
  }
  if (report.findings.some((f) => f.rule === "plugin-parse-error" || f.rule === "plugin-error")) process.exit(1);
' "$TMP/smoke.json" || fail "fixture scan assertion failed"

# Image size budget (measured, documented in docs/container.md).
SIZE_MB=$(docker image inspect "$IMAGE" --format '{{.Size}}' | awk '{printf "%d", $1/1000000}')
[ "$SIZE_MB" -le 4096 ] || fail "image is ${SIZE_MB} MB, over the 4096 MB budget"

# Telemetry opt-outs are present in the image environment.
docker run --rm --entrypoint sh "$IMAGE" -c 'test "$DO_NOT_TRACK" = "1" && test "$SEMGREP_SEND_METRICS" = "off"' || fail "telemetry opt-outs missing"

# Baseline and full-scan script help exit 0.
docker run --rm --entrypoint zap-baseline.py "$IMAGE" -h >/dev/null || fail "zap-baseline -h failed"
docker run --rm --entrypoint zap-full-scan.py "$IMAGE" -h >/dev/null || fail "zap-full-scan -h failed"

# The vendored launcher really pins loopback (the documented patch).
docker run --rm --entrypoint python3 "$IMAGE" -c '
import sys
sys.path.insert(0, "/usr/local/bin")
import zap_common
params = zap_common.create_start_options("-cmd", 8090, [])
argv = " ".join(params)
assert "-host 127.0.0.1" in argv, argv
assert "0.0.0.0" not in argv, argv
' || fail "zap_common does not launch ZAP on 127.0.0.1"

# ZAP daemon starts and listens on loopback. The first start downloads ZAP's
# add-ons before it listens (measured 91 s on a warm cache-less host), so the wait
# is bounded at 240 s rather than racing the download.
docker run --rm --entrypoint /bin/bash "$IMAGE" -c '
  set -e
  /zap/zap-x.sh -daemon -host 127.0.0.1 -port 8090 >/tmp/zap.out 2>&1 &
  pid=$!
  for _ in $(seq 1 240); do
    if (echo > /dev/tcp/127.0.0.1/8090) >/dev/null 2>&1; then
      kill "$pid" 2>/dev/null || true
      wait "$pid" 2>/dev/null || true
      exit 0
    fi
    sleep 1
  done
  cat /tmp/zap.out >&2 || true
  kill "$pid" 2>/dev/null || true
  exit 1
' || fail "ZAP daemon did not listen"

# Mandatory bounded real ZAP baseline scan against a loopback HTTP server.
docker run --rm --entrypoint /bin/bash "$IMAGE" -c '
  set -e
  python3 -m http.server 8099 --bind 127.0.0.1 >/tmp/http.log 2>&1 &
  http_pid=$!
  trap "kill $http_pid 2>/dev/null || true" EXIT
  sleep 1
  openscan scan --target http://127.0.0.1:8099/ --plugin zap-baseline --allow-active --format json >/tmp/zap.json 2>/tmp/zap.err || { cat /tmp/zap.err >&2; exit 1; }
  node -e "
    const fs = require(\"node:fs\");
    const report = JSON.parse(fs.readFileSync(\"/tmp/zap.json\", \"utf8\"));
    const zap = report.findings.filter((f) => f.plugin === \"zap-baseline\");
    if (zap.length < 1) { console.error(\"no zap-baseline findings\"); process.exit(1); }
    if (report.findings.some((f) => f.rule === \"plugin-parse-error\")) { console.error(\"plugin-parse-error present\"); process.exit(1); }
  " || exit 1
' || fail "ZAP baseline scan failed"

echo "container-smoke: ok (labels, uid, /zap/wrk, versions, ${SIZE_MB} MB, doctor ${EXPECTED_ROWS}/${EXPECTED_ROWS}, fixture scan, ZAP baseline)"
