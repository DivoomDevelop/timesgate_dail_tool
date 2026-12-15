# TimesGate Watchface Editor

Create and edit five-screen watchfaces for Divoom TimesGate devices using bundled offline templates and device fonts. The current release supports select TimesGate models. Support for the full TimesGate lineup is planned.

## Downloads

Choose a build of TimesGate Watchface Editor 0.1.3 (prerelease).

| Platform | Download |
| --- | --- |
| Windows x64 | [Download Windows installer (.exe)](https://github.com/DivoomDevelop/timesgate_dail_tool/releases/download/desktop-test-v0.1.3/TimesGate-Watchface-Editor-0.1.3-win-x64-setup.exe) |
| Windows x64 | [Download Windows portable app (.exe)](https://github.com/DivoomDevelop/timesgate_dail_tool/releases/download/desktop-test-v0.1.3/TimesGate-Watchface-Editor-0.1.3-win-x64-portable.exe) |
| macOS (Apple silicon) | [Download macOS Apple silicon installer (.dmg)](https://github.com/DivoomDevelop/timesgate_dail_tool/releases/download/desktop-test-v0.1.3/TimesGate-Watchface-Editor-0.1.3-mac-arm64.dmg) |
| macOS (Intel) | [Download macOS Intel installer (.dmg)](https://github.com/DivoomDevelop/timesgate_dail_tool/releases/download/desktop-test-v0.1.3/TimesGate-Watchface-Editor-0.1.3-mac-x64.dmg) |

The Windows installer and portable app are unsigned. The macOS test builds use ad hoc signing and have no Apple notarization.

[Release notes and all downloads](https://github.com/DivoomDevelop/timesgate_dail_tool/releases/tag/desktop-test-v0.1.3) · [SHA-256 checksums](https://github.com/DivoomDevelop/timesgate_dail_tool/releases/download/desktop-test-v0.1.3/SHA256SUMS.txt)

## Local development

Use Node.js 24.

```sh
npm ci
npm test
npm run desktop:start
```

On Windows, run `npm run desktop:make:win` to build the x64 installer or `npm run desktop:make:win:all` to build both the installer and portable app. On macOS, run `npm run desktop:make:mac` to build a DMG for your Mac’s architecture. The build outputs go to `out-desktop/`.

To publish a test release, update the version in `package.json` and `package-lock.json`, then run the **Desktop test release** workflow from the default branch. After verification on all three platforms, the workflow uploads all four builds and a checksum file to a single prerelease.
