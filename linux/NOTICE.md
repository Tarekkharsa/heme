# What is in the Linux images

`out/heme-linux-pc.img` and `out/heme-linux-arm64.img` hold Heme and other people's programs, which
stay under their own licences. This file and the licence texts are in the folder `licences` of each image.

| Part | Licence |
| --- | --- |
| Heme, with its body for Linux (`heme-init`) | see `LICENSE`; parts of musl (MIT) are linked in |
| Linux and its modules (`linux-lts`, `linux-rpi`), as Alpine Linux built them | GPL-2.0-only |
| BusyBox, e2fsprogs, curl, OpenSSL, wpa_supplicant and the libraries they use, as Alpine built them | see the list |
| Limine, which starts the machine | BSD-2-Clause |
| Firmware for wireless, network and graphics chips, unchanged | each file's own: `licences/linux-firmware-WHENCE.txt` |
| The Raspberry Pi's start files, unchanged (ARM image only) | `licences/raspberrypi-bootloader.txt`: only for use with a Raspberry Pi |

Heme talks to Linux only through its system calls and starts the other programs as separate processes.

## Source code

Nothing was changed. The source of every package is what its recipe in Alpine's
[aports](https://gitlab.alpinelinux.org/alpine/aports) names: open the commit from the list, find the folder in `main` or
`community`, and its `APKBUILD` holds the addresses, the checksums, the patches and the build options.
Alpine also keeps the source archives at <https://distfiles.alpinelinux.org/distfiles/>.

- Linux: <https://cdn.kernel.org/pub/linux/kernel/v6.x/>, with the configuration in the `linux-lts` folder of aports.
- Linux for the Raspberry Pi: <https://github.com/raspberrypi/linux>, with the patches in the `linux-rpi` folder of aports.
- Firmware: <https://gitlab.com/kernel-firmware/linux-firmware>, tag 20260519.
- Raspberry Pi start files: <https://github.com/raspberrypi/firmware>.

**If you pass an image on**, the GPL asks you to pass on the source as well, or a written offer of it. Links to someone
else's server may not be enough: keep a copy of the source archives named by the recipes with what you hand out.

## Packages

Written by `tools/build-linux.sh` from the package databases of the build. `linux-firmware-*` packages are in the image
only as far as a driver in it names their files.

<!-- packages -->
| Package | Version | Licence | Home | Folder and commit in aports |
| --- | --- | --- | --- | --- |
| brotli-libs | 1.2.1-r0 | MIT | https://github.com/google/brotli | brotli at `831335212799` |
| busybox | 1.37.0-r35 | GPL-2.0-only | https://busybox.net/ | busybox at `6886ccb041fe` |
| c-ares | 1.34.9-r0 | MIT | https://c-ares.org/ | c-ares at `50f178d7a4c3` |
| ca-certificates-bundle | 20261020-r0 | MPL-2.0 AND MIT | https://www.mozilla.org/en-US/about/governance/policies/security-group/certs/ | ca-certificates at `e78f5987166c` |
| curl | 8.23.0-r0 | curl | https://curl.se/ | curl at `c65a7b3f6d6b` |
| dbus-libs | 1.16.6-r0 | AFL-2.1 OR GPL-2.0-or-later | https://www.freedesktop.org/Software/dbus | dbus at `66869b7995da` |
| e2fsprogs | 1.47.4-r0 | GPL-2.0-or-later AND LGPL-2.0-or-later AND BSD-3-Clause AND MIT | https://e2fsprogs.sourceforge.net/ | e2fsprogs at `8683a6972cb2` |
| e2fsprogs-libs | 1.47.4-r0 | GPL-2.0-or-later AND LGPL-2.0-or-later AND BSD-3-Clause AND MIT | https://e2fsprogs.sourceforge.net/ | e2fsprogs at `8683a6972cb2` |
| kexec-tools | 2.0.32-r2 | GPL-2.0-only | https://git.kernel.org/pub/scm/utils/kernel/kexec/kexec-tools.git/ | kexec-tools at `151ef8efcb01` |
| libblkid | 2.42.3-r1 | LGPL-2.1-or-later | https://git.kernel.org/cgit/utils/util-linux/util-linux.git | util-linux at `d98c55af5905` |
| libcom_err | 1.47.4-r0 | GPL-2.0-or-later AND LGPL-2.0-or-later AND BSD-3-Clause AND MIT | https://e2fsprogs.sourceforge.net/ | e2fsprogs at `8683a6972cb2` |
| libcrypto3 | 3.5.10-r0 | Apache-2.0 | https://www.openssl.org/ | openssl at `cfb6d6707229` |
| libcurl | 8.23.0-r0 | curl | https://curl.se/ | curl at `c65a7b3f6d6b` |
| libeconf | 0.8.3-r0 | MIT | https://github.com/openSUSE/libeconf | libeconf at `62db33049768` |
| libidn2 | 2.3.8-r0 | GPL-2.0-or-later OR LGPL-3.0-or-later | https://www.gnu.org/software/libidn#libidn2 | libidn2 at `8240e09aa2fd` |
| libnl3 | 3.11.0-r0 | LGPL-2.1-or-later | http://www.infradead.org/~tgr/libnl/ | libnl3 at `4084996615c2` |
| libpsl | 0.21.5-r3 | MIT | https://rockdaboot.github.io/libpsl | libpsl at `6bd45b53fb31` |
| libssl3 | 3.5.10-r0 | Apache-2.0 | https://www.openssl.org/ | openssl at `cfb6d6707229` |
| libunistring | 1.4.2-r0 | GPL-2.0-or-later OR LGPL-3.0-or-later | https://www.gnu.org/software/libunistring/ | libunistring at `30d9f1934038` |
| libuuid | 2.42.3-r1 | BSD-3-Clause | https://git.kernel.org/cgit/utils/util-linux/util-linux.git | util-linux at `d98c55af5905` |
| limine-efi-aarch64 | 12.12.0-r0 | BSD-2-Clause | https://limine-bootloader.org | limine at `645e5c8c6a26` |
| linux-firmware-amdgpu | 20260519-r0 | custom | https://git.kernel.org/?p=linux/kernel/git/firmware/linux-firmware.git;a=summary | linux-firmware at `0d703a663418` |
| linux-firmware-ath10k | 20260519-r0 | custom | https://git.kernel.org/?p=linux/kernel/git/firmware/linux-firmware.git;a=summary | linux-firmware at `0d703a663418` |
| linux-firmware-ath9k_htc | 20260519-r0 | custom | https://git.kernel.org/?p=linux/kernel/git/firmware/linux-firmware.git;a=summary | linux-firmware at `0d703a663418` |
| linux-firmware-bnx2 | 20260519-r0 | custom | https://git.kernel.org/?p=linux/kernel/git/firmware/linux-firmware.git;a=summary | linux-firmware at `0d703a663418` |
| linux-firmware-brcm | 20260519-r0 | custom | https://git.kernel.org/?p=linux/kernel/git/firmware/linux-firmware.git;a=summary | linux-firmware at `0d703a663418` |
| linux-firmware-cypress | 20260519-r0 | custom | https://git.kernel.org/?p=linux/kernel/git/firmware/linux-firmware.git;a=summary | linux-firmware at `0d703a663418` |
| linux-firmware-dell | 20260519-r0 | custom | https://git.kernel.org/?p=linux/kernel/git/firmware/linux-firmware.git;a=summary | linux-firmware at `0d703a663418` |
| linux-firmware-hp | 20260519-r0 | custom | https://git.kernel.org/?p=linux/kernel/git/firmware/linux-firmware.git;a=summary | linux-firmware at `0d703a663418` |
| linux-firmware-i915 | 20260519-r0 | custom | https://git.kernel.org/?p=linux/kernel/git/firmware/linux-firmware.git;a=summary | linux-firmware at `0d703a663418` |
| linux-firmware-intel | 20260519-r0 | custom | https://git.kernel.org/?p=linux/kernel/git/firmware/linux-firmware.git;a=summary | linux-firmware at `0d703a663418` |
| linux-firmware-lenovo | 20260519-r0 | custom | https://git.kernel.org/?p=linux/kernel/git/firmware/linux-firmware.git;a=summary | linux-firmware at `0d703a663418` |
| linux-firmware-libertas | 20260519-r0 | custom | https://git.kernel.org/?p=linux/kernel/git/firmware/linux-firmware.git;a=summary | linux-firmware at `0d703a663418` |
| linux-firmware-mediatek | 20260519-r0 | custom | https://git.kernel.org/?p=linux/kernel/git/firmware/linux-firmware.git;a=summary | linux-firmware at `0d703a663418` |
| linux-firmware-other | 20260519-r0 | custom | https://git.kernel.org/?p=linux/kernel/git/firmware/linux-firmware.git;a=summary | linux-firmware at `0d703a663418` |
| linux-firmware-radeon | 20260519-r0 | custom | https://git.kernel.org/?p=linux/kernel/git/firmware/linux-firmware.git;a=summary | linux-firmware at `0d703a663418` |
| linux-firmware-rtl_nic | 20260519-r0 | custom | https://git.kernel.org/?p=linux/kernel/git/firmware/linux-firmware.git;a=summary | linux-firmware at `0d703a663418` |
| linux-firmware-rtlwifi | 20260519-r0 | custom | https://git.kernel.org/?p=linux/kernel/git/firmware/linux-firmware.git;a=summary | linux-firmware at `0d703a663418` |
| linux-firmware-rtw88 | 20260519-r0 | custom | https://git.kernel.org/?p=linux/kernel/git/firmware/linux-firmware.git;a=summary | linux-firmware at `0d703a663418` |
| linux-firmware-rtw89 | 20260519-r0 | custom | https://git.kernel.org/?p=linux/kernel/git/firmware/linux-firmware.git;a=summary | linux-firmware at `0d703a663418` |
| linux-firmware-synaptics | 20260519-r0 | custom | https://git.kernel.org/?p=linux/kernel/git/firmware/linux-firmware.git;a=summary | linux-firmware at `0d703a663418` |
| linux-firmware-ti-connectivity | 20260519-r0 | custom | https://git.kernel.org/?p=linux/kernel/git/firmware/linux-firmware.git;a=summary | linux-firmware at `0d703a663418` |
| linux-firmware-tigon | 20260519-r0 | custom | https://git.kernel.org/?p=linux/kernel/git/firmware/linux-firmware.git;a=summary | linux-firmware at `0d703a663418` |
| linux-lts | 6.18.70-r0 | GPL-2.0-only | https://www.kernel.org | linux-lts at `358409ac212c` |
| linux-rpi | 6.18.64-r0 | GPL-2.0-only | https://github.com/raspberrypi/linux | linux-rpi at `3a17081979db` |
| musl | 1.2.6-r3 | MIT | https://musl.libc.org/ | musl at `8f79d39391b4` |
| nghttp2-libs | 1.70.0-r0 | MIT | https://nghttp2.org | nghttp2 at `d5a34efc88bb` |
| pcsc-lite-libs | 2.4.0-r4 | BSD-3-Clause AND BSD-2-Clause AND ISC | https://pcsclite.apdu.fr/ | pcsc-lite at `8f98e20b3b5b` |
| raspberrypi-bootloader | 1.20260915-r0 | custom | https://github.com/raspberrypi/firmware | raspberrypi-bootloader at `98ea0d4f4d20` |
| raspberrypi-bootloader-common | 1.20260915-r0 | custom | https://github.com/raspberrypi/firmware | raspberrypi-bootloader at `98ea0d4f4d20` |
| wireless-regdb | 2025.10.07-r0 | ISC | https://wireless.wiki.kernel.org/en/developers/regulatory/wireless-regdb | wireless-regdb at `b622fe09a3d2` |
| wpa_supplicant | 2.11-r4 | BSD-3-Clause | https://w1.fi/wpa_supplicant/ | wpa_supplicant at `a5e7e28d1566` |
| xz-libs | 5.8.5-r0 | GPL-2.0-or-later AND 0BSD AND Public-Domain AND LGPL-2.1-or-later | https://tukaani.org/xz/ | xz at `5504df8c8b31` |
| zlib | 1.4-r0 | Zlib | https://zlib.net/ | zlib at `bdf501c870a9` |
| zstd-libs | 1.6.0-r1 | BSD-3-Clause OR GPL-2.0-or-later | https://facebook.github.io/zstd/ | zstd at `8875de0237da` |
<!-- end -->
