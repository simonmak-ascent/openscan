# OpenScan self-contained container: all 15 tool adapters (13 command adapters plus the zap-baseline and zap-full code plugins) + the lab plugin runtime.
# Dependency versions are pinned here and mirrored in container/versions.json; the
# versions-check stage fails if they drift. See docs/container.md.
ARG PNPM_VERSION=10.30.3
ARG SEMGREP_VERSION=1.185.0
ARG BANDIT_VERSION=1.9.4
ARG NJJSSCAN_VERSION=1.0.2
ARG CHECKOV_VERSION=3.4.15
ARG WAFW00F_VERSION=2.4.2
ARG SSH_AUDIT_VERSION=3.9.0
ARG WAPITI_VERSION=3.2.3
ARG ZAPROXY_VERSION=0.6.0
ARG PYYAML_VERSION=6.0.5
ARG GITLEAKS_VERSION=8.30.1
ARG TRIVY_VERSION=0.77.0
ARG OSV_SCANNER_VERSION=2.7.1
ARG HADOLINT_VERSION=2.16.1
ARG NUCLEI_VERSION=3.11.1
ARG NUCLEI_TEMPLATES_VERSION=v10.5.4
ARG TRUFFLEHOG_VERSION=3.100.1
ARG GRYPE_VERSION=0.122.1
ARG GOSEC_VERSION=2.30.0
ARG ZAP_VERSION=2.17.1
ARG HTTPX_VERSION=1.13.1
ARG DALFOX_VERSION=3.3.0
ARG TLSX_VERSION=1.5.0

FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS versions-check
WORKDIR /opt/openscan
COPY Dockerfile /opt/openscan/Dockerfile
COPY container/versions.json /opt/openscan/container/versions.json
COPY scripts/check-versions.mjs /opt/openscan/scripts/check-versions.mjs
RUN node scripts/check-versions.mjs --dockerfile Dockerfile

FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS base
ARG PNPM_VERSION=10.30.3
ENV DEBIAN_FRONTEND=noninteractive
ENV HOME=/home/openscan
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl unzip tar perl libwww-perl libnet-ssleay-perl libxml-writer-perl python3 python3-venv python3-pip default-jre-headless \
 && rm -rf /var/lib/apt/lists/*
RUN groupadd --gid 10001 openscan \
 && useradd --uid 10001 --gid 10001 --create-home --home-dir /home/openscan --shell /bin/bash openscan
RUN npm install -g "pnpm@${PNPM_VERSION}" && pnpm --version
COPY container/versions.json /opt/openscan/container/versions.json
COPY scripts/check-versions.mjs /opt/openscan/scripts/check-versions.mjs

FROM base AS binaries
ARG GITLEAKS_VERSION=8.30.1
ARG TRIVY_VERSION=0.77.0
ARG OSV_SCANNER_VERSION=2.7.1
ARG HADOLINT_VERSION=2.16.1
ARG NUCLEI_VERSION=3.11.1
ARG TRUFFLEHOG_VERSION=3.100.1
ARG GRYPE_VERSION=0.122.1
ARG GOSEC_VERSION=2.30.0
ARG HTTPX_VERSION=1.13.1
ARG DALFOX_VERSION=3.3.0
ARG TLSX_VERSION=1.5.0
ARG DOCKLE_VERSION=0.4.15
RUN set -eux; \
    curl -fsSL -o /tmp/gitleaks.tgz "https://github.com/gitleaks/gitleaks/releases/download/v${GITLEAKS_VERSION}/gitleaks_${GITLEAKS_VERSION}_linux_x64.tar.gz"; \
    echo "551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb  /tmp/gitleaks.tgz" | sha256sum -c -; \
    tar -xzf /tmp/gitleaks.tgz -C /usr/local/bin gitleaks; \
    curl -fsSL -o /tmp/trivy.tgz "https://github.com/aquasecurity/trivy/releases/download/v${TRIVY_VERSION}/trivy_${TRIVY_VERSION}_Linux-64bit.tar.gz"; \
    echo "c9504e6ff8184b91e8e7266c84ad8538f76347f1e5488e07cb083855883cd9a6  /tmp/trivy.tgz" | sha256sum -c -; \
    tar -xzf /tmp/trivy.tgz -C /usr/local/bin trivy; \
    curl -fsSL -o /usr/local/bin/osv-scanner "https://github.com/google/osv-scanner/releases/download/v${OSV_SCANNER_VERSION}/osv-scanner_linux_amd64"; \
    echo "fb7dab19a8bd9bbe5c3189f09d4b7ee1820c9553a23bac202648a56efd2f6ee8  /usr/local/bin/osv-scanner" | sha256sum -c -; \
    curl -fsSL -o /usr/local/bin/hadolint "https://github.com/hadolint/hadolint/releases/download/v${HADOLINT_VERSION}/hadolint-linux-x86_64"; \
    echo "a61d39d96e6567f80066a978f37374116392ebae7024f1e09130eb1c96402244  /usr/local/bin/hadolint" | sha256sum -c -; \
    curl -fsSL -o /tmp/nuclei.zip "https://github.com/projectdiscovery/nuclei/releases/download/v${NUCLEI_VERSION}/nuclei_${NUCLEI_VERSION}_linux_amd64.zip"; \
    echo "ea63d4ae232808cd7c6bc00d0142428e231fab59dae01042246097d195835ab6  /tmp/nuclei.zip" | sha256sum -c -; \
    unzip -o -q /tmp/nuclei.zip -d /tmp/nuclei && mv /tmp/nuclei/nuclei /usr/local/bin/nuclei; \
    curl -fsSL -o /tmp/trufflehog.tgz "https://github.com/trufflesecurity/trufflehog/releases/download/v${TRUFFLEHOG_VERSION}/trufflehog_${TRUFFLEHOG_VERSION}_linux_amd64.tar.gz"; \
    echo "b2460688116f29ce33f1afe16d14fef3fa3db928e74ba55a6c9fed392c60ad69  /tmp/trufflehog.tgz" | sha256sum -c -; \
    tar -xzf /tmp/trufflehog.tgz -C /usr/local/bin trufflehog; \
    curl -fsSL -o /tmp/grype.tgz "https://github.com/anchore/grype/releases/download/v${GRYPE_VERSION}/grype_${GRYPE_VERSION}_linux_amd64.tar.gz"; \
    echo "f1ba7e2917ee1395618de20a98da0aa7c0fb1788927797651047c50502a37538  /tmp/grype.tgz" | sha256sum -c -; \
    tar -xzf /tmp/grype.tgz -C /usr/local/bin grype; \
    curl -fsSL -o /tmp/gosec.tgz "https://github.com/securego/gosec/releases/download/v${GOSEC_VERSION}/gosec_${GOSEC_VERSION}_linux_amd64.tar.gz"; \
    echo "3fcce2c4e802ff4169217874602a7df355e9a37bcb6ffaa34b08f3d5f336cdfb  /tmp/gosec.tgz" | sha256sum -c -; \
    tar -xzf /tmp/gosec.tgz -C /usr/local/bin gosec; \
    curl -fsSL -o /tmp/httpx.zip "https://github.com/projectdiscovery/httpx/releases/download/v${HTTPX_VERSION}/httpx_${HTTPX_VERSION}_linux_amd64.zip"; \
    echo "04c90929d8b20afec1ba859036beb86277cefa91e48adeff770137c9b37a9866  /tmp/httpx.zip" | sha256sum -c -; \
    unzip -o -q /tmp/httpx.zip -d /tmp/httpx && mv /tmp/httpx/httpx /usr/local/bin/httpx; \
    curl -fsSL -o /tmp/dalfox.tgz "https://github.com/hahwul/dalfox/releases/download/v${DALFOX_VERSION}/dalfox-v${DALFOX_VERSION}-linux-x86_64.tar.gz"; \
    echo "7b6deb400cda5a100b7a8978e46ef974133df61e9ad1df5ed014c37093037a1c  /tmp/dalfox.tgz" | sha256sum -c -; \
    mkdir -p /tmp/dalfox && tar -xzf /tmp/dalfox.tgz -C /tmp/dalfox && find /tmp/dalfox -type f -name dalfox -exec mv {} /usr/local/bin/dalfox \; ; \
    curl -fsSL -o /tmp/tlsx.zip "https://github.com/projectdiscovery/tlsx/releases/download/v${TLSX_VERSION}/tlsx_${TLSX_VERSION}_linux_amd64.zip"; \
    echo "9458e2066d311f9d96973a6a103922fe2529ee98f1061eff464917f6f22809d4  /tmp/tlsx.zip" | sha256sum -c -; \
    unzip -o -q /tmp/tlsx.zip -d /tmp/tlsx && mv /tmp/tlsx/tlsx /usr/local/bin/tlsx; \
    curl -fsSL -o /tmp/dockle.tgz "https://github.com/goodwithtech/dockle/releases/download/v${DOCKLE_VERSION}/dockle_${DOCKLE_VERSION}_Linux-64bit.tar.gz"; \
    echo "8bfc9183d1d3d67800edb45bea4bb63ddf1d28bec5f89944075a07007d79caad  /tmp/dockle.tgz" | sha256sum -c -; \
    tar -xzf /tmp/dockle.tgz -C /usr/local/bin dockle; \
    chmod 0755 /usr/local/bin/gitleaks /usr/local/bin/trivy /usr/local/bin/osv-scanner /usr/local/bin/hadolint /usr/local/bin/nuclei /usr/local/bin/trufflehog /usr/local/bin/grype /usr/local/bin/gosec /usr/local/bin/httpx /usr/local/bin/dalfox /usr/local/bin/tlsx /usr/local/bin/dockle; \
    tz=UTC; httpx -version 2>&1 | grep -q "${HTTPX_VERSION}"; dalfox version 2>&1 | grep -q "${DALFOX_VERSION}"; tlsx -version 2>&1 | grep -q "${TLSX_VERSION}"; gitleaks version 2>&1 | grep -q "${GITLEAKS_VERSION}"; trivy --version 2>&1 | grep -q "${TRIVY_VERSION}"; osv-scanner --version 2>&1 | grep -q "${OSV_SCANNER_VERSION}"; hadolint --version 2>&1 | grep -q "${HADOLINT_VERSION}"; nuclei -version 2>&1 | grep -q "${NUCLEI_VERSION}"; trufflehog --version 2>&1 | grep -q "${TRUFFLEHOG_VERSION}"; grype --version 2>&1 | grep -q "${GRYPE_VERSION}"; gosec --version 2>&1 | grep -q "${GOSEC_VERSION}"; \
    rm -rf /tmp/gitleaks.tgz /tmp/trivy.tgz /tmp/nuclei.zip /tmp/nuclei /tmp/trufflehog.tgz /tmp/grype.tgz /tmp/gosec.tgz /tmp/httpx.zip /tmp/httpx /tmp/dalfox.tgz /tmp/tlsx.zip /tmp/tlsx /tmp/dockle.tgz

FROM base AS python-tools
ARG SEMGREP_VERSION=1.185.0
ARG BANDIT_VERSION=1.9.4
ARG NJJSSCAN_VERSION=1.0.2
ARG CHECKOV_VERSION=3.4.15
ARG ZAPROXY_VERSION=0.6.0
ARG PYYAML_VERSION=6.0.5
ARG WAFW00F_VERSION=2.4.2
ARG SSH_AUDIT_VERSION=3.9.0
ARG WAPITI_VERSION=3.2.3
RUN python3 -m venv /opt/openscan-venv \
 && /opt/openscan-venv/bin/pip install --no-cache-dir --upgrade pip \
 && /opt/openscan-venv/bin/pip install --no-cache-dir \
      "semgrep==${SEMGREP_VERSION}" \
      "bandit==${BANDIT_VERSION}" \
      "checkov==${CHECKOV_VERSION}" \
      "zaproxy==${ZAPROXY_VERSION}" \
      "pyyaml==${PYYAML_VERSION}" \
      "wafw00f==${WAFW00F_VERSION}" \
      "ssh-audit==${SSH_AUDIT_VERSION}"
# wapiti3 pins packaging==24.1, incompatible with checkov, so it gets its own venv and wrapper.
RUN python3 -m venv /opt/wapiti-venv \
 && /opt/wapiti-venv/bin/pip install --no-cache-dir --upgrade pip \
 && /opt/wapiti-venv/bin/pip install --no-cache-dir "wapiti3==${WAPITI_VERSION}" \
 && printf '#!/bin/sh\nexec /opt/wapiti-venv/bin/wapiti "$@"\n' > /usr/local/bin/wapiti \
 && chmod 0755 /usr/local/bin/wapiti
# njsscan 1.0.2 pins semgrep==1.172.0, so it gets its own venv and a wrapper on PATH.
RUN python3 -m venv /opt/njsscan-venv \
 && /opt/njsscan-venv/bin/pip install --no-cache-dir --upgrade pip \
 && /opt/njsscan-venv/bin/pip install --no-cache-dir "njsscan==${NJJSSCAN_VERSION}" \
 && printf '#!/bin/sh\nexec /opt/njsscan-venv/bin/njsscan "$@"\n' > /usr/local/bin/njsscan \
 && chmod 0755 /usr/local/bin/njsscan
# /usr/local/bin first so the Go httpx wins over the Python httpx console script in the venv.
ENV PATH="/usr/local/bin:/opt/openscan-venv/bin:${PATH}"
RUN curl -fsSL -o /tmp/nikto.tgz https://github.com/sullo/nikto/archive/refs/tags/2.6.1.tar.gz \
 && echo "d1ca1acb05d81a5a6f374c0afdd76b33afa0089278631a20673c0210a71d992f  /tmp/nikto.tgz" | sha256sum -c - \
 && mkdir -p /opt/nikto && tar -xzf /tmp/nikto.tgz --strip-components=1 -C /opt/nikto \
 && printf '#!/bin/sh\nexec perl /opt/nikto/program/nikto.pl "$@"\n' > /usr/local/bin/nikto \
 && chmod 0755 /usr/local/bin/nikto && rm -f /tmp/nikto.tgz
RUN semgrep --version | grep -q "^${SEMGREP_VERSION}$"; bandit --version | grep -qE "[0-9]+\.[0-9]+"; njsscan --version | grep -qE "[0-9]+\.[0-9]+"; checkov --version | grep -qE "[0-9]+\.[0-9]+"; python3 -c "import zapv2, yaml"

FROM python-tools AS tools
ARG NUCLEI_TEMPLATES_VERSION=v10.5.4
ARG ZAP_VERSION=2.17.1
ENV HOME=/home/openscan
COPY --from=binaries /usr/local/bin/gitleaks /usr/local/bin/trivy /usr/local/bin/osv-scanner /usr/local/bin/hadolint /usr/local/bin/nuclei /usr/local/bin/trufflehog /usr/local/bin/grype /usr/local/bin/gosec /usr/local/bin/httpx /usr/local/bin/dalfox /usr/local/bin/tlsx /usr/local/bin/dockle /usr/local/bin/
COPY docker/zap-baseline.py docker/zap-full-scan.py docker/zap_common.py /usr/local/bin/
COPY docker/zap-x.sh /zap/zap-x.sh
RUN set -eux; \
    curl -fsSL --retry 12 --retry-delay 3 --retry-all-errors -o /tmp/zap.tar.gz "https://github.com/zaproxy/zaproxy/releases/download/v${ZAP_VERSION}/ZAP_${ZAP_VERSION}_Linux.tar.gz"; \
    echo "422ef5424c291a6ed7154894e83df3f4e6fbad511465c0ceaf0fc47b0eb24a58  /tmp/zap.tar.gz" | sha256sum -c -; \
    mkdir -p /zap; tar -xzf /tmp/zap.tar.gz -C /zap; mv /zap/ZAP*/* /zap/; rm -rf /zap/ZAP* /tmp/zap.tar.gz; \
    mkdir -p /zap/wrk /home/openscan/nuclei-templates /home/openscan/.cache; \
    chmod 0755 /usr/local/bin/zap-baseline.py /usr/local/bin/zap-full-scan.py /usr/local/bin/zap_common.py /zap/zap-x.sh; \
    chown -R 10001:10001 /zap /home/openscan; \
    /zap/zap.sh -version | grep -q "${ZAP_VERSION}"; \
    zap-baseline.py -h >/dev/null; zap-full-scan.py -h >/dev/null
