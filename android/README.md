# Tyrano Android（Android 宿主）

Android 端只负责提供浏览器运行壳，不移植或重写 TyranoScript 引擎。游戏引擎和游戏逻辑仍以 HTML、JavaScript、CSS 运行。

从仓库根目录执行资源准备命令；Android 项目目录为 `android/`。仓库级构建流程见 [根目录 README](../README.md)。

## 页面和资源加载

应用通过 AndroidX `WebViewAssetLoader` 从 APK assets 加载本地网页：

```text
https://appassets.androidplatform.net/assets/index.html
```

`website/` 中的 `index.html`、`game.html`、`manager.html`、网页端依赖文件和提取出的 Tyrano 游戏文件会复制到 `android/app/src/main/assets/`。`pnpm run android:assets` 还会根据 `website/res/icon.png` 生成 Android 桌面图标，并根据游戏资料生成多语言应用名称。

WebView 启用 JavaScript、DOM Storage、Database Storage 和无手势媒体自动播放；关闭文件访问、Content Provider 访问、自动打开窗口、缩放和混合内容。应用只允许本地 HTTPS 虚拟域名作为内置网页来源。

## 准备游戏资源

资源准备在仓库根目录完成，需要 Node.js 22.x 和 pnpm 10。以 NovelGame ID `14813` 为例：

```bash
pnpm install --frozen-lockfile
pnpm run prepare:game 14813
pnpm run android:assets
```

`prepare:game` 会获取游戏资料和上游资源包下载地址，下载资源 ZIP，提取 `app.asar` 中的网页游戏文件，准备 `website/` 并生成 `website/res/texts.xml`。随后 `android:assets` 将 `website/` 复制到 APK assets，并生成 Android 图标和本地化应用名称。

也可分阶段执行：

```bash
pnpm run metadata 14813
pnpm run extract:game 14813
pnpm run build:texts 14813
pnpm run android:assets
```

如果有本地资源包 ZIP，可将路径传给完整流程：

```bash
pnpm run prepare:game 14813 ./downloads/game.zip
pnpm run android:assets
```

NovelGame 目前通过 `/games/download/win/<id>` 提供包含 `app.asar` 的 ZIP。脚本只将 ZIP 作为输入容器提取网页游戏资源，不执行其中的桌面程序；`@electron/asar` 只是 ASAR 格式解析库，不需要安装或运行 Electron。

## 构建 APK

Android 构建环境需要 **JDK 17**、**Android SDK Platform 36**、**Android Build Tools 36.0.0** 和 **Gradle 8.13**。Android 工程使用 Android Gradle Plugin 8.11.1、Kotlin 2.2.21，最低支持 Android API 24。

在 Android Studio 中打开 `android/`，或在仓库根目录通过 Gradle 命令行构建。Debug 构建无需签名密钥：

```bash
gradle -p android :app:assembleDebug
```

Debug APK：

```text
android/app/build/outputs/apk/debug/app-debug.apk
```

Release APK：

```bash
gradle -p android :app:assembleRelease
```

Release 构建只有在以下四个签名环境变量都设置时才会使用指定 keystore；否则生成未签名的 Release APK：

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

`APP_ID`、`APP_VERSION` 和 `VERSION_CODE` 分别控制应用 ID、版本名和版本号；未设置时使用 Gradle 配置中的默认值。构建输出为 `android/app/build/outputs/apk/release/app-release.apk`。

同一个 `applicationId` 的所有后续更新版本都必须继续使用同一份签名 keystore。丢失签名私钥或换用另一份密钥，通常会导致已安装应用无法直接安装为更新版本。

## 容器行为

