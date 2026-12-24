# Heme on a Linux kernel

For machines that the UEFI version can't serve well: PCs with only a BIOS, Raspberry Pis, ARM machines, phones that run
a mainline Linux, and any PC where Wi-Fi and the machine's own drivers matter. Linux is there for its drivers. Heme is
the only program: it is the first process, and there is no shell, no login and no package manager.

**What has been tried so far is QEMU, not real machines.** The table at the end says what exactly.

## Build

There is no release yet: the images come from this repository, built on Linux with these two commands, or from somebody
who built them and hands them to you.

```
tools/build-all.sh              # makes out/heme.wasm, among other things
tools/build-linux.sh            # both images; "pc" or "arm64" makes only one
```

It needs docker and about 3 GB for its container, and no root on your machine.

| File | For |
| --- | --- |
| `out/heme-linux-pc.img` | PCs with a 64-bit x86 processor, started from BIOS or UEFI (64-bit or 32-bit) |
| `out/heme-linux-arm64.img` | ARM machines with UEFI, virtual machines, and laid out for Raspberry Pi 3, 4 and 5 |
| `out/heme-init-x64`, `out/heme-init-arm64` | the program alone, for a Linux you already have |

A PC needs 512 MB of memory.

## Write it to a USB stick or SD card

This erases the stick. Look twice at which device it is.

- **Any system:** [balenaEtcher](https://etcher.balena.io) or Raspberry Pi Imager ("Use custom"), with the `.img` file.
- **Linux:** find the stick with `lsblk`, then `sudo dd if=out/heme-linux-pc.img of=/dev/sdX bs=4M conv=fsync status=progress`

The stick then has two partitions: `HEME-BOOT`, which any computer can open, and `HEME-DATA`, where your files go.

## Start it

- **PC:** plug it in, switch on and press the key for the start menu (often F12, F11, F9 or Esc). Secure Boot has to be off,
  since nobody has signed this.
- **Raspberry Pi:** put the card in and switch on. A keyboard and a screen are enough.
- **Black screen?** Start again, press a key during the first two seconds and choose "simple graphics": Heme then draws on
  the picture that the bootloader set up and leaves the graphics card alone. AMD cards since about 2013 and the newest Intel
  ones always work this way, as their drivers need more firmware than the rest of the image weighs.

Nothing on the computer's own disks is changed. Heme only writes to a partition named `HEME-DATA`. If it finds none
it says so and keeps nothing.

`off` in Heme, or the power button, saves and switches the machine off.

## Keep it

Leaving the stick in is a fine way to keep it: your files are on it, and it moves to another PC with you.

To put Heme on the computer's own disk, start from the stick and say or type "install heme" (or choose it in the first steps;
"installer Heme", "Heme installieren", "instalar Heme" and "ثبت هيم" work too). Heme lists the disks by
what a person knows of them: their size, their maker, and what seems to be on them, such as Windows. The stick it runs
from is never offered, nor a disk that is read-only, in use, or too small (it needs about 800 MB). It says what will be lost,
and asks for a yes at this computer, by key or by touch: once for an empty disk, twice for one that holds anything. A
spoken yes, a model or another device can't give it.

Then it writes the whole disk: a new table with a mark of its own, HEME-BOOT with both places for updates, HEME-DATA
over the rest of the disk, and the bootloader for UEFI and for BIOS (on disks with sectors of 4096 bytes, UEFI only).
It reads everything back, carries over your things and your Wi-Fi, and says to take the stick out. A cut of power in the
middle leaves a disk with no table at all, which can be installed again, and the stick as it was.

**It erases the whole disk.** Installing beside another system is not offered: that would need free room on the disk
that is already there, and Heme never shrinks or moves a partition. Only PCs have the installer; on a Pi, the card is
the disk.

**Which disk is yours.** Heme takes HEME-BOOT and HEME-DATA from one disk only: the one whose mark (the 4 bytes at 440
in its table) `heme.disk=` in `limine.conf` names. HEME-DATA comes only from the disk of HEME-BOOT. An installed disk
has a random mark of its own, so with the stick, or a stranger's stick, still in, it uses its own files and nothing of
theirs. Every copy of the stick image has the same mark, `48454d45`: with two such sticks in at the start, Heme takes
neither and asks, in plain words, for the one that isn't yours to be taken out, and waits. It waits 3 seconds for a
second stick to come up; one that comes up later is not seen. A Pi card has no mark and is found by its names, with
the same question when two cards or sticks have them. A tool that rewrites the mark of an installed disk makes Heme
find no files there; they are still on the disk, and putting the mark back in `limine.conf` finds them again.