RUN set -eux; \
    curl -fsSL --retry 12 --retry-delay 3 --retry-all-errors -o /tmp/templates.tar.gz "https://github.com/projectdiscovery/nuclei-templates/archive/refs/tags/${NUCLEI_TEMPLATES_VERSION}.tar.gz"; \
    tar -xzf /tmp/templates.tar.gz --strip-components=1 -C /home/openscan/nuclei-templates; \
    printf '%s\n' "${NUCLEI_TEMPLATES_VERSION}" > /home/openscan/nuclei-templates/.openscan-template-version; \
    chown -R 10001:10001 /home/openscan/nuclei-templates; rm -f /tmp/templates.tar.gz; \
    HOME=/home/openscan nuclei -tv 2>&1 | grep -q .; \
    test "$(find /home/openscan/nuclei-templates -name '*.yaml' | wc -l)" -gt 0
RUN node /opt/openscan/scripts/check-versions.mjs --installed

FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS builder
ARG PNPM_VERSION=10.30.3
ENV CI=true
RUN npm install -g "pnpm@${PNPM_VERSION}"
WORKDIR /src
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json tsconfig.build.json vitest.config.ts ./
COPY scripts ./scripts
COPY src ./src
COPY plugins ./plugins
COPY templates ./templates
COPY docs ./docs
COPY targets ./targets
COPY container ./container
COPY openscan.config.json README.md LICENSE CHANGELOG.md THIRD-PARTY-NOTICES.md ./
RUN pnpm install --frozen-lockfile --ignore-scripts \
 && pnpm run build \
 && node dist/src/cli.js --help | grep -q OpenScan \
 && pnpm install --prod --frozen-lockfile --ignore-scripts