- 默认保持屏幕常亮并使用沉浸式全屏，隐藏状态栏和导航栏；用户可通过系统手势临时呼出系统栏。
- `index.html`、`manager.html` 以竖屏显示，`game.html` 以横屏显示。
- `WebViewAssetLoader` 通过 `https://appassets.androidplatform.net/assets/` 提供 APK 内资源，避免使用 `file://` 来源。
- JavaScript、DOM Storage、Database Storage 和媒体自动播放可用；WebView 不允许访问本地文件或 Content Provider。
- 仅本地 HTTPS 虚拟域名的主框架导航留在应用内。其他主框架页面导航会先显示确认框，获准后交给系统应用打开；iframe、图片、脚本和样式等子资源请求不触发该确认。
- 支持 HTML 全屏自定义视图。WebView 渲染进程退出时会重建 WebView，并尝试恢复当前页面。
- 在游戏页、启动页或管理页，返回键需要连续按两次才会显示退出确认；游戏页可选择返回启动页或退出应用。其他页面优先返回 WebView 历史记录。
- 管理页的存档导入和导出通过 `FileBridge` 调用系统文件选择器，用户自行选择读取或保存的 JSON 文件；普通浏览器中仍使用标准文件输入和下载链接。

### Android 原生代码结构

- `MainActivity.kt`：Activity 生命周期、窗口与沉浸式系统栏、页面方向、对话框、文件选择器结果和模块协调。
- `web/TyranoWebViewFactory.kt`：WebView 设置、WebViewClient/WebChromeClient，以及安全 JS 消息监听器的注册。
- `web/PagePolicy.kt`：启动页、管理页和游戏页识别，以及本地资源 URL 常量。
- `web/NavigationPolicy.kt`：本地 HTTPS 资源来源与导航信任校验。
- `bridge/RequestBridgeController.kt`：RequestBridge 消息校验、POST 字段限制和确认流程入口。
- `bridge/LocalPostBridgeServer.kt`：仅绑定 `127.0.0.1` 的 POST 中转服务、一次性 Token 和 HTML 表单响应。
- `bridge/FileBridgeController.kt`：FileBridge 消息处理、文件选择器请求状态及有大小限制的文件读写。

沉浸式模式通过 AndroidX `WindowInsetsControllerCompat` 实现：应用隐藏状态栏和导航栏，同时使用 `BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE`，由系统处理屏幕边缘手势、临时显示与自动隐藏。

## 外部 POST 桥接

AndroidX `WebViewCompat.addWebMessageListener` 仅向本地游戏主页面提供 `window.RequestBridge`。桥接只接受来自 `https://appassets.androidplatform.net` 精确来源的主框架消息，不接受子框架消息。

游戏页面可发送如下消息：

```javascript
window.RequestBridge.postMessage(JSON.stringify({
  url: "https://example.com/submit",
  method: "POST",
  data: {
    field: "value",
    count: 1
  }
}));
```

`method` 可省略（默认 `POST`）；目标必须是外部 HTTP(S) 地址。`data` 必须是对象，字段值支持字符串、数字、布尔值或 `null`。Android 会先校验目标地址和字段，再显示与普通外部页面跳转相同的用户确认框；只有用户允许后才启动外部浏览器。

由于 Android WebView 的普通导航回调不处理 POST，宿主会临时启动一个只绑定 `127.0.0.1` 的本地 HTTP 中转服务。外部浏览器打开一次性中转地址后，中转页自动提交隐藏 HTML 表单。表单数据仅暂存在应用内存中，不放进中转 URL；Token 只能使用一次，并在两分钟后过期。

该方式通过普通 HTML 表单提交，适用于 `application/x-www-form-urlencoded` 字段；它不会复制 WebView Cookie、任意请求头，也不能转发原始 multipart 或 JSON 请求体。目标站点若校验 Origin、Referer 或 WebView 登录会话，需要针对实际站点单独验证。

## 存档文件桥接

`manager.html` 的备份导入和导出在 Android 中通过 `window.FileBridge` 完成。与 `RequestBridge` 一样，它由 `WebViewCompat.addWebMessageListener` 提供，只接受 `https://appassets.androidplatform.net` 精确来源的主框架消息，不接受子框架消息。

导入备份时，页面请求 Android 打开文件选择器：

```javascript
window.FileBridge.postMessage(JSON.stringify({
  bridge: "FileBridge",
  id: 1,
  action: "import"
}));
```

