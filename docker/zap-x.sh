#!/bin/sh
# OpenScan container wrapper: start the locally installed ZAP (no Docker daemon, no X display).
# A data directory per ZAP process: two plugins in one run must not share (and lock) one H2 database.
# OpenScan's ZAP plugins set ZAP_DATA_DIR to a per-run path under the plugin work directory and
# remove it after the run; the $HOME fallback below is for a standalone invocation.
set -eu
exec /zap/zap.sh -dir "${ZAP_DATA_DIR:-${HOME}/.ZAP-$$}" "$@"
