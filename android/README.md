# Tyrano Android

Android 端只负责提供一个浏览器运行壳，不移植或重写 TyranoScript 引擎。

## 页面和资源加载

应用通过 AndroidX `WebViewAssetLoader` 从 APK assets 加载：

```text
https://appassets.androidplatform.net/assets/index.html
```

`website/` 中的 `index.html`、`game.html` 和提取出的 Tyrano 游戏文件会复制到 `android/app/src/main/assets/`。WebView 开启 JavaScript、DOM Storage 和媒体自动播放支持；本地文件访问保持关闭。

## 准备游戏资源

在仓库根目录执行（以 NovelGame ID `14813` 为例）：

```bash
pnpm install --frozen-lockfile
pnpm run prepare:game -- 14813
pnpm run android:assets
```

`prepare:game` 阶段会获取游戏资料、下载上游资源包、提取 `app.asar` 中的网页游戏文件，并向启动页注入游戏元数据。随后 `android:assets` 将 `website/` 复制到 APK assets。

NovelGame 目前通过 `/games/download/win/<id>` 提供包含 `app.asar` 的 ZIP。脚本只将其作为输入容器提取网页游戏资源；`@electron/asar` 只是 ASAR 格式解析库，不需要安装或运行 Electron。

## 构建 APK

使用 Android Studio 打开 `android/`，安装 JDK 17、Android SDK Platform 36 和 Gradle 8.13。Debug 构建无需签名密钥：

```bash
gradle -p android :app:assembleDebug
```

Debug APK：

```text
app/build/outputs/apk/debug/app-debug.apk
```

### 构建签名 Release APK

Release 签名从环境变量读取，不把密码或密钥写入 Gradle 文件或 Git：

```bash
export ANDROID_KEYSTORE_PATH="$HOME/keys/tyrano-release.jks"
export ANDROID_KEYSTORE_PASSWORD="..."
export ANDROID_KEY_ALIAS="tyrano"
export ANDROID_KEY_PASSWORD="..."
export APP_ID="com.eteyondlitle.tyrano.game14813"
export APP_VERSION="1.0.0"
export VERSION_CODE="1"

gradle -p android :app:assembleRelease
```

如果只做本地构建，建议使用 Android Studio 的 Run / Build APK 流程；签名 Release 时务必使用长期保存的同一份 keystore。丢失签名私钥可能导致后续版本无法作为原应用更新。

## 容器行为

- 默认沉浸式全屏，隐藏状态栏与导航栏，允许用户滑动临时呼出系统栏。
- `WebViewAssetLoader` 用 HTTPS 虚拟域名提供本地资源，避免 `file://` 来源问题。
- JavaScript、DOM Storage、媒体自动播放。
- 禁止 WebView 任意访问本地文件系统。
- 仅 `https://appassets.androidplatform.net` 留在应用内；其他主框架页面导航弹出“跳转到外部程序”确认框，允许后交给系统应用打开。子框架、图片、脚本和样式等子资源不触发该确认。
- 通过 AndroidX `WebViewCompat.addWebMessageListener` 向本地游戏主页面提供 `window.RequestBridge.postMessage(JSON.stringify({...}))`。该桥接只接受精确的本地 HTTPS 来源和主框架消息。
- POST 桥接消息格式为 `{"url":"https://example.com/submit","method":"POST","data":{"field":"value"}}`。原生层校验目标地址和字段后，使用同一个“跳转到外部程序”确认框；用户允许后，启动只监听 `127.0.0.1` 的一次性 HTTP 中转页，由外部浏览器自动提交隐藏表单。POST 数据只暂存在内存中，不放进中转 URL；一次性 Token 两分钟后失效。
- POST 中转通过普通 HTML 表单提交，适用于 `application/x-www-form-urlencoded` 字段；它不会复制 WebView Cookie、任意请求头或原始 multipart/JSON 请求体。目标站点如果校验 Origin、Referer 或登录会话，需要单独验证。
- Android 返回键优先返回 WebView 历史记录；否则退出 Activity。
- 支持 HTML 全屏自定义视图，并在 WebView 渲染进程退出时重建 WebView。

部分游戏可能依赖 Electron 专属 API、Node 文件系统或外部原生插件，仍需按具体游戏验证。

## 上传 Android 签名密钥到 GitHub

第一次配置时，在仓库之外的安全目录中生成一份长期使用的 keystore。下面命令会交互式提示输入密码和证书信息：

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
4. 依次新增以下四个 Repository secrets：

| Secret 名称 | Secret 值 |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | `tyrano-release.jks.base64` 文件中的整行内容 |
| `ANDROID_KEYSTORE_PASSWORD` | 创建 keystore 时输入的 keystore 密码 |
| `ANDROID_KEY_ALIAS` | `tyrano` |
| `ANDROID_KEY_PASSWORD` | 创建 alias 时输入的 key 密码 |

5. 保存后进入 **Actions → Build Android APK → Run workflow**，输入游戏 ID 和版本号即可构建签名 APK。

不要把 `.jks`、`.keystore`、Base64 文本或密码提交到 Git 仓库，也不要把签名密钥发给他人。GitHub Actions 会在临时 Runner 中解码密钥，构建完成后 Runner 会被销毁。

如果使用了相同的 keystore 密码和 key 密码，可以在 GitHub 中将这两个 Secret 设为相同的值。丢失 keystore 后，通常无法再用新密钥更新已安装的同包名应用。
