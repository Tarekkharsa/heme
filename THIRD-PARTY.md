# Third-party notices

Heme itself is under the MIT License (`LICENSE`). This file says what in it, or in what is built from it, came from
somewhere else, under which licence, and what that licence asks of whoever hands a copy on. The licence texts follow
below, in `licenses/` and, for the Linux images, in `linux/NOTICE.md`.

**Whoever hands out a built copy** (the page, the APK, the Windows program, the Apple app, an image, the hub's
container) hands this file and `licenses/` out with it, beside the file or inside the archive. `about` in every
copy names the works below and their licences.

## In every copy of Heme

Everything here is inside the kernel, so it is in the page, the APK, the Windows and Apple programs, the terminal
programs, the UEFI image, the Linux images and the hub's page.

| What | From | Licence | It asks |
| --- | --- | --- | --- |
| Letters: OpenMono Kinky and Condensed, as outlines in `core/look_data.blood` | github.com/anomalyco/openmono, built on Iosevka | SIL OFL 1.1 | its notice and licence with each copy; not sold alone; no reserved name on a changed font. Text: `licenses/OpenMono-OFL.txt` |
| Letters: Anton, as outlines in `core/look_data.blood` | github.com/googlefonts/AntonFont | SIL OFL 1.1 | the same. Text: `licenses/Anton-OFL.txt` |
| Letters: pictures and outlines from DejaVu Sans Mono (`core/font.blood`, `core/font_lines.blood`) | dejavu-fonts.github.io | Bitstream Vera licence, DejaVu changes public domain | its notice with each copy; a changed font may not be called "Bitstream" or "Vera". Text below |
| Letters: outlines from Noto Sans Mono, Hebrew, Arabic, Thai, Noto Emoji (`core/font_lines.blood`), and Noto Sans CJK in `fonts/*.pack` | github.com/notofonts, github.com/googlefonts | SIL OFL 1.1, Reserved Font Name "Source" for CJK | as for OpenMono. Text below |
| Unicode data: `core/font_tables.blood`, cases in `core/writing_tests.blood` | unicode.org, UCD | Unicode License v3 | its notice with the copies or in their documentation. Text below |
| Parts of Blood's standard library, compiled in | github.com/anomalyco/blood | MIT, (c) 2026 Anomaly | its notice with copies. The MIT text is the same as `LICENSE` with that name |
| The look: near-black ground, one red, stamps, underlined names | the Blood website, whose source is in `site/` of the Blood repository | MIT, (c) 2026 Anomaly | nothing is copied from it but the manner: no code, no pictures, no logo. Heme's drop and cell are drawn in Heme's own code |
| Rules for prayer times, the calendar, units | public formulas | not protected | — |

## Only in some copies

| Copy | What else is inside | Licence |
| --- | --- | --- |
| Linux images (`heme-linux-pc.img`, `heme-linux-arm64.img`) | Linux, firmware, BusyBox, musl, curl, OpenSSL, Limine and more, as Alpine built them | each its own, listed with source offer in `linux/NOTICE.md`, which goes into the image. The GPL parts ask for their source to go with the image, or a written offer |
| Terminal programs, UEFI image, Windows, Android, Apple | nothing else: no C library is linked in. Windows, Android and Apple programs call the system's own libraries | — |
| Linux desktop session (`tools/build-session.sh`) | links wlroots, Wayland, xkbcommon, pixman, libdrm, xcb from the system | MIT and alike; they stay on the system and are not handed out with Heme |
| The hub (`out/heme-hub`) and its container (`hub-cloud/own`) | the GNU C Library of the build image, linked in statically by `tools/build-hub.sh` | LGPL-2.1-or-later. It asks that whoever hands out the hub also offers glibc's source and lets the receiver link the hub again with another glibc: Heme's source and `tools/build-hub.sh` do that, glibc's source is Ubuntu's `glibc` package of the build image. Linking with musl instead would end this |
| The website (`site/`) | the letters OpenMono Kinky and Anton as web fonts, with fewer signs and under names of their own, "Heme Text" and "Heme Head" | SIL OFL 1.1; the site hands out this file and `licenses/` |
| The hub on Cloudflare (`hub-cloud/`) | the worker is Heme's; `wrangler` is a tool to put it there, not shipped | wrangler: MIT OR Apache-2.0 |

## Fetched on a person's behalf, never handed out by Heme