**Drivers.** Linux loads the drivers in `extra-pc.sqfs` as part of itself, so they count only when they are the very
file this image was built with: its SHA-256 is inside the first image. The file is copied into memory and checked
there, so a disk can't hand over something else the second time it is read; that costs about 50 MB of memory.
Alpine's kernels sign their modules but load unsigned ones too unless told not to (`CONFIG_MODULE_SIG_FORCE` is not
set), so the PC and ARM images start with `module.sig_enforce=1`, and updates keep it. The Pi's kernel has no module
signing, so on a Pi only the file's hash protects the drivers.

## Settings

Plain text files with no ending, in the folder `heme` on `HEME-BOOT`, or on `HEME-DATA`, which goes first. They are read at start.

| File | Holds |
| --- | --- |
| `wifi` | the network's name on the first line and its password on the second; an empty line and another pair for each further one. Not needed: say "wifi" in Heme and choose yours there |
| `country` | two letters, such as `DE`: the Wi-Fi rules where you are |
| `layout` | `us`, `uk`, `de`, `fr`, `es` or `dvorak`. Accents that wait for a letter come out alone |
| `zone` | hours east of UTC: `+4`, `-3:30`. Summer time is not known |
| `name` | what this device is called |
| `scale` | size of the letters: 1, 2, 3 … |
| `turn` | 0, 90, 180 or 270, when the picture is not the right way up |
| `hub` | `HOST:PORT` of your own hub |
| `circle` | an invitation, to join your other devices. A device inside says yes once it shows the same six digits as this machine. A machine that already holds things, or is in another circle, asks first. Remove the file afterwards |
| `lock` | `password`: the ledger is sealed with a password, asked at every start. It needs a keyboard |
| `updates` | an address where Heme may look for a new version, once a day. On a PC only, for now |

