#!/bin/sh
# Makes the disk images, inside the container that linux/Dockerfile describes: image.sh pc|arm64
# Nothing here needs root: files get their owner inside the archives, and no image is mounted.
set -eu
cd "$(dirname "$0")/.."
work=$PWD/out/linux/$1-image
rm -rf "${work:?}"; mkdir -p "$work/fat/heme" "$work/data"

system() { # KIND CPU RELEASE_ENDING: makes $work/initramfs-KIND and $work/fat/heme/extra-KIND.sqfs
  kind=$1 cpu=$2 b=$work/$1-base x=$work/$1-extra
  release=$(basename /opt/$cpu/kernel/lib/modules/*-"$3")
  mkdir -p "$b/etc/ssl/certs" "$b/sbin" "$b/usr/sbin" "$b/usr/bin" "$b/lib" "$b/usr/lib" "$b/bin" "$x"
  # Only what is used: there is no shell, no package manager and nobody logs in.
  u=/opt/$cpu/user
  cp $u/bin/busybox "$b/bin/"; cp $u/usr/bin/curl "$b/usr/bin/"; cp $u/sbin/wpa_supplicant $u/usr/sbin/wpa_supplicant "$b/usr/sbin/" 2>/dev/null || [ -e "$b/usr/sbin/wpa_supplicant" ]
  cp $u/sbin/e2fsck "$b/sbin/"; cp -P $u/lib/*.so* "$b/lib/"; cp -P $u/usr/lib/*.so* "$b/usr/lib/"
  [ $kind != pc ] || cp $u/usr/sbin/kexec "$b/usr/sbin/" 2>/dev/null || cp $u/sbin/kexec "$b/sbin/" # for updates (body/linux/update.c)
  # for installing onto a disk of the PC (body/linux/install.c); the container is the same Alpine for x86_64
  [ $kind != pc ] || { cp $u/sbin/mke2fs "$b/sbin/"; cp /sbin/mkfs.fat /usr/bin/limine "$b/usr/sbin/"; }
  cp $u/etc/ssl/certs/ca-certificates.crt "$b/etc/ssl/certs/"; ln -s certs/ca-certificates.crt "$b/etc/ssl/cert.pem"
  case $cpu in x86_64) cp out/heme-init-x64 "$b/init" ;; *) cp out/heme-init-arm64 "$b/init" ;; esac
  ln -s /init "$b/sbin/modprobe"; ln -s /init "$b/sbin/heme-dhcp"
  echo "$kind" > "$b/etc/heme-kind"
  printf 'root:x:0:0:root:/:/bin/false\nnobody:x:65534:65534:nobody:/:/bin/false\n' > "$b/etc/passwd"
  printf 'root:x:0:\nnobody:x:65534:\n' > "$b/etc/group"
  python3 linux/pick.py /opt/$cpu/kernel "$release" linux/modules.txt "$b" "$x"
  chmod -R u+rwX,go+rX "$b" "$x"
  mksquashfs "$x" "$work/fat/heme/extra-$kind.sqfs" -all-root -comp zstd -Xcompression-level 19 -no-xattrs -quiet -no-progress
  # The extra drivers count only when they are these very ones (mount_extra in body/linux/boot.c).
  sha256sum "$work/fat/heme/extra-$kind.sqfs" | cut -c1-64 > "$b/etc/heme-extra-$kind"
  (cd "$b" && find . | LC_ALL=C sort | cpio -o -H newc -R 0:0 --quiet) | zstd -q -T0 -19 -o "$work/initramfs-$kind"
  echo "$kind: $(du -sm "$b" | cut -f1) MB of files in a first image of $(du -m "$work/initramfs-$kind" | cut -f1) MB, extra $(du -m "$work/fat/heme/extra-$kind.sqfs" | cut -f1) MB"
}

fat=$work/fat
case $1 in
  pc)
    system pc x86_64 lts
    cp /opt/x86_64/kernel/boot/vmlinuz-lts "$fat/heme/vmlinuz"; mv "$work/initramfs-pc" "$fat/heme/initramfs"
    mkdir -p "$fat/EFI/BOOT"; cp /usr/share/limine/BOOTX64.EFI /usr/share/limine/BOOTIA32.EFI "$fat/EFI/BOOT/"
    cp /usr/share/limine/limine-bios.sys "$fat/"; cp linux/pc.conf "$fat/limine.conf"
    ;;
  arm64)
    system arm64 aarch64 lts
    cp /opt/aarch64/kernel/boot/vmlinuz-lts "$fat/heme/vmlinuz.efi"; mv "$work/initramfs-arm64" "$fat/heme/initramfs"
    mkdir -p "$fat/EFI/BOOT"; cp /opt/aarch64/kernel/usr/share/limine/BOOTAA64.EFI "$fat/EFI/BOOT/"; cp linux/arm64.conf "$fat/limine.conf"
    # The Pi's firmware looks for its own files at the top and for the rest where config.txt says.
    system pi aarch64 rpi
    b=/opt/aarch64/kernel/boot; mkdir -p "$fat/pi/overlays"
    cp $b/bootcode.bin $b/start*.elf $b/fixup*.dat "$fat/"; cp $b/bcm27*.dtb "$fat/pi/"
    cp $b/overlays/*.dtbo $b/overlays/*.dtb "$fat/pi/overlays/"; echo "The Pi's firmware uses this folder only when this file is here." > "$fat/pi/overlays/README"
    cp $b/vmlinuz-rpi "$fat/pi/vmlinuz"; mv "$work/initramfs-pi" "$fat/pi/initramfs"
    cp linux/pi-config.txt "$fat/config.txt"; cp linux/pi-cmdline.txt "$fat/pi/cmdline.txt"
    ;;
  *) exit 2 ;;
esac

mkdir -p "$fat/licences"
python3 linux/notice.py linux/NOTICE.md /opt/x86_64/user /opt/x86_64/kernel /opt/aarch64/user /opt/aarch64/kernel
cp linux/NOTICE.md LICENSE THIRD-PARTY.md "$fat/licences/"; cp linux/README.txt "$fat/README.txt"
for l in GPL-2.0-only LGPL-2.0-or-later LGPL-2.1-or-later MIT ISC BSD-2-Clause BSD-3-Clause Apache-2.0 MPL-2.0 Zlib curl; do cp /usr/share/spdx/text/$l.txt "$fat/licences/"; done
cp /opt/WHENCE "$fat/licences/linux-firmware-WHENCE.txt"
[ $1 = pc ] || cp /opt/aarch64/kernel/usr/share/licenses/raspberrypi-bootloader/COPYING "$fat/licences/raspberrypi-bootloader.txt"

# On a PC room for a second copy of heme/, where an update goes while this one runs (body/linux/update.c).
mb=$(( $(du -sm "$fat" | cut -f1) + 8 )); [ $1 = arm64 ] || mb=$(( mb + $(du -sm "$fat/heme" | cut -f1) + 40 )); [ $mb -ge 40 ] || mb=40
truncate -s ${mb}M "$work/fat.img"; mkfs.fat -F 32 -n HEME-BOOT "$work/fat.img" >/dev/null
mcopy -s -Q -i "$work/fat.img" "$fat"/* ::/
truncate -s 32M "$work/data.img"; mke2fs -q -t ext4 -L HEME-DATA -m 0 -d "$work/data" -E root_owner=0:0 "$work/data.img"
python3 linux/mbr.py out/heme-linux-$1.img 0c:"$work/fat.img" 83:"$work/data.img"
[ $1 = arm64 ] || limine bios-install --quiet out/heme-linux-$1.img
ls -la out/heme-linux-$1.img
