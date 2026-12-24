# Putting Heme on an old computer

**Not yet tried on a real computer.** Everything here was tested in virtual machines only.
Before you start, copy everything you want to keep from the computer to somewhere else, and check that you can open the copy.

## Will it work?

| Computer | |
| --- | --- |
| PC that came with Windows 8, 10 or 11 (about 2012 and later) | Yes, most of them |
| Intel Mac (2006 to 2020) | Should start from a stick; see the notes for Macs |
| Mac with an M1 or later chip (Apple Silicon) | No. It can't start other systems this way |
| Older PC with a BIOS and no UEFI | No. It needs the Linux-based version of Heme |
| Some small tablets from 2012 to 2015, and the first Intel Macs | No. Their processor is 64-bit but their firmware is 32-bit, and it can't start a 64-bit program |

To check a PC with Windows: press Windows+R, type `msinfo32`, press Enter. "BIOS Mode" must say **UEFI**, and
"System Type" should say **x64-based PC**. (A 32-bit tablet says "x86-based PC".)

Heme uses the computer's built-in drivers. Wi-Fi usually does not work that way; a network cable often does.

## 1. Make the stick

Write `heme.img` to a USB stick of any size with a tool such as balenaEtcher or Rufus ("DD image" mode).
This erases the stick.

There is no release yet, so nobody offers `heme.img` for download: it is `out/heme.img`, which `tools/build-all.sh` makes on a
Linux computer with Docker, or a copy from somebody who built it and whom you trust.

## 2. Start from it

### Windows PC

1. If the disk is locked with BitLocker, find its recovery key first (account.microsoft.com/devices/recoverykey).
   Turning Secure Boot off, or changing the start list, can make Windows ask for it.
2. In Windows, hold Shift and click **Shut down**. This closes Windows fully, so that nothing on the disk is left half open.
3. Switch on and press the key for the computer's setup, often F2, Del or Esc. Turn **Secure Boot** off, save and leave.
4. Put the stick in, switch on, and press the key for the start menu, often F12, F11, F9 or Esc. Choose the USB stick with "UEFI" in its name.

### Intel Mac

1. Only for a Mac with a T2 chip (2018 to 2020): start while holding Command+R, open **Startup Security Utility**, choose
   **No Security** and **Allow booting from external media**.
2. Put the stick in, switch on and hold the **Option** key at once. Choose the disk called **EFI Boot**.

## 3. Try it

Heme now runs from the stick, and what you make is kept on the stick. The computer's own disk is not touched.
Stay here for as long as you like. If the screen, the keyboard or the mouse don't work, stop: installing won't change that.

What you make is not sealed on the stick or the disk yet: whoever has them can read it, the secret of your circle too. The
Linux-based version can seal it with a password ([INSTALL-LINUX](INSTALL-LINUX.md#settings)).

This version doesn't update itself yet. A new one is a new stick, or the new files copied over `\EFI\heme` by hand; keep
the old ones beside them to go back.

## 4. Put it on the computer

Start from the stick again and press **F12** or **Insert** within two seconds after Heme appears. On a Mac, hold Fn as well.
If the key is hard to hit, put an empty file called `heme-install` on the stick. Setup then opens at every start.

### Beside what is there (recommended)

Choose **1**. Heme goes into its own folder, `\EFI\heme`, on the small start partition that the computer already has, and into the
computer's start list. Nothing is formatted or deleted. You choose which system starts by itself:

- **Heme**: to get into Windows, use the start menu key from step 2.
- **What starts now**: to get into Heme, use the start menu key and choose Heme.

It needs about 20 MB of free room there. If there isn't enough, setup says so and changes nothing.

On a Mac this may not be enough: many Macs only show disks they know, not Heme's line in the start list. If Heme doesn't
appear, choose **Remove** and go on using the stick.

**To take it away again:** open setup, choose **2** and type `REMOVE`. The folder, what you made in Heme on that disk, and the line
in the start list are gone. Everything else is as before.

### Use the whole disk

Choose **3** only for a computer you want to give to Heme. **It erases the disk: the system, the programs and all files. There is no way back.**

Setup lists the disks inside the computer with their size, name and partitions. The stick and other USB disks are never in the list.
Read it, type `ERASE`, press Enter, then type the number of the disk. Anything else changes nothing.

Heme uses at most 2 GB and leaves the rest of the disk empty. Old files there can no longer be opened in the normal way, but this is
not a secure wipe: before giving a disk away, use a tool made for that.

On a T2 Mac, erasing the disk also removes macOS and its recovery system. You then need internet recovery (Option+Command+R) to get macOS back.

## If something goes wrong

- **The computer starts the old system, not Heme.** Use the start menu key. Some computers forget new lines in the start list; there, start from the stick.
- **Windows asks for a BitLocker key.** Type the recovery key once.
- **You want Windows first again.** Open setup from the stick, choose 1 again and then "What starts now", or change the order in the computer's own setup.
- **The keyboard does nothing in setup.** Try another USB port, or a keyboard with a cable.