Without `lock` the ledger on the stick can be read by whoever has it. With it, Heme asks for a new password twice at the next
start and seals the ledger with it (Argon2id and ChaCha20-Poly1305); Esc doesn't get around it: to have no password, remove the file `lock`. A forgotten password can't
be got around: Esc at the question sets the locked ledger aside on the stick and starts anew, and your circle gives everything
back. A TPM isn't used yet. Run as a program on a Linux you already have, Heme keeps a key file beside the ledger instead,
see [sealed at rest](DESIGN.md#sealed-at-rest).

With `updates`, a new version that is signed with the key in this one is asked about at the next start: Enter takes it, Esc
doesn't. It goes into a second place on HEME-BOOT, starts directly, and becomes the one that starts only once it has started
well. If it doesn't, the machine starts the one from before again, with your things as they were. "Heme from before" in the
boot menu (a key right after switching on) starts the version that an update replaced. The request carries no name and no
version. A machine that won't hand over directly (kexec) stays as it is and says so. Images built from this repository
have no key, so they take no updates.

**Wi-Fi.** Type or say "wifi" (or press "connect to wifi" on the first screen): Heme lists the networks near you with their
strength, asks for the password of the one you choose, and remembers it. "forget this network" makes it leave one. The
password is kept beside the ledger in a file only Heme reads, sealed with your password when `lock` is set; it is never in
the ledger, which your other devices get. Networks that ask for a name as well as a password (at work, at a university)
can't be joined yet.

**The screen's light, sleep, a USB stick.** "brighter" and "darker", or the laptop's keys for it, change the light of the
screen where the computer lets Linux do that. "sleep", its key or closing the lid puts the computer to sleep after saving
everything; some old computers don't wake from it, and then nothing is lost. A USB stick appears when it is put in: "show
the stick" lists what is on it and opens texts, "keep" copies one into Heme, "take the stick out" lets it go. Heme only
reads a stick (FAT or exFAT), so it can't copy onto one yet, and it can't show pictures from one yet.

**Sound.** Reminders ring, and calls and a voice from your other devices are heard, through the computer's own
speakers, a USB headset or a screen's speakers, in that order: USB first, then the computer's own, then HDMI. "louder",
"quieter", "mute" and "sound on", the volume keys of a laptop and the buttons under the answer change it, and the
volume is kept. A microphone is used in calls. The drivers are those for the HDA of most PCs since about 2005, older
PCI cards, USB sound, AMD's built-in microphones, and the Pi's headphone jack. Newer Intel laptops play through their
speakers, but their built-in microphone stays silent, since its sound processor needs firmware the image doesn't carry;
a USB headset works there. None of this has been tried on a real computer yet.

A Wi-Fi password in the file `wifi` and the invitation are readable by anyone who has the stick. Whoever has the invitation can ask to join
your circle, and gets in only when somebody says yes at one of your devices after comparing six digits ([the keys](KEYS.md)). A cable needs no settings: the address comes by DHCP.
Heme contacts nobody by itself, with one exception: a machine whose clock is plainly wrong, such as a Pi, asks
`pool.ntp.org` for the time, because secure pages can't be checked without it.

## With a finger

Tap the bottom of the screen and a keyboard opens; its `hide` key closes it. `shift`, `ctrl` and `alt` hold for the next key.
Pressing a key on a real keyboard closes it too.

## On a Linux you already have

Copy `heme-init-x64` or `heme-init-arm64` to the machine, go to a text console (Ctrl+Alt+F3) and start it there. It needs
to open the screen and the input devices: be root, or in the groups `video` and `input`. No other program may be using
the screen on that console. Files go to `~/.heme`, the same place as the terminal version, so don't run both at once. The web
needs `curl`. `heme-init --help` lists the options.

## On an Android phone

Heme can't replace Android on a phone by itself: every phone needs its own kernel. The project that makes them is
[Nura](https://nura.eco), called postmarketOS until September 2026. **Nobody has tried Heme on a phone this way yet**; what
follows is an outline, and it needs three things to be true:

1. The **bootloader can be unlocked**. Many makers and most operators don't allow it. Unlocking erases the phone.
2. The **model is supported**: see [their device list](https://wiki.nura.eco/wiki/Devices), and choose one whose display and touchscreen
   work with a mainline kernel.
3. You can live without what doesn't work on that model. Heme itself has no calls, camera or mobile data.

Then, on a Linux computer with [pmbootstrap](https://docs.nura.eco/pmbootstrap/main/usage.html):

1. `pmbootstrap init`: choose your model, and as interface `console` or `none`. If it asks about systemd, say no: the service below is for OpenRC.
2. `pmbootstrap install`, then with the phone in its flashing mode `pmbootstrap flasher flash_rootfs` and
   `pmbootstrap flasher flash_kernel`. Your model's page may say otherwise; it goes first.
3. Start the phone, connect it by USB and log in over SSH as their guide says. Join your Wi-Fi with their tools and `apk add curl`.
4. From the computer, copy `out/heme-init-arm64` and [`linux/openrc/heme`](../linux/openrc/heme) to the phone with `scp`. On the phone, as root:

   ```
   install -m 755 heme-init-arm64 /usr/local/bin/heme-init
   install -m 755 heme /etc/init.d/heme
   rc-update add heme default
   rc-service heme start
   ```

Heme then fills the screen at each start, and `off` or the power key switches the phone off. SSH stays as the way back:
`rc-update del heme default` undoes it. The settings files go into `/var/lib/heme`.

A picture that lies on its side wants a `turn` file; letters that are too small or too large want `scale`. If the screen
stays black, stop the service and run `HEME_LOG=1 openvt -c 7 -s -w -- heme-init` to see what it says.

## What was tested, and where

Everything here ran in QEMU, driven by `tools/linux_vm_test.py`, and nowhere else.

| | BIOS PC | UEFI PC | ARM64 with UEFI | Pi 3 board | Alpine with OpenRC |
| --- | --- | --- | --- | --- | --- |
| Starts to a picture, typing, pointer | yes | yes | yes | yes | yes, no pointer |
| Touchscreen and keyboard on the screen | yes | yes | yes | no | no |
| Files kept, clean switch off | yes | yes | yes | yes | switch off only |
| Kernel crash, program killed, restarted | yes | yes | yes | yes | no |
| Link frames, HTTPS with a checked certificate | yes | yes | yes | yes | no |
| Installed from the stick onto an empty disk and over Windows, then started from it | yes | yes | no | no | no |
| A reminder rings through Intel HDA (into a file), volume and mute, a microphone opened | no | yes | no | no | no |

The link and HTTPS were tried with test frames and addresses named at boot, not by the kernel. One virtual PC also
joined a circle from the `circle` file, and its first two frames reached a hub; syncing files with a second device was not tried.

A tall phone-sized screen and a panel built in sideways were tried on the virtual PC. On the Pi board QEMU loads the kernel
itself, so the Pi's own start files, `config.txt` and the HDMI driver have not run. The installer wrote only image files that QEMU showed as disks, one of them slowed down
so that the power could be cut in the middle. Never run at all: the installer on a real disk, Wi-Fi (only
the settings file was checked), touchpads, 32-bit UEFI, the Pi 4 and 5, real graphics cards, real phones.