导出备份时，页面把完整 JSON 文本交给 Android 保存到用户选择的位置：

```javascript
window.FileBridge.postMessage(JSON.stringify({
  bridge: "FileBridge",
  id: 2,
  action: "export",
  fileName: "novelgame-backup-2026-01-01-note.json",
  content: jsonText
}));
```

Android 通过 `ACTION_OPEN_DOCUMENT` / `ACTION_CREATE_DOCUMENT` 调用系统的存储访问框架，由用户决定实际读取或写入的文件，应用不直接申请存储权限。页面通过注入对象的 `onmessage` 回调接收回复，按 `bridge` 和 `id` 与请求配对：

```javascript
window.FileBridge.onmessage = (event) => {
  const reply = JSON.parse(event.data);
  if (reply.bridge !== "FileBridge") return;
  // reply.ok 表示成功；reply.cancelled 表示用户取消；reply.error 为错误说明
  // 导入成功时 reply.content 是所选文件的 UTF-8 文本
};
```

成功导入的回复包含 `content`；成功导出的回复只有状态。用户取消时回复带 `cancelled: true`，页面不会弹出错误提示。一次只允许一个文件操作，超过五分钟未完成或未收到 `onActivityResult` 的请求会被丢弃；导入和导出的文件内容上限均为 4 MB，桥接消息上限为 6 MB。

备份 JSON 格式与浏览器端一致，仍然由管理器页面负责解析、校验和恢复。普通浏览器没有 `FileBridge` 时会回退到 `<input type="file">` 和 `<a download>`，因此同一套网页资源仍可直接在浏览器中打开。

## 上传 Android 签名密钥到 GitHub

首次配置时，在仓库之外的安全目录中生成一份长期使用的 keystore。下面命令会交互式提示输入密码和证书信息：

```bash
mkdir -p "$HOME/keys"
cd "$HOME/keys"
keytool -genkeypair -v \
  -keystore tyrano-release.jks \
  -storetype JKS \
  -keyalg RSA \
  -keysize 2048 \
  -validity 10000 \
  -alias tyrano
```

请安全备份 `tyrano-release.jks`。后续每次发布同一个 `applicationId` 的更新版本，都必须继续使用这份签名密钥。

将密钥文件转换成单行 Base64 文本：

**Linux：**

```bash
base64 -w 0 tyrano-release.jks > tyrano-release.jks.base64
```

**macOS：**

```bash
base64 -i tyrano-release.jks | tr -d '\n' > tyrano-release.jks.base64
```

**Windows PowerShell：**

```powershell
[IO.File]::WriteAllText(
  "tyrano-release.jks.base64",
  [Convert]::ToBase64String([IO.File]::ReadAllBytes("tyrano-release.jks")),
  [Text.Encoding]::ASCII
)
```

然后打开 GitHub 仓库：

1. 进入仓库主页，选择 **Settings**。
2. 左侧选择 **Secrets and variables → Actions**。
3. 在 **Secrets** 标签下点击 **New repository secret**。
4. 依次新增以下四个 Repository Secrets：

| Secret 名称 | Secret 值 |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | `tyrano-release.jks.base64` 文件中的整行内容 |
| `ANDROID_KEYSTORE_PASSWORD` | 创建 keystore 时输入的 keystore 密码 |
| `ANDROID_KEY_ALIAS` | `tyrano` |
| `ANDROID_KEY_PASSWORD` | 创建 alias 时输入的 key 密码 |

5. 保存后进入 **Actions → Build Android APK → Run workflow**，填写游戏 ID 和版本号即可构建签名 APK。需要从已发布 APK 更新时，使用 **Actions → Build Android APK Update → Run workflow**，并填写基础 Release 的 tag 和新版本号。

不要把 `.jks`、`.keystore`、Base64 文本或密码提交到 Git 仓库，也不要把签名密钥发给他人。GitHub Actions 会在临时 Runner 中解码密钥，构建结束后 Runner 会被销毁。如果 keystore 密码和 key 密码相同，可以将两个 Secret 设置为相同值。