COPY container/versions.json /opt/openscan/container/versions.json
COPY scripts/check-versions.mjs /opt/openscan/scripts/check-versions.mjs
RUN node /opt/openscan/scripts/check-versions.mjs --package /src/package.json

FROM tools AS runtime
ARG VERSION=1.0.2
ARG REVISION=unknown
ARG BASE_DIGEST=sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8
LABEL org.opencontainers.image.title="OpenScan" \
      org.opencontainers.image.description="Local plugin-driven security scanner over open-source tools" \
      org.opencontainers.image.source="https://github.com/simonmak-ascent/openscan" \
      org.opencontainers.image.url="https://github.com/simonmak-ascent/openscan" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.revision="${REVISION}" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.base.digest="${BASE_DIGEST}"
COPY --from=builder /src/dist /app/dist
COPY --from=builder /src/node_modules /app/node_modules
COPY --from=builder /src/package.json /app/package.json
COPY --from=builder /src/README.md /src/LICENSE /src/CHANGELOG.md /src/THIRD-PARTY-NOTICES.md /src/openscan.config.json /app/
COPY --from=builder /src/docs /app/docs
COPY --from=builder /src/openscan.config.json /work/openscan.config.json
COPY --chown=openscan:openscan docker/smoke-target /opt/openscan-smoke
RUN ln -s /app/dist/src/cli.js /usr/local/bin/openscan \
 && mkdir -p /work /home/openscan/.cache \
 && chown -R 10001:10001 /work /home/openscan
ENV HOME=/home/openscan \
    NODE_ENV=production \
    DO_NOT_TRACK=1 \
    SEMGREP_SEND_METRICS=off \
    TRIVY_CACHE_DIR=/home/openscan/.cache/trivy \
    GRYPE_DB_CACHE_DIR=/home/openscan/.cache/grype \
    XDG_CACHE_HOME=/home/openscan/.cache \
    NUCLEI_TEMPLATES_DIR=/home/openscan/nuclei-templates
WORKDIR /work
USER 10001:10001
ENTRYPOINT ["openscan"]
CMD ["--help"]
