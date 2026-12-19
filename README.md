# Tyrano Android

一个轻量的 Android TyranoScript 游戏容器。TyranoScript 引擎和游戏逻辑仍以 HTML / JavaScript / CSS 运行；Android 端只提供 WebView、持久化网页存储和沉浸式全屏环境。

- **Android 宿主：** Kotlin + Android WebView
- **本地资源：** AndroidX `WebViewAssetLoader`，通过 HTTPS 虚拟域名加载 APK assets
- **资源准备：** Node.js 下载游戏资源包、提取 `app.asar` 中的网页文件、写入 NovelGame 元数据
- **APK 构建：** Gradle + GitHub Actions，支持 keystore 签名并发布 Release

## 通过 GitHub Actions 构建

1. 将仓库推送到 GitHub。
2. 按下文说明在仓库 Secrets 中配置 Android 签名密钥。
3. 打开 **Actions → Build Android APK → Run workflow**。
4. 输入 NovelGame `game_id`、版本号和 Release 标题。`application_id` 可以留空，默认生成 `com.eteyondlitle.tyrano.novelgame<game_id>`。
5. 工作流会准备游戏网页资源、复制到 Android assets、构建签名 APK，并把 APK 保存为 Actions Artifact，同时附加到 GitHub Release。

### GitHub Actions 必需的 Secrets

| Secret 名称 | 内容 |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | `.jks` / `.keystore` 文件的 Base64 单行文本 |
| `ANDROID_KEYSTORE_PASSWORD` | keystore 密码 |
| `ANDROID_KEY_ALIAS` | 生成密钥时使用的 alias |
| `ANDROID_KEY_PASSWORD` | alias 对应的 key 密码 |

密钥只应保存在 GitHub Secrets 和你自己的安全备份中，不要提交到仓库。

## 本地准备游戏资源

要求 Node.js 22 或更新的 22.x 版本，以及 pnpm 10。

```bash
pnpm install --frozen-lockfile
pnpm run prepare:game -- 14813
pnpm run android:assets
```

`pnpm run prepare:game -- <game_id>` 会先取得游戏元数据，再下载游戏资源包并提取 `app.asar` 中的网页内容。也可以分阶段运行：

```bash
pnpm run metadata -- 14813
pnpm run extract:game -- 14813
pnpm run android:assets
```

如果已经有本地资源包 ZIP，可用：

```bash
node scripts/build.js prepare 14813 ./downloads/game.zip
```

**关于上游资源包：** NovelGame 目前通过 `/games/download/win/<id>` 提供包含 `app.asar` 的 ZIP。脚本只把它作为输入容器，提取其中的 HTML、JavaScript、CSS、图片、音频等网页游戏资源；不会执行或构建 ZIP 中的桌面程序。`@electron/asar` 仅用于读取 ASAR 归档格式，不需要安装或运行 Electron。

## 本地构建 APK

使用 Android Studio 打开 `android/`。需要 JDK 17、Android SDK Platform 36 和 Gradle 8.13。

先在仓库根目录准备游戏并复制 assets：

```bash
pnpm install --frozen-lockfile
pnpm run prepare:game -- 14813
pnpm run android:assets
```

然后在 Android Studio 中运行 `:app:assembleDebug`，或在安装好 Gradle 8.13 的终端中：

```bash
gradle -p android :app:assembleDebug
```

Debug APK：

```text
android/app/build/outputs/apk/debug/app-debug.apk
```

Release APK 的签名参数通过环境变量提供，见 [`android/README.md`](android/README.md)。

## 目录结构

```text
.
├── .github/workflows/build-android.yml
├── android/                         # Kotlin WebView 容器和 Gradle 工程
├── scripts/
│   ├── build.js                     # 元数据、资源包下载、ASAR 提取
│   ├── package.js           # 游戏网页资源复制到 APK assets
│   ├── clean.js
│   └── depends/logger.js
├── website/
│   ├── index.html                   # 启动页模板，构建时注入 GAME 元数据
│   └── game.html                    # 游戏页面模板
└── package.json
```
