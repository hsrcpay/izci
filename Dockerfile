# The dashboard is built first, because its files become part of the program.
# The versions of the toolchain are the ones of .github/workflows/ci.yml.
FROM oven/bun:1.4.5 AS ui
WORKDIR /src/ui
COPY ui/package.json ui/bun.lock ./
RUN bun install --frozen-lockfile
COPY ui/ ./
RUN mkdir -p ../src && bun run build

FROM ubuntu:24.04 AS build
ARG XL_VERSION=v1.0.0-rc.17
ARG XLC_VERSION=v1.0.0-rc.32
ARG STD_VERSION=v2.3.4
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl git
# Every archive is checked against the checksums of its release.
RUN set -eu; \
    case "$(uname -m)" in x86_64) arch=amd64 ;; aarch64) arch=arm64 ;; *) exit 1 ;; esac; \
    mkdir -p /opt/xlang/bin /tmp/dl/xlc /tmp/dl/std; \
    cd /tmp/dl/xlc; \
    release="https://github.com/hasirciogluhq/xlc/releases/download/${XLC_VERSION}"; \
    curl -fsSLO "$release/xlc_${XLC_VERSION#v}_linux_${arch}.tar.gz"; \
    curl -fsSLO "$release/checksums.txt"; \
    sha256sum --ignore-missing -c checksums.txt; \
    tar -xzf "xlc_${XLC_VERSION#v}_linux_${arch}.tar.gz" -C /opt/xlang/bin; \
    cd /tmp/dl/std; \
    release="https://github.com/hasirciogluhq/xl-std/releases/download/${STD_VERSION}"; \
    curl -fsSLO "$release/xl-std_${STD_VERSION#v}.tar.gz"; \
    curl -fsSLO "$release/checksums.txt"; \
    sha256sum --ignore-missing -c checksums.txt; \
    tar -xzf "xl-std_${STD_VERSION#v}.tar.gz"; \
    mv "xl-std_${STD_VERSION#v}" /opt/xlang/std; \
    curl -fsSL "https://github.com/hasirciogluhq/xlang/releases/download/${XL_VERSION}/install.sh" \
        | bash -s -- --version "$XL_VERSION" --dir /opt/xlang/bin; \
    rm -rf /tmp/dl
ENV PATH=/opt/xlang/bin:$PATH XLC=/opt/xlang/bin/xlc XLANG_STD=/opt/xlang/std
WORKDIR /src
COPY xlang.toml xlang.lock ./
COPY vendor/ vendor/
RUN xl pkg install
COPY src/ src/
COPY --from=ui /src/src/dashboard/ src/dashboard/
RUN mkdir /out && xl build -O3 -o /out/izci src/main.xl

FROM ubuntu:24.04
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
RUN useradd --system --uid 10001 --no-create-home izci && mkdir /data && chown izci /data
COPY --from=build /out/izci /usr/local/bin/izci
ENV IZCI_DATA_DIR=/data
USER 10001
EXPOSE 8000
ENTRYPOINT ["izci"]
