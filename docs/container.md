---
layout: default
title: OpenScan container
description: Container build, run contract and pinned dependency versions
---
# OpenScan container

A self-contained image that bundles OpenScan 1.2.0 with the pinned container set (25 of the 63
plugins, including the demo `lab` plugin; KICS, Kubescape and adapters added later are not
bundled) and the tools' versions pinned in `container/versions.json` and enforced
at build time by `scripts/check-versions.mjs`. The npm package still bundles no tools; the image
does, under their own licences (`THIRD-PARTY-NOTICES.md`).

## Build and run

```bash
docker build -t openscan:test .
docker run --rm openscan:test doctor --json
docker run --rm openscan:test scan --target /work/target --plugin gitleaks
```

Use the published image by tag:

```bash
docker pull ghcr.io/simonmak-ascent/openscan:1.2.0
docker run --rm ghcr.io/simonmak-ascent/openscan:1.2.0 doctor --json
```

The image entrypoint is `openscan` (`CMD ["--help"]`), runs as uid/gid `10001:10001`
(`openscan`), with `/work` as the working directory and `HOME=/home/openscan`.

## Scanning a target

Bind-mount the target under `/work` and pass its container path:

```bash
# path target: the directory must contain a target.json (see targets/owasp-lab/target.json)
docker run --rm -v "$PWD/my-project:/work/my-project" openscan:test \
  scan --target /work/my-project --plugin gitleaks --format json

# URL target (passive DAST requires --allow-active; loopback needs no --allow-remote)
docker run --rm openscan:test \
  scan --target https://example.com --plugin zap-baseline --allow-active --format json
```

`.openscan/runs/` is written under the container's `/work`; mount `/work` if you want the run
artefacts back on the host.

### Run contract and file ownership

- Prefer `--cap-drop=ALL --security-opt=no-new-privileges` on `docker run`.
- The container runs as uid 10001 and `/work` and `HOME` are owned by it. Running as your own uid
  (`docker run --user "$(id -u):$(id -g)" ...`) makes the image's `/work` and `/home/openscan`
  unwritable: pair it with a writable work root and home, for example
  `docker run --user "$(id -u):$(id -g)" -w /work -v "$PWD:/work" -e HOME=/tmp openscan:test scan ...`.
  Without that flag, files written into a bind mount are owned by uid 10001.
- Writable paths used by tools: `/work`, `/home/openscan` (`HOME`, `.cache`), `/tmp`, and
  `/zap/wrk` (owned by 10001; ZAP baseline requires it when started in its Docker branch).
  OpenScan's ZAP plugins point `ZAP_DATA_DIR` at the plugin work directory and remove it after the
  run, so `$HOME/.ZAP-*` is only created by a standalone `zap-x.sh` invocation.
- Cache environment variables set in the image:
  `TRIVY_CACHE_DIR=/home/openscan/.cache/trivy`,
  `GRYPE_DB_CACHE_DIR=/home/openscan/.cache/grype`,
  `XDG_CACHE_HOME=/home/openscan/.cache`,
  `NUCLEI_TEMPLATES_DIR=/home/openscan/nuclei-templates`.

## What is inside

The Dockerfile has seven stages: `versions-check`, `base` (node:24-bookworm-slim pinned by digest,
apt packages, user 10001, pinned pnpm), `binaries` (gitleaks, trivy, osv-scanner, hadolint, nuclei,
trufflehog, grype, gosec, httpx, dalfox, tlsx, dockle with SHA-256 checks), `python-tools` (venv with
semgrep, bandit, checkov, zaproxy, pyyaml, wafw00f, ssh-audit; separate venvs for njsscan and
wapiti because they pin conflicting dependencies; Nikto with its Perl modules), `tools`
(ZAP 2.17.1, `/zap/wrk`, vendored baseline and full-scan scripts, pinned nuclei-templates v10.5.4, and
`check-versions --installed`), `builder` (pnpm install/build, dist + production node_modules) and
`runtime` (`/app` with dist/node_modules/package.json/docs, `/work/openscan.config.json`, smoke
fixture at `/opt/openscan-smoke`, `USER 10001:10001`). `targets/` (the OWASP lab) is never copied
into the runtime image.

