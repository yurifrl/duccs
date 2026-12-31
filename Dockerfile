# syntax=docker/dockerfile:1
# Bun's standalone executable targets the architecture of this builder.
FROM oven/bun:1.4.4@sha256:1d22548f177f4ff38e0c15baa3c2c46c6c2060ba2d1bc573bb4720b407548f1d AS build
WORKDIR /work
COPY . .
RUN --mount=type=cache,target=/var/cache/bun \
    BUN_INSTALL_CACHE_DIR=/var/cache/bun bun install --frozen-lockfile
RUN --mount=type=cache,target=/var/cache/ducc-toolchains \
    DUCK_TOOLCHAIN_CACHE=/var/cache/ducc-toolchains bun --bun run build:production

# The executable embeds the web release and the installation's duck definitions.
FROM gcr.io/distroless/cc-debian12:nonroot@sha256:9dac0a79194e45a7da0158a9c6da57b217585af0786db3845d1f0ec1a0dd182f
COPY --from=build --chmod=0555 /work/dist/ducc-production /ducc-production
ENV DUCC_MODE=production DUCC_HOST=0.0.0.0 DUCC_PORT=3000
USER 65532:65532
EXPOSE 3000
ENTRYPOINT ["/ducc-production"]
