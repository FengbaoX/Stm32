# Third-Party Notices

This repository contains original project code licensed under the MIT License
(see `LICENSE`) together with third-party components under their own licenses.
The MIT License does not replace or override those third-party licenses.

## SEGGER RTT

- Location: `RTT/`
- Copyright: SEGGER Microcontroller GmbH
- License: the SEGGER RTT license in `RTT/LICENSE.md`
- Files are redistributed as part of the RTT target-side package.

Keep `RTT/LICENSE.md` and the SEGGER copyright notices when copying or
redistributing these files.

## OpenOCD runtime

- Locations:
  - `resources/openocd/linux-x64/openocd-runtime.tar.gz`
  - `resources/openocd/win32-x64/openocd-runtime.tar.gz`
- License: GPL-2.0-or-later, together with the licenses of bundled libraries
  and scripts recorded inside each archive under `distro-info/licenses/`.
- Upstream OpenOCD revision: `e5888bda38f4952e2ae92f7dc5b25fc9a2d1c2b3`
- xPack revision: `10eb7ea34d422bc3405d1b322952ef4a68c84cc4`
- Build identity and patch hashes: `BUILD-INFO.json` inside each archive.
- Archive SHA-256:
  - Linux x64: `7a2780a298091c4c15c84fcd1e93a4cb67557fca33e14fc322059a80c8da54a9`
  - Windows x64: `f5cb8d551c721bdca2ee46142b50601f72876a182245dfeee9c704da321c18bc`

These archives are byte-identical to the OpenOCD runtime archives distributed
with EmberProbe 0.9.5. The corresponding source archive is published beside
the EmberProbe 0.9.5 release:

- <https://github.com/BakeSheep/EmberProbe-MCU-Flash-Debug/releases/download/v0.9.5/emberprobe-openocd-source.tar.gz>
- <https://github.com/BakeSheep/EmberProbe-MCU-Flash-Debug/tree/master/native/openocd>
- <https://github.com/openocd-org/openocd>

The source archive contains the OpenOCD/submodule sources, dependency source
inputs, patches, and build recipes used to produce these binaries. When
redistributing a modified VSIX or modified OpenOCD binary, retain the GPL
notice and provide the corresponding source or a written source offer.

The OpenOCD GPL text and the other bundled component license texts remain
inside both runtime archives under `distro-info/licenses/`.

## STM32C5 flash loaders

The OpenOCD archives contain the STM32C5 `.xldr` flash loaders from the
STMicroelectronics `stm32c5xx-dfp` package (tag 2.1.0, commit
`a5f65bc64535cfa723e9d25f58d7ce23d0937aed`). They are distributed under the
BSD-3-Clause License; the license text is included in each archive as
`openocd/scripts/flash_loaders/stm32c5/LICENSE.html`.

## No warranty

Third-party components are provided under their respective licenses and
warranty disclaimers. See the license files retained in the repository and in
the runtime archives for the complete terms.
