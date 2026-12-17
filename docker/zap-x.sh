#!/bin/sh
# OpenScan container wrapper: start the locally installed ZAP (no Docker daemon, no X display).
# A data directory per ZAP process: two plugins in one run must not share (and lock) one H2 database.
# The directory is left behind on purpose (a trap cannot clean it safely while ZAP is exec'd);
# it lives under $HOME and is discarded with the container.
set -eu
exec /zap/zap.sh -dir "${ZAP_DATA_DIR:-${HOME}/.ZAP-$$}" "$@"
