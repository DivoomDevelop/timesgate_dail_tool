# TimesGate Watchface Editor

Create and edit five-screen watchfaces for Divoom TimesGate devices using bundled offline templates and device fonts. The current release supports select TimesGate models. Support for the full TimesGate lineup is planned.

## Download

Choose the installer for your computer from [GitHub Releases](https://github.com/DivoomDevelop/timesgate_dail_tool/releases).

| Platform | Installer filename suffix |
| --- | --- |
| Windows x64 | `win-x64-setup.exe` |
| macOS (Apple silicon) | `mac-arm64.dmg` |
| macOS Intel | `mac-x64.dmg` |

The Windows test installer is unsigned. The macOS test builds use ad hoc signing and have no Apple notarization. Each release includes `SHA256SUMS.txt` for verifying downloads.

## Local development

Use Node.js 24.

```sh
npm ci
npm test
npm run desktop:start
```

On Windows, run `npm run desktop:make:win` to build the x64 installer. On macOS, run `npm run desktop:make:mac` to build a DMG for your Mac’s architecture. The build outputs go to `out-desktop/`.

To publish a test release, update the version in `package.json` and `package-lock.json`, then run the **Desktop test release** workflow from the default branch. After all three builds pass verification, the workflow uploads the installers and checksum file to a single prerelease.
