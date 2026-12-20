# Tyrano Android

一个轻量的 Android TyranoScript 游戏容器。TyranoScript 引擎和游戏内容仍在 HTML、JavaScript 与 CSS 中运行；Android 端提供 WebView、APK 本地资源加载和沉浸式运行环境。

- **Android 宿主：** Kotlin + Android WebView
- **本地资源：** AndroidX `WebViewAssetLoader`，通过 `https://appassets.androidplatform.net` 加载 APK assets
- **资源准备：** Node.js 下载 NovelGame 资源包、提取 `app.asar` 中的网页文件，并生成游戏元数据和 `texts.xml`
- **存档导入导出：** 管理页通过 `FileBridge` 调用 Android 系统文件选择器读写备份 JSON，浏览器中回退到标准文件输入和下载
- **APK 构建：** Gradle 8.13；GitHub Actions 支持签名构建、Release 发布，以及从已有 Release 重建更新包

## 通过 GitHub Actions 构建

仓库提供两个手动触发的工作流，均可在 **Actions** 页面运行。

### 首次构建或从 NovelGame 下载游戏资源

1. 将仓库推送到 GitHub。
2. 按下文说明配置 Android 签名相关的 Repository Secrets。
3. 打开 **Actions → Build Android APK → Run workflow**。
4. 填写 NovelGame `game_id` 和应用版本 `version`；`release_name` 可选。`application_id` 可以留空，默认使用 `com.eteyondlitle.tyrano.novelgame<game_id>`。
5. 工作流会准备游戏资源、生成 Android assets、构建并验证签名 APK，然后上传 Actions Artifact，并创建 GitHub Release。

### 从已有 Release 重建更新包

当已有版本的 APK 已发布，可使用 **Actions → Build Android APK Update → Run workflow**。填写上次构建的 `base_tag` 和新版本 `version`；`release_name`、`application_id` 可选。可选的 `texts_asset` 用于指定同一 Release 中额外提供的 `texts.xml` 资产名称；不填写时沿用基础 APK 内的翻译文件。

该工作流会从 `base_tag` 对应 Release 下载 APK、提取其中的游戏网页资源和游戏 ID，再使用当前仓库的 Android 宿主代码重新构建签名 APK。它不会重新下载 NovelGame 原始游戏资源包。

### GitHub Actions 必需的 Secrets

两个工作流都需要以下四个 Repository Secrets：

| Secret 名称 | 内容 |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | `.jks` / `.keystore` 文件的 Base64 单行文本 |
| `ANDROID_KEYSTORE_PASSWORD` | keystore 密码 |
| `ANDROID_KEY_ALIAS` | 生成密钥时使用的 alias |
| `ANDROID_KEY_PASSWORD` | alias 对应的 key 密码 |

密钥只应保存在 GitHub Secrets 和你自己的安全备份中，不要提交到仓库。Actions 构建会在 Runner 中临时还原 keystore，构建完成后不将密钥作为构建产物发布。

## 本地准备游戏资源

资源准备需要 **Node.js 22.x** 和 **pnpm 10**。在仓库根目录执行：

```bash
pnpm install --frozen-lockfile
pnpm run prepare:game 14813
pnpm run android:assets
```

`prepare:game` 会依次取得 NovelGame 元数据和资源包下载地址、下载并提取 `app.asar` 中的网页游戏文件、准备 `website/` 内容，并生成 `website/res/texts.xml`。`android:assets` 再将准备好的网页文件复制到 `android/app/src/main/assets/`，并根据游戏图标和标题生成 Android 桌面图标及多语言应用名称。

也可以分阶段运行：

```bash
pnpm run metadata 14813
pnpm run extract:game 14813
pnpm run build:texts 14813
pnpm run android:assets
```

如果已经下载了本地资源包 ZIP，可以将其路径传给完整准备命令：

```bash
pnpm run prepare:game 14813 ./downloads/game.zip
pnpm run android:assets
```

分阶段运行时，也可以在 `metadata` 后将 ZIP 路径传给 `extract:game`：

