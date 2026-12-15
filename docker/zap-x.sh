#!/bin/sh
# OpenScan container wrapper: start the locally installed ZAP (no Docker daemon, no X display).
set -eu
exec /zap/zap.sh -dir "${ZAP_DATA_DIR:-${HOME}/.ZAP}" "$@"
