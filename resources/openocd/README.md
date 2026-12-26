# Bundled OpenOCD runtime

This directory contains the OpenOCD runtime archives used by OpenOCD Live Watch.
The runtime integration and packaging approach is based on the open-source
STM32C5 OpenOCD bundle from BakeSheep EmberProbe. The extension extracts the
archive for the current platform into its VS Code global storage on first use.

## Bundled builds

- `linux-x64/openocd-runtime.tar.gz`
- `win32-x64/openocd-runtime.tar.gz`

The archives are patched xPack OpenOCD 0.12.0 builds based on OpenOCD revision
`e5888bda38f4952e2ae92f7dc5b25fc9a2d1c2b3`. The STM32C5 target script and STLDR
flash driver come from the pending upstream STM32C5 work, together with the
compatibility patches and packaging work from BakeSheep EmberProbe. Build
identity, patch hashes, and bundled dependency licenses are stored inside each
archive in `BUILD-INFO.json` and
`distro-info/licenses/`.

The archive also contains OpenOCD's standard interface and target scripts, so
the extension can automatically generate managed configurations for other
STM32 families and other OpenOCD-supported targets in addition to STM32C5.

## Credits

Thanks to [BakeSheep EmberProbe](https://github.com/BakeSheep/EmberProbe-MCU-Flash-Debug)
for its open-source STM32C5 OpenOCD build, compatibility patches, and runtime
packaging reference.

OpenOCD and the generated patched build are distributed under
GPL-2.0-or-later. If you redistribute a modified VSIX publicly, provide the
corresponding OpenOCD source and build patches alongside it as required by the
license. Upstream project: <https://openocd.org/>.

The bundled Linux/Windows archives are byte-identical to EmberProbe 0.9.5. Its
corresponding source archive and patch/build recipes are available at:

- <https://github.com/BakeSheep/EmberProbe-MCU-Flash-Debug/releases/download/v0.9.5/emberprobe-openocd-source.tar.gz>
- <https://github.com/BakeSheep/EmberProbe-MCU-Flash-Debug/tree/master/native/openocd>

See the repository-level `THIRD_PARTY_NOTICES.md` for archive hashes,
third-party licenses, and redistribution requirements.

## Replacing the bundled OpenOCD version

1. Replace the archive under `resources/openocd/<platform>-<arch>/openocd-runtime.tar.gz`.
   The extension hashes the archive and extracts it into a new versioned folder,
   so an old extracted runtime is not reused by mistake.
2. For an external runtime without repackaging the extension, set both:
   - `openocdLiveWatch.managedOpenOcd.executable`
   - `openocdLiveWatch.managedOpenOcd.scriptsRoot`

   Explicit settings have higher priority than the bundled runtime.
