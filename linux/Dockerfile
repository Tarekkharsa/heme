# Everything the Linux image is made of. Alpine's package manager checks each package against the
# signed index, for both CPUs, with the keys that come with this pinned base image.
# Alpine keeps only the newest build of a package. When a version below is gone, take the new one:
#   docker run --rm alpine:3.24 sh -c 'apk update -q; apk search -x linux-lts linux-rpi limine'
FROM alpine:3.24@sha256:f59abe656b692d901e184be3445e084786602108599d2a51d229c0f5a48c71bf
ARG LTS=6.18.70-r0 RPI=6.18.64-r0 PIBOOT=1.20260915-r0 LIMINE=12.12.0-r0 FIRMWARE=20260519-r0
RUN apk add --no-cache clang22 lld22 llvm22 python3 kmod mtools dosfstools e2fsprogs squashfs-tools zstd xz cpio spdx-licenses-text \
  limine-tool=$LIMINE limine-bios=$LIMINE limine-efi-x86=$LIMINE limine-efi-x86_64=$LIMINE
RUN set -e; \
  user="busybox curl ca-certificates-bundle wpa_supplicant e2fsprogs"; \
  # firmware packages leave out "linux-firmware", which would bring every one of them \
  fw() { for p in "$@"; do echo "linux-firmware-$p=$FIRMWARE"; done; }; \
  for arch in x86_64 aarch64; do \
    # the programs in the image, what heme-init is compiled against, and the kernel: three trees \
    for tree in user sysroot kernel; do \
      r=/opt/$arch/$tree; mkdir -p $r/etc/apk/keys; cp /etc/apk/repositories $r/etc/apk/; cp /usr/share/apk/keys/$arch/* $r/etc/apk/keys/; \
      case $tree-$arch in \
        user-*) what=$user ;; \
        sysroot-*) what="musl-dev gcc linux-headers" ;; \
        kernel-x86_64) what="linux-lts=$LTS wireless-regdb $(fw i915 radeon rtl_nic bnx2 tigon other ath10k ath9k_htc brcm cypress intel mediatek rtlwifi rtw88 rtw89 libertas ti-connectivity)" ;; \
        kernel-aarch64) what="linux-lts=$LTS linux-rpi=$RPI raspberrypi-bootloader=$PIBOOT raspberrypi-bootloader-common=$PIBOOT raspberrypi-bootloader-doc=$PIBOOT limine-efi-aarch64=$LIMINE wireless-regdb $(fw rtl_nic other ath9k_htc brcm cypress mediatek rtlwifi rtw88 rtw89)" ;; \
      esac; \
      apk add --root $r --arch $arch --initdb --no-scripts --no-cache $what; \
    done; \
  done; \
  chmod -R a+rX /opt
# An update starts the new version directly, and Alpine's kernel has only the older kexec, which needs this program.
# A layer of its own, so that the one above, with its pinned kernel, stays as it was built.
RUN for arch in x86_64 aarch64; do apk add --root /opt/$arch/user --arch $arch --no-scripts --no-cache kexec-tools; done; chmod -R a+rX /opt
# Who made each firmware file and what its licence is.
ADD --checksum=sha256:93a059ebbd333245a587778663c17d3df09421da30ae6b3e2d18ac2741f506c0 --chmod=644 \
  https://gitlab.com/kernel-firmware/linux-firmware/-/raw/20260519/WHENCE /opt/WHENCE