`heme-companion setup` downloads these only when the person says yes, from their own makers, and checks each file
against a SHA-256 kept in `companion/lib/setup.js` (Kokoro's libraries: against `companion/kokoro/package-lock.json`).
The `meaning` job's files (the two rows about it) are fetched the same way by the page and the Android app, and the
page's own ears and the `brain` job's files (the last four rows) by the page.

| What | From | Licence |
| --- | --- | --- |
| Hex, speech to text, and the speech model it fetches itself | github.com/anomalyco/hex | Hex: MIT. Its model: see Hex |
| llama.cpp, the engine of the small AI | github.com/ggml-org/llama.cpp | MIT |
| Gemma 4 E2B or E4B, the small AI | huggingface.co/google | Apache-2.0 |
| Kokoro-82M, the voice | huggingface.co/onnx-community | Apache-2.0 |
| kokoro-js, Transformers.js, ONNX Runtime and their libraries | npmjs.org | Apache-2.0, MIT and others; the `phonemizer` library inside contains eSpeak NG, which is GPL-3.0-or-later. Fine for a person's own use; whoever hands out a bundle of it must follow the GPL |
| Claude, through the person's own Claude Code | Anthropic | the person's own terms with Anthropic. Heme ships nothing of it |
| multilingual-e5-small (`model_qint8_avx512_vnni.onnx`, `tokenizer.json`), which the page and Android fetch for the `meaning` job after the person's yes, checked against the SHA-256 in `body/web/meaning.js` | huggingface.co/intfloat | MIT |
| ONNX Runtime Web 1.31.1 (`ort.wasm.bundle.min.mjs`, `ort-wasm-simd-threaded.wasm`), the same way | cdn.jsdelivr.net, npm `onnxruntime-web` | MIT |
| Cohere Transcribe 2 Nano as ONNX (the two halves of the model with their data, 4-bit, and `tokenizer.json`), which the page fetches for its own ears after the person's yes, checked against the SHA-256 in `body/web/ears.js` | huggingface.co/onnx-community, made from huggingface.co/CohereLabs/cohere-transcribe-2.0-nano | Apache-2.0 |
| ONNX Runtime Web 1.31.1 (`ort.webgpu.bundle.min.mjs`, `ort-wasm-simd-threaded.asyncify.wasm`), the same way | cdn.jsdelivr.net, npm `onnxruntime-web` | MIT |
| Gemma 4 E2B (`gemma-4-E2B_q4_0-it.gguf`), which the page fetches for the `brain` job after the person's yes, each piece checked against the SHA-256 in `body/web/brain.js` | huggingface.co/google | Apache-2.0 |
| wllama 4.1.0 (`index.min.js`, `wllama.wasm`), llama.cpp built for the web, the same way | cdn.jsdelivr.net, npm `@wllama/wllama`; llama.cpp from github.com/ggml-org/llama.cpp | MIT, both |

## Only for building and testing

The build image (`Dockerfile`, Ubuntu with Clang, QEMU, wabt; Blood, pinned by SHA-256), the image for the Linux
images (`linux/Dockerfile`, Alpine, pinned by digest), the Windows headers of MinGW-w64, the Android SDK, Xcode,
Python for Windows in `tools/windows_test.Dockerfile`, and Node. They make Heme but are not part of what is handed out,
except the Alpine packages listed in `linux/NOTICE.md`.

`tools/ears_files.mjs` fetches five voices from huggingface.co/rhasspy/piper-voices (each under the licence its own card
names) to say the sentences that `tools/ears_web_test.mjs real` gives to the page's ears. The sounds of those sentences
were written down with eSpeak NG (GPL-3.0-or-later) and are kept in that file as text. Neither is handed out.

## Licence texts

- `core/font.blood` holds glyph pictures, and `core/font_lines.blood` outlines, made from DejaVu Sans Mono. Its licence:

    Format: https://www.debian.org/doc/packaging-manuals/copyright-format/1.0/
    Upstream-Name: DejaVu fonts
    Upstream-Author: Stepan Roh <src@users.sourceforge.net> (original author),
                      see /usr/share/doc/fonts-dejavu-core/AUTHORS for full list
    Source: https://dejavu-fonts.github.io/
    
    Files: *
    Copyright: Copyright (c) 2003 by Bitstream, Inc. All Rights Reserved. 
     Bitstream Vera is a trademark of Bitstream, Inc.
     DejaVu changes are in public domain.
    License: bitstream-vera
     Permission is hereby granted, free of charge, to any person obtaining a copy
     of the fonts accompanying this license ("Fonts") and associated
     documentation files (the "Font Software"), to reproduce and distribute the
     Font Software, including without limitation the rights to use, copy, merge,
     publish, distribute, and/or sell copies of the Font Software, and to permit
     persons to whom the Font Software is furnished to do so, subject to the
     following conditions:
     .
     The above copyright and trademark notices and this permission notice shall
     be included in all copies of one or more of the Font Software typefaces.
     .
     The Font Software may be modified, altered, or added to, and in particular
     the designs of glyphs or characters in the Fonts may be modified and
     additional glyphs or characters may be added to the Fonts, only if the fonts
     are renamed to names not containing either the words "Bitstream" or the word
     "Vera".
     .
     This License becomes null and void to the extent applicable to Fonts or Font
     Software that has been modified and is distributed under the "Bitstream
     Vera" names.
     .
     The Font Software may be sold as part of a larger software package but no
     copy of one or more of the Font Software typefaces may be sold by itself.
     .
     THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS
     OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF MERCHANTABILITY,
     FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT OF COPYRIGHT, PATENT,
     TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL BITSTREAM OR THE GNOME
     FOUNDATION BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, INCLUDING
     ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL DAMAGES,
     WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF
     THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM OTHER DEALINGS IN THE
     FONT SOFTWARE.
     .
     Except as contained in this notice, the names of Gnome, the Gnome
     Foundation, and Bitstream Inc., shall not be used in advertising or
     otherwise to promote the sale, use or other dealings in this Font Software
     without prior written authorization from the Gnome Foundation or Bitstream
     Inc., respectively. For further information, contact: fonts at gnome dot
     org.
    
    Files: debian/*
    Copyright: (C) 2005-2006 Peter Cernak <pce@users.sourceforge.net> 
               (C) 2006-2011 Davide Viti <zinosat@tiscali.it>
               (C) 2011-2013 Christian Perrier <bubulle@debian.org>
               (C) 2013 Fabian Greffrath <fabian+debian@greffrath.com>
    License: GPL-2+
     This program is free software; you can redistribute it
     and/or modify it under the terms of the GNU General Public
     License as published by the Free Software Foundation; either
     version 2 of the License, or (at your option) any later
     version.
     .
     This program is distributed in the hope that it will be
     useful, but WITHOUT ANY WARRANTY; without even the implied
     warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR
     PURPOSE.  See the GNU General Public License for more
     details.
     .
     You should have received a copy of the GNU General Public
     License along with this package; if not, write to the Free
     Software Foundation, Inc., 51 Franklin St, Fifth Floor,
     Boston, MA  02110-1301 USA
     .
     On Debian systems, the full text of the GNU General Public
     License version 2 can be found in the file
     /usr/share/common-licenses/GPL-2'.

- Built programs contain parts of the Blood standard library (MIT, Copyright (c) 2026 Anomaly).

- `core/font_lines.blood` also holds outlines made from Noto Sans Mono, Noto Sans Hebrew, Noto Sans Arabic and Noto Sans Thai
  (Copyright 2010, 2012-2020 Google Inc. and Google LLC) and Noto Emoji (Copyright 2013 Google LLC).
  `fonts/japanese.pack`, and other packs that `tools/genfont.py` makes from Noto Sans CJK, hold outlines made from that font
  (Copyright 2014-2021 Adobe, with Reserved Font Name 'Source'). These outlines are modified versions of the
  fonts: they stay under the SIL Open Font License, and may not be sold by themselves. The licence:

    SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007

    PREAMBLE
    The goals of the Open Font License (OFL) are to stimulate worldwide
    development of collaborative font projects, to support the font creation
    efforts of academic and linguistic communities, and to provide a free and
    open framework in which fonts may be shared and improved in partnership
    with others.

    The OFL allows the licensed fonts to be used, studied, modified and
    redistributed freely as long as they are not sold by themselves. The
    fonts, including any derivative works, can be bundled, embedded,
    redistributed and/or sold with any software provided that any reserved
    names are not used by derivative works. The fonts and derivatives,
    however, cannot be released under any other type of license. The
    requirement for fonts to remain under this license does not apply
    to any document created using the fonts or their derivatives.

    DEFINITIONS
    "Font Software" refers to the set of files released by the Copyright
    Holder(s) under this license and clearly marked as such. This may
    include source files, build scripts and documentation.

    "Reserved Font Name" refers to any names specified as such after the
    copyright statement(s).

    "Original Version" refers to the collection of Font Software components as
    distributed by the Copyright Holder(s).

    "Modified Version" refers to any derivative made by adding to, deleting,
    or substituting -- in part or in whole -- any of the components of the
    Original Version, by changing formats or by porting the Font Software to a
    new environment.

    "Author" refers to any designer, engineer, programmer, technical
    writer or other person who contributed to the Font Software.

    PERMISSION & CONDITIONS
    Permission is hereby granted, free of charge, to any person obtaining
    a copy of the Font Software, to use, study, copy, merge, embed, modify,
    redistribute, and sell modified and unmodified copies of the Font
    Software, subject to the following conditions:

    1) Neither the Font Software nor any of its individual components,
    in Original or Modified Versions, may be sold by itself.

    2) Original or Modified Versions of the Font Software may be bundled,
    redistributed and/or sold with any software, provided that each copy
    contains the above copyright notice and this license. These can be
    included either as stand-alone text files, human-readable headers or
    in the appropriate machine-readable metadata fields within text or
    binary files as long as those fields can be easily viewed by the user.

    3) No Modified Version of the Font Software may use the Reserved Font
    Name(s) unless explicit written permission is granted by the corresponding
    Copyright Holder. This restriction only applies to the primary font name as
    presented to the users.

    4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
    Software shall not be used to promote, endorse or advertise any
    Modified Version, except to acknowledge the contribution(s) of the
    Copyright Holder(s) and the Author(s) or with their explicit written
    permission.

    5) The Font Software, modified or unmodified, in part or in whole,
    must be distributed entirely under this license, and must not be
    distributed under any other license. The requirement for fonts to
    remain under this license does not apply to any document created
    using the Font Software.

    TERMINATION
    This license becomes null and void if any of the above conditions are
    not met.

    DISCLAIMER
    THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
    EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
    MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
    OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
    COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
    INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
    DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
    FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
    OTHER DEALINGS IN THE FONT SOFTWARE.

- `core/font_tables.blood`, and the cases in `core/writing_tests.blood`, are made from the Unicode Character Database. Its licence:

    UNICODE LICENSE V3

    COPYRIGHT AND PERMISSION NOTICE

    Copyright © 1991-2026 Unicode, Inc.

    NOTICE TO USER: Carefully read the following legal agreement. BY
    DOWNLOADING, INSTALLING, COPYING OR OTHERWISE USING DATA FILES, AND/OR
    SOFTWARE, YOU UNEQUIVOCALLY ACCEPT, AND AGREE TO BE BOUND BY, ALL OF THE
    TERMS AND CONDITIONS OF THIS AGREEMENT. IF YOU DO NOT AGREE, DO NOT
    DOWNLOAD, INSTALL, COPY, DISTRIBUTE OR USE THE DATA FILES OR SOFTWARE.

    Permission is hereby granted, free of charge, to any person obtaining a
    copy of data files and any associated documentation (the "Data Files") or
    software and any associated documentation (the "Software") to deal in the
    Data Files or Software without restriction, including without limitation
    the rights to use, copy, modify, merge, publish, distribute, and/or sell
    copies of the Data Files or Software, and to permit persons to whom the
    Data Files or Software are furnished to do so, provided that either (a)
    this copyright and permission notice appear with all copies of the Data
    Files or Software, or (b) this copyright and permission notice appear in
    associated Documentation.

    THE DATA FILES AND SOFTWARE ARE PROVIDED "AS IS", WITHOUT WARRANTY OF ANY
    KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
    MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT OF
    THIRD PARTY RIGHTS.

    IN NO EVENT SHALL THE COPYRIGHT HOLDER OR HOLDERS INCLUDED IN THIS NOTICE
    BE LIABLE FOR ANY CLAIM, OR ANY SPECIAL INDIRECT OR CONSEQUENTIAL DAMAGES,
    OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS,
    WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION,
    ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THE DATA
    FILES OR SOFTWARE.

    Except as contained in this notice, the name of a copyright holder shall
    not be used in advertising or otherwise to promote the sale, use or other
    dealings in these Data Files or Software without prior written
    authorization of the copyright holder.
