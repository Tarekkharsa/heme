# The build container with Windows' headers added. They are only read: no compiler, no libraries.
ARG BASE=heme-build
FROM $BASE
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends mingw-w64-common && rm -rf /var/lib/apt/lists/*
