#!/bin/sh
# For the test of heme-init on an ordinary Linux: packs a small Alpine with OpenRC and the service
# file into one archive. Runs as root in the build container, with a network: guest-root.sh OUT.
set -eu
cd "$(dirname "$0")/.."
r=/tmp/guest; mkdir -p $r/etc/apk/keys; cp /etc/apk/repositories $r/etc/apk/; cp /usr/share/apk/keys/x86_64/* $r/etc/apk/keys/
apk add -q --root $r --initdb --no-cache alpine-base openrc busybox-openrc
cp -R out/linux/pc-image/pc-base/lib/modules $r/lib/
install -D -m 755 out/heme-init-x64 $r/usr/local/bin/heme-init; install -D -m 755 linux/openrc/heme $r/etc/init.d/heme
for s in sysinit/devfs sysinit/mdev sysinit/hwdrivers boot/bootmisc boot/hostname default/heme; do ln -sf /etc/init.d/${s#*/} $r/etc/runlevels/$s; done
ln -sf /sbin/init $r/init
(cd $r && find . | cpio -o -H newc --quiet) | zstd -q -3 -f -o "$1"
chmod a+r "$1"
