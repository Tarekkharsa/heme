FROM ubuntu:26.04
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
  clang-21 lld-21 llvm-21 qemu-system-x86 qemu-system-arm qemu-system-misc qemu-system-riscv qemu-user ovmf qemu-efi-aarch64 qemu-efi-riscv64 \
  xorriso mtools dosfstools wabt python3 python3-pil make ca-certificates curl git libc6-dev \
  && for t in clang lld ld.lld wasm-ld llc llvm-objcopy llvm-objdump llvm-nm lld-link opt llvm-ar llvm-link; do ln -sf /usr/bin/$t-21 /usr/bin/$t; done
ARG BLOOD=0.0.19
# The official installer checks the archive against the release's list of SHA-256 sums. The installer and that list
# are pinned here as well, so that a moved tag or a changed release can't hand the build another compiler.
# A new version of Blood needs both sums again.
ARG INSTALLER_SUM=2e2c0e901fda87443130bc45e69678974c581a466e645b441b3dc0d0dfe44ab8 SUMS_SUM=4239c925e789e1dfeb44410f66206391fb010a5b4da4722b37b9037a80002ae2
RUN set -e; cd /tmp; r=https://github.com/anomalyco/blood/releases/download/v$BLOOD \
  && host=$(case $(uname -m) in x86_64) echo linux-x86_64 ;; aarch64|arm64) echo linux-arm64 ;; esac) \
  && curl -fsSL --retry 6 --retry-all-errors https://raw.githubusercontent.com/anomalyco/blood/v$BLOOD/tools/install/install.sh -o install.sh \
  && curl -fsSL --retry 6 --retry-all-errors $r/SHA256SUMS.txt -o SHA256SUMS.txt && curl -fsSL --retry 6 --retry-all-errors $r/blood-$BLOOD-$host.tar.gz -o blood.tar.gz \
  && printf '%s  install.sh\n%s  SHA256SUMS.txt\n' $INSTALLER_SUM $SUMS_SUM | sha256sum -c \
  && grep " blood-$BLOOD-$host.tar.gz\$" SHA256SUMS.txt | cut -d' ' -f1 | sed 's/$/  blood.tar.gz/' | sha256sum -c \
  && mv blood.tar.gz blood-$BLOOD-$host.tar.gz \
  && sh install.sh --version $BLOOD --root /opt/blood --archive blood-$BLOOD-$host.tar.gz --checksums SHA256SUMS.txt \
  && rm install.sh SHA256SUMS.txt blood-$BLOOD-$host.tar.gz && chmod -R a+rX /opt/blood
ENV PATH=/opt/blood/bin:/usr/sbin:/usr/bin:/sbin:/bin