```bash
pnpm run metadata 14813
pnpm run extract:game 14813 ./downloads/game.zip
pnpm run build:texts 14813
pnpm run android:assets
```

`extract:game` 的 `prepare` 阶段需要先有 `game-metadata.json`，因此不能跳过 `metadata`。`build:texts` 需要先完成游戏文件提取。

**关于上游资源包：** NovelGame 目前通过 `/games/download/win/<id>` 提供包含 `app.asar` 的 ZIP。脚本只把 ZIP 作为输入容器，提取其中的 HTML、JavaScript、CSS、图片、音频等网页游戏资源；不会执行或构建 ZIP 中的桌面程序。`@electron/asar` 仅用于读取 ASAR 归档格式，不需要安装或运行 Electron。

### 常用资源脚本

| 命令 | 用途 |
|---|---|
| `pnpm run prepare:game <game_id> [zip_path]` | 完整执行元数据获取、网页资源准备和翻译文件生成 |
| `pnpm run metadata <game_id>` | 获取游戏资料和资源包下载信息，写入 `game-metadata.json` |
| `pnpm run extract:game <game_id> [zip_path]` | 使用已有元数据提取游戏网页资源并准备 `website/` |
| `pnpm run build:texts <game_id>` | 根据已提取的剧本生成翻译文件 `website/res/texts.xml` |
| `pnpm run android:assets` | 复制网页资源并生成 Android 图标和多语言应用名称 |
| `pnpm run clean` | 清理生成的游戏文件、APK assets、图标、多语言资源和 `dist/` |

## 本地构建 APK

Android 构建环境需要 **JDK 17**、**Android SDK Platform 36**、**Android Build Tools 36.0.0** 和 **Gradle 8.13**。可以使用 Android Studio 打开 `android/`，或在仓库根目录执行以下命令。

先按上一节准备游戏资源：

```bash
pnpm install --frozen-lockfile
pnpm run prepare:game 14813
pnpm run android:assets
```

构建 Debug APK（无需签名密钥）：

```bash
gradle -p android :app:assembleDebug
```

输出位置：

```text
android/app/build/outputs/apk/debug/app-debug.apk
```

本地 Release 构建可通过环境变量提供签名参数；四项签名变量必须同时设置才会启用 Release 签名：

```bash
export ANDROID_KEYSTORE_PATH="$HOME/keys/tyrano-release.jks"
export ANDROID_KEYSTORE_PASSWORD="..."
export ANDROID_KEY_ALIAS="tyrano"
export ANDROID_KEY_PASSWORD="..."
export APP_ID="com.eteyondlitle.tyrano.novelgame14813"
export APP_VERSION="1.0.0"
export VERSION_CODE="1"

gradle -p android :app:assembleRelease
```

Release APK 输出位置为 `android/app/build/outputs/apk/release/app-release.apk`。同一个 `applicationId` 的后续版本必须使用相同的签名密钥，否则通常无法作为已安装应用的更新包。

更详细的 WebView 行为、POST 桥接、存档 FileBridge 和签名密钥配置说明见 [`android/README.md`](android/README.md)。

## 项目结构

```text
.
├── .github/workflows/
│   ├── build.yml                   # 首次准备游戏资源并构建 APK
│   └── rebuild.yml                  # 从已有 Release 提取资源并重建 APK
├── android/
│   ├── app/src/main/java/           # Kotlin WebView 宿主
│   ├── app/src/main/assets/         # 构建时生成的网页资源
│   └── app/build.gradle.kts         # Android 应用构建与签名配置
├── scripts/
│   ├── build.js                     # 元数据、资源包下载、ASAR 提取和文本生成
│   ├── rebuild.js                    # 从已有 Release APK 恢复网页资源
│   ├── package.js                   # 网页资源、图标和本地化应用名称打包
│   ├── clean.js                     # 清理生成文件
│   ├── depends/                     # 解析器、日志和应用字符串
│   └── replacements/                # 游戏剧本替换文件
├── translations/translation.xsd    # 翻译 XML Schema
├── website/                         # 启动页、游戏页、管理页和网页端脚本模板
├── package.json
└── pnpm-lock.yaml
```