The smoke enforces a 4096 MB size budget.

KICS and Kubescape are not bundled because upstream ships no single installable binary for them (KICS releases carry no assets; Kubescape v4 is split into downloader/server components); adapters added after the container work are not in the pinned set yet. Install any of them yourself from source or their container if you need them.

The image is **version and checksum pinned, not bit-for-bit reproducible**: apt, PyPI, npm and
release downloads are version-pinned with release checksums where available, but image rebuilds are
not byte-identical. trivy, osv-scanner and grype databases and `pnpm audit` still download on first
use; nuclei templates and ZAP are bundled. SBOM, build provenance and cosign signing are optional
operator steps and are not claimed here (no SLSA level is claimed).

## Authenticated DAST and extra arguments

`plugins.args` passes extra flags to a plugin (see `docs/plugins.md`). For ZAP authentication the
context and rule files must be visible to ZAP inside the container: it resolves `-n` and `-c`
under `/zap/wrk`, so mount them there (or use an absolute path inside a bind mount):

```json
{ "plugins": { "args": { "zap-baseline": ["-n", "/zap/wrk/zap-context.xml", "-U", "scan-user", "-z", "-config api.disablekey=true"] } } }
```

The session cookie can stay **inside the operator-owned context file** (`<authentication>
<session_management>`), or travel as a secret reference: `plugins.args` resolves `{env:NAME}` and
`{file:path}` at exec time and records only the reference in the run metadata and the trace (see
`docs/plugins.md`). For a header-taking adapter, e.g. nuclei with `OPENSCAN_TOKEN` exported:

```json
{ "plugins": { "args": { "nuclei": ["-H", "Authorization: Bearer {env:OPENSCAN_TOKEN}"] } } }
```

Resolving the reference needs `--allow-credentialed` (or `"safety": { "allowCredentialed": true }`),
a consent separate from `--allow-active`. A ZAP context can also be wired once for both ZAP
plugins instead of inside `plugins.args`:

```json
{ "dast": { "zap": { "contextFile": "zap-context.xml", "user": "scan-user" } } }
```

The file is resolved against the config root and must exist (scan refuses otherwise); only its
path is recorded, and an explicit `-n` in `plugins.args` still wins.

A minimal context snippet:

```xml
<context>
  <name>scan</name>
  <authentication>
    <type>manual</type>
  </authentication>
  <sessionManagement>
    <type>cookieBasedSessionManagement</type>
    <sessionTokens>
      <sessionToken>
        <type>cookieBasedSessionToken</type>
        <name>sessionid</name>
        <value>REPLACE_WITH_SESSION_COOKIE</value>
      </sessionToken>
    </sessionTokens>
  </sessionManagement>
</context>
```

`zap-full` is the active scan. `scan.codeTimeoutMs` is the only wall-clock bound for it (its exec
is uncapped), so a full scan needs a code budget large enough, e.g.
`{ "scan": { "codeTimeoutMs": 3600000 } }` (default 300000, range 1000-3600000).

## Scope record

`scan --scope-note "<target/owner>" --scope-owner "<who>"` records the authorisation scope in
`run.json` (`scope: { note, owner?, recordedAt }`). When active DAST runs without a note, the trace
records a `scope-unconfirmed` checkpoint; it is never blocked.

`scan --authorization <file>` adds a strict authorization record. It is a bound, never a bypass:
`--allow-active` / `--allow-remote` stay required, and an out-of-scope or expired record refuses the
run. run.json records `scope.authorization` (outcome, hosts, record SHA-256, `evaluatedAt`) beside
the note. Host, port, initial path and the validity window are enforced when a plugin starts (not
mid-run); methods and rate are recorded only.

## ZAP in the container

