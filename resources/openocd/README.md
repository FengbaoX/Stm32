# Bundled STM32C5 OpenOCD runtime

This directory contains the OpenOCD runtime archives used by OpenOCD Live Watch.
The extension extracts the archive for the current platform into its VS Code
global storage on first use, so EmberProbe does not need to be installed.

## Bundled builds

- `linux-x64/openocd-runtime.tar.gz`
- `win32-x64/openocd-runtime.tar.gz`

The archives are patched xPack OpenOCD 0.12.0 builds based on OpenOCD revision
`e5888bda38f4952e2ae92f7dc5b25fc9a2d1c2b3`. The STM32C5 target script and STLDR
flash driver come from the pending upstream STM32C5 work, together with the
EmberProbe compatibility patches. Build identity, patch hashes, and bundled
dependency licenses are stored inside each archive in `BUILD-INFO.json` and
`distro-info/licenses/`.

OpenOCD and the generated patched build are distributed under
GPL-2.0-or-later. If you redistribute a modified VSIX publicly, provide the
corresponding OpenOCD source and build patches alongside it as required by the
license. Upstream project: <https://openocd.org/>.

## Replacing the bundled OpenOCD version

1. Replace the archive under `resources/openocd/<platform>-<arch>/openocd-runtime.tar.gz`.
   The extension hashes the archive and extracts it into a new versioned folder,
   so an old extracted runtime is not reused by mistake.
2. For an external runtime without repackaging the extension, set both:
   - `openocdLiveWatch.managedOpenOcd.executable`
   - `openocdLiveWatch.managedOpenOcd.scriptsRoot`

   Explicit settings have higher priority than the bundled runtime.
