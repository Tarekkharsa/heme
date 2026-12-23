FROM ubuntu:26.04
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
  clang-21 lld-21 llvm-21 qemu-system-x86 qemu-system-arm qemu-system-misc qemu-system-riscv qemu-user ovmf qemu-efi-aarch64 qemu-efi-riscv64 \
  xorriso mtools dosfstools wabt python3 python3-pil make ca-certificates curl git libc6-dev \
  && for t in clang lld ld.lld wasm-ld llc llvm-objcopy llvm-objdump llvm-nm lld-link opt llvm-ar llvm-link; do ln -sf /usr/bin/$t-21 /usr/bin/$t; done
ARG BLOOD=0.0.19
# The official installer checks the archive against its published SHA-256.
RUN curl -fsSL https://raw.githubusercontent.com/anomalyco/blood/v$BLOOD/tools/install/install.sh -o /tmp/install.sh \
  && sh /tmp/install.sh --version $BLOOD --root /opt/blood && rm /tmp/install.sh && chmod -R a+rX /opt/blood
ENV PATH=/opt/blood/bin:/usr/sbin:/usr/bin:/sbin:/bin
