# TimesGate 表盘编辑器

Divoom TimesGate Anyka 五屏表盘编辑器，内置离线模板和设备字体。

## 下载安装包

打开 [GitHub Releases](https://github.com/DivoomDevelop/timesgate_dail_tool/releases)，按电脑选择安装文件。

| 平台 | 安装文件后缀 |
| --- | --- |
| Windows x64 | `win-x64-setup.exe` |
| macOS Apple 芯片 | `mac-arm64.dmg` |
| macOS Intel | `mac-x64.dmg` |

测试版 Windows 安装包未签名，macOS 安装包使用临时签名，未经 Apple 公证。每个版本随附 `SHA256SUMS.txt`。

## 本地开发

使用 Node.js 24。

```sh
npm ci
npm test
npm run desktop:start
```

用 `npm run desktop:make:win` 构建 Windows x64 安装包，或在 macOS 上运行 `npm run desktop:make:mac` 构建当前架构的 DMG。产物位于 `out-desktop/`。

发布测试版时，更新 `package.json` 和 `package-lock.json` 的版本号，再从默认分支运行 GitHub Actions 中的 **Desktop test release**。三个平台的打包验证通过后，工作流会将安装包和校验文件上传到同一个预发行版本。