ZAP 2.17.1 is installed under `/zap` and started locally by the vendored `zap-baseline.py` (and
`zap-full-scan.py` for the active `zap-full` plugin); no Docker daemon or Docker socket is needed.
Two documented local deviations from zaproxy tag v2.17.1 (the full-scan script needs none: it has
no Automation Framework branch and writes the absolute report path directly):

- `docker/zap_common.py` launches ZAP on `127.0.0.1` instead of `0.0.0.0`.
- `docker/zap-baseline.py` sets `use_af = False`, so the baseline scan uses the non-Automation-
  Framework path, which honours the plugin's absolute `-J <evidence path>` report target (the AF
  report job rewrites the report name under `/zap/wrk/`). The `zap-baseline` plugin is a code
  plugin that reads the written report; `/dev/stdout` is not used because it fails when stdout is
  a pipe.

`zap-baseline.py` in-container appends `-addonupdate -addoninstall pscanrulesBeta` on each run unless
silent mode is requested, so every ZAP run attempts add-on network updates; `/zap/wrk` must exist and
be writable (created by the image). For an offline environment, expect those add-on fetches to fail
harmlessly or pre-seed the ZAP add-ons.

## Network contacts and privacy

The image does not phone home. Its children get `DO_NOT_TRACK=1` and `SEMGREP_SEND_METRICS=off`; an
operator's own values of those variables are not forwarded (the child environment is allowlisted),
so a plugin that needs a different value must declare it in its manifest `env`. Proxy variables
(`HTTP_PROXY`, `HTTPS_PROXY`, `NO_PROXY` and lowercase variants) pass through only when you export
them. What still contacts the network:

| tool | when | what |
|---|---|---|
| trivy, grype, osv-scanner | first use (or when the DB is stale) | vulnerability database download |
| pnpm audit | every run | npm registry advisory query |
| semgrep | when rules are fetched (`--config auto`) | semgrep registry |
| nuclei | target scan | target URL; templates are bundled; the adapter passes -duc (no update check) |
| zap-baseline, zap-full | target scan | target URL; ZAP add-on updates may be attempted on each run unless ZAP is started with silent options |
| the tools themselves | target scan | only the target you named |

Pass proxy env variables when the operator's egress needs them; the child environment allowlist
forwards them. The image is version-pinned but not bit-for-bit reproducible.

## Publishing (operator-owned)

Credentials are operator-owned; no token is stored in the repository or image. The release checklist
in `docs/release.md` covers `pnpm run check:versions`, `pnpm run test:container`, building
`ghcr.io/simonmak-ascent/openscan:1.2.0` and `:latest`, `docker login ghcr.io` and `docker push`.

## Pinned dependency versions

The table below is verified against `container/versions.json` by `node scripts/check-versions.mjs`
(also `pnpm run check:versions`). The Dockerfile ARGs and installed versions must match it.

<!-- versions-table:start -->
| id | version | source | asset / sha256 |
|---|---|---|---|
| openscan | 1.2.0 | package.json | package.json |
| node | 24.24.0 | node:24-bookworm-slim base image | node:24-bookworm-slim base image |
| pnpm | 10.30.3 | npm | npm |
| python3 | 3.11.2 | debian bookworm apt | debian bookworm apt |
| java | 17.0.21.1 | debian bookworm default-jre-headless | debian bookworm default-jre-headless |
| semgrep | 1.185.0 | pypi | pypi |
| bandit | 1.9.4 | pypi | pypi |
| njsscan | 1.0.2 | pypi | pypi |
| checkov | 3.4.15 | pypi | pypi |
| zaproxy | 0.6.0 | pypi | pypi |
| pyyaml | 6.0.5 | pypi | pypi |
| gitleaks | 8.30.1 | github-release | https://github.com/gitleaks/gitleaks/releases/download/v8.30.1/gitleaks_8.30.1_linux_x64.tar.gz sha256:551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb |
| trivy | 0.77.0 | github-release | https://github.com/aquasecurity/trivy/releases/download/v0.77.0/trivy_0.77.0_Linux-64bit.tar.gz sha256:c9504e6ff8184b91e8e7266c84ad8538f76347f1e5488e07cb083855883cd9a6 |
| osv-scanner | 2.7.1 | github-release | https://github.com/google/osv-scanner/releases/download/v2.7.1/osv-scanner_linux_amd64 sha256:fb7dab19a8bd9bbe5c3189f09d4b7ee1820c9553a23bac202648a56efd2f6ee8 |
| hadolint | 2.16.1 | github-release | https://github.com/hadolint/hadolint/releases/download/v2.16.1/hadolint-linux-x86_64 sha256:a61d39d96e6567f80066a978f37374116392ebae7024f1e09130eb1c96402244 |
| nuclei | 3.11.1 | github-release | https://github.com/projectdiscovery/nuclei/releases/download/v3.11.1/nuclei_3.11.1_linux_amd64.zip sha256:ea63d4ae232808cd7c6bc00d0142428e231fab59dae01042246097d195835ab6 |
| nuclei-templates | v10.5.4 | github-tag | https://github.com/projectdiscovery/nuclei-templates/archive/refs/tags/v10.5.4.tar.gz |
| trufflehog | 3.100.1 | github-release | https://github.com/trufflesecurity/trufflehog/releases/download/v3.100.1/trufflehog_3.100.1_linux_amd64.tar.gz sha256:b2460688116f29ce33f1afe16d14fef3fa3db928e74ba55a6c9fed392c60ad69 |
| grype | 0.122.1 | github-release | https://github.com/anchore/grype/releases/download/v0.122.1/grype_0.122.1_linux_amd64.tar.gz sha256:f1ba7e2917ee1395618de20a98da0aa7c0fb1788927797651047c50502a37538 |
| gosec | 2.30.0 | github-release | https://github.com/securego/gosec/releases/download/v2.30.0/gosec_2.30.0_linux_amd64.tar.gz sha256:3fcce2c4e802ff4169217874602a7df355e9a37bcb6ffaa34b08f3d5f336cdfb |
| zap | 2.17.1 | github-release | https://github.com/zaproxy/zaproxy/releases/download/v2.17.1/ZAP_2.17.1_Linux.tar.gz sha256:422ef5424c291a6ed7154894e83df3f4e6fbad511465c0ceaf0fc47b0eb24a58 |
| httpx | 1.13.1 | github-release | https://github.com/projectdiscovery/httpx/releases/download/v1.13.1/httpx_1.13.1_linux_amd64.zip sha256:04c90929d8b20afec1ba859036beb86277cefa91e48adeff770137c9b37a9866 |
| dalfox | 3.3.0 | github-release | https://github.com/hahwul/dalfox/releases/download/v3.3.0/dalfox-v3.3.0-linux-x86_64.tar.gz sha256:7b6deb400cda5a100b7a8978e46ef974133df61e9ad1df5ed014c37093037a1c |
| tlsx | 1.5.0 | github-release | https://github.com/projectdiscovery/tlsx/releases/download/v1.5.0/tlsx_1.5.0_linux_amd64.zip sha256:9458e2066d311f9d96973a6a103922fe2529ee98f1061eff464917f6f22809d4 |
| wafw00f | 2.4.2 | pypi | pypi |
| wapiti | 3.2.3 | pypi | pypi |
| ssh-audit | 3.9.0 | pypi | pypi |
| nikto | 2.6.1 | github | https://github.com/sullo/nikto/archive/refs/tags/2.6.1.tar.gz sha256:d1ca1acb05d81a5a6f374c0afdd76b33afa0089278631a20673c0210a71d992f |
| dockle | 0.4.15 | github-release | https://github.com/goodwithtech/dockle/releases/download/v0.4.15/dockle_0.4.15_Linux-64bit.tar.gz sha256:8bfc9183d1d3d67800edb45bea4bb63ddf1d28bec5f89944075a07007d79caad |
<!-- versions-table:end -->
