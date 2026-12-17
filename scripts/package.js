import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WEBSITE_DIR = path.join(ROOT, "website");
const ANDROID_ASSETS_DIR = path.join(ROOT, "android", "app", "src", "main", "assets");
const ANDROID_RES_DIR = path.join(ROOT, "android", "app", "src", "main", "res");
const ANDROID_LOCALES = {
    en: "values-en",
    "zh-hans": "values-zh-rCN",
    "zh-hant": "values-zh-rTW",
    ko: "values-ko",
    ru: "values-ru",
    de: "values-de",
    fr: "values-fr",
    es: "values-es",
    "pt-br": "values-pt-rBR",
    ja: "values-ja"
};
const APP_STRINGS = {
    "zh-hans": {
        exit_confirm_title: "退出确认",
        dialog_source_launcher: "来自启动器",
        dialog_source_game: "来自游戏页面",
        exit_confirm_message: "当前位于游戏页面。请选择返回启动器或退出应用程序。",
        return_to_launcher: "返回启动器",
        exit_app: "退出应用程序",
        missing_assets_message: "Tyrano Android\\n\\n尚未打包游戏资源。\\n\\n请先在项目根目录执行：\\npnpm install --frozen-lockfile\\npnpm run prepare:game -- <game_id>\\npnpm run android:assets\\n\\n然后重新构建 APK。"
    },
    "zh-hant": {
        exit_confirm_title: "結束確認",
        dialog_source_launcher: "來自啟動器",
        dialog_source_game: "來自遊戲頁面",
        exit_confirm_message: "目前位於遊戲頁面。請選擇返回啟動器或結束應用程式。",
        return_to_launcher: "返回啟動器",
        exit_app: "結束應用程式",
        missing_assets_message: "Tyrano Android\\n\\n尚未打包遊戲資源。\\n\\n請在專案根目錄執行：\\npnpm install --frozen-lockfile\\npnpm run prepare:game -- <game_id>\\npnpm run android:assets\\n\\n然後重新建置 APK。"
    },
    en: {
        exit_confirm_title: "Exit confirmation",
        dialog_source_launcher: "From launcher",
        dialog_source_game: "From game page",
        exit_confirm_message: "You are currently on the game page. Choose whether to return to the launcher or exit the application.",
        return_to_launcher: "Return to launcher",
        exit_app: "Exit application",
        missing_assets_message: "Tyrano Android\\n\\nNo bundled game resources found.\\n\\nPlease run the following commands in the project root:\\npnpm install --frozen-lockfile\\npnpm run prepare:game -- <game_id>\\npnpm run android:assets\\n\\nThen rebuild the APK."
    },
    ja: {
        exit_confirm_title: "終了の確認",
        dialog_source_launcher: "ランチャーから",
        dialog_source_game: "ゲーム画面から",
        exit_confirm_message: "現在ゲーム画面です。ランチャーに戻るか、アプリケーションを終了するか選択してください。",
        return_to_launcher: "ランチャーに戻る",
        exit_app: "アプリケーションを終了",
        missing_assets_message: "Tyrano Android\\n\\nゲームリソースが同梱されていません。\\n\\nプロジェクトのルートディレクトリで以下を実行してください：\\npnpm install --frozen-lockfile\\npnpm run prepare:game -- <game_id>\\npnpm run android:assets\\n\\nその後、APK を再ビルドしてください。"
    },
    ko: {
        exit_confirm_title: "종료 확인",
        dialog_source_launcher: "런처에서",
        dialog_source_game: "게임 화면에서",
        exit_confirm_message: "현재 게임 화면입니다. 런처로 돌아가거나 애플리케이션을 종료할지 선택하세요.",
        return_to_launcher: "런처로 돌아가기",
        exit_app: "애플리케이션 종료",
        missing_assets_message: "Tyrano Android\\n\\n게임 리소스가 포함되지 않았습니다.\\n\\n프로젝트 루트 디렉터리에서 다음 명령을 실행하세요:\\npnpm install --frozen-lockfile\\npnpm run prepare:game -- <game_id>\\npnpm run android:assets\\n\\n그다음 APK를 다시 빌드하세요."
    },
    ru: {
        exit_confirm_title: "Подтверждение выхода",
        dialog_source_launcher: "Из лаунчера",
        dialog_source_game: "Со страницы игры",
        exit_confirm_message: "Сейчас открыта страница игры. Выберите, вернуться в лаунчер или выйти из приложения.",
        return_to_launcher: "Вернуться в лаунчер",
        exit_app: "Выйти из приложения",
        missing_assets_message: "Tyrano Android\\n\\nИгровые ресурсы не включены в сборку.\\n\\nВыполните следующие команды в корне проекта:\\npnpm install --frozen-lockfile\\npnpm run prepare:game -- <game_id>\\npnpm run android:assets\\n\\nЗатем пересоберите APK."
    },
    de: {
        exit_confirm_title: "Beendigung bestätigen",
        dialog_source_launcher: "Vom Launcher",
        dialog_source_game: "Von der Spielseite",
        exit_confirm_message: "Sie befinden sich derzeit auf der Spielseite. Wählen Sie, ob Sie zum Launcher zurückkehren oder die Anwendung beenden möchten.",
        return_to_launcher: "Zum Launcher zurückkehren",
        exit_app: "Anwendung beenden",
        missing_assets_message: "Tyrano Android\\n\\nEs sind keine Spielressourcen gebündelt.\\n\\nFühren Sie im Projektstammverzeichnis die folgenden Befehle aus:\\npnpm install --frozen-lockfile\\npnpm run prepare:game -- <game_id>\\npnpm run android:assets\\n\\nDanach die APK erneut erstellen."
    },
    fr: {
        exit_confirm_title: "Confirmation de sortie",
        dialog_source_launcher: "Depuis le lanceur",
        dialog_source_game: "Depuis la page du jeu",
        exit_confirm_message: "Vous êtes actuellement sur la page du jeu. Choisissez de revenir au lanceur ou de quitter l'application.",
        return_to_launcher: "Revenir au lanceur",
        exit_app: "Quitter l'application",
        missing_assets_message: "Tyrano Android\\n\\nAucune ressource de jeu n'a été empaquetée.\\n\\nVeuillez exécuter les commandes suivantes à la racine du projet :\\npnpm install --frozen-lockfile\\npnpm run prepare:game -- <game_id>\\npnpm run android:assets\\n\\nPuis reconstruisez l'APK."
    },
    es: {
        exit_confirm_title: "Confirmar salida",
        dialog_source_launcher: "Desde el iniciador",
        dialog_source_game: "Desde la página del juego",
        exit_confirm_message: "Actualmente está en la página del juego. Elija volver al iniciador o salir de la aplicación.",
        return_to_launcher: "Volver al iniciador",
        exit_app: "Salir de la aplicación",
        missing_assets_message: "Tyrano Android\\n\\nNo hay recursos del juego incluidos.\\n\\nEjecute los siguientes comandos en la raíz del proyecto:\\npnpm install --frozen-lockfile\\npnpm run prepare:game -- <game_id>\\npnpm run android:assets\\n\\nLuego vuelva a compilar el APK."
    },
    "pt-br": {
        exit_confirm_title: "Confirmar saída",
        dialog_source_launcher: "Do iniciador",
        dialog_source_game: "Da página do jogo",
        exit_confirm_message: "Você está na página do jogo atualmente. Escolha voltar ao iniciador ou sair do aplicativo.",
        return_to_launcher: "Voltar ao iniciador",
        exit_app: "Sair do aplicativo",
        missing_assets_message: "Tyrano Android\\n\\nNenhum recurso do jogo foi incluído.\\n\\nExecute os seguintes comandos na raiz do projeto:\\npnpm install --frozen-lockfile\\npnpm run prepare:game -- <game_id>\\npnpm run android:assets\\n\\nEm seguida, reconstrua o APK."
    }
};
const DEFAULT_APP_NAME = "Tyrano Android";
const ANDROID_LAUNCHER_ICON_DIRS = [
    "mipmap-mdpi",
    "mipmap-hdpi",
    "mipmap-xhdpi",
    "mipmap-xxhdpi",
    "mipmap-xxxhdpi"
];
const LAUNCHER_ICON_NAMES = ["ic_launcher.png", "ic_launcher_round.png"];

function fail(message) {
    console.error(`\n[android:assets] ${message}\n`);
    process.exit(1);
}

function installLauncherIcon() {
    const source = path.join(WEBSITE_DIR, "icon.png");
    if (!fs.existsSync(source)) {
        fail("website/icon.png 不存在。请先运行 node scripts/build.js prepare <game_id>。");
    }

    const png = fs.readFileSync(source);
    if (png.length < 24 || png.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") {
        fail("website/icon.png 不是有效的 PNG 文件。");
    }

    const width = png.readUInt32BE(16);
    const height = png.readUInt32BE(20);
    if (width !== height) {
        fail(`website/icon.png 必须是正方形，当前尺寸为 ${width}x${height}。`);
    }

    for (const directory of ANDROID_LAUNCHER_ICON_DIRS) {
        const targetDir = path.join(ANDROID_RES_DIR, directory);
        fs.mkdirSync(targetDir, { recursive: true });
        for (const name of LAUNCHER_ICON_NAMES) {
            fs.rmSync(path.join(targetDir, name), { force: true });
            fs.writeFileSync(path.join(targetDir, name), png);
        }
    }

    for (const name of ["ic_launcher.xml", "ic_launcher_round.xml"]) {
        fs.rmSync(path.join(ANDROID_RES_DIR, "mipmap-anydpi-v26", name), { force: true });
    }

    return `${width}x${height}`;
}

if (!fs.existsSync(path.join(WEBSITE_DIR, "index.html")) ||
    !fs.existsSync(path.join(WEBSITE_DIR, "game.html"))) {
    fail("website/index.html 或 website/game.html 不存在。请先运行 Node.js prepare 阶段。");
}

const indexHtml = fs.readFileSync(path.join(WEBSITE_DIR, "index.html"), "utf8");
function readGameObject(html) {
    const marker = html.indexOf("const GAME =");
    if (marker < 0) return null;

    const start = html.indexOf("{", marker);
    if (start < 0) return null;

    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let index = start; index < html.length; index++) {
        const character = html[index];
        if (inString) {
            if (escaped) escaped = false;
            else if (character === "\\") escaped = true;
            else if (character === '"') inString = false;
            continue;
        }
        if (character === '"') inString = true;
        else if (character === "{") depth++;
        else if (character === "}") {
            depth--;
            if (depth === 0) return html.slice(start, index + 1);
        }
    }
    return null;
}

const serializedGame = readGameObject(indexHtml);
if (!serializedGame) {
    fail("index.html 中没有找到已注入的 GAME 对象。请先运行 node scripts/build.js prepare <game_id>。");
}

let game;
try {
    game = JSON.parse(serializedGame);
} catch {
    fail("index.html 中的 GAME 对象不是有效 JSON，请重新运行 prepare 阶段。");
}
if (!Number.isSafeInteger(Number(game.id)) || Number(game.id) <= 0) {
    fail("GAME.id 无效。请确认 prepare 阶段已成功注入游戏元数据。");
}

if (!fs.existsSync(path.join(WEBSITE_DIR, "tyrano", "tyrano.js"))) {
    fail("没有找到 website/tyrano/tyrano.js，游戏引擎文件似乎尚未提取。");
}

fs.rmSync(ANDROID_ASSETS_DIR, { recursive: true, force: true });
fs.mkdirSync(ANDROID_ASSETS_DIR, { recursive: true });
fs.cpSync(WEBSITE_DIR, ANDROID_ASSETS_DIR, {
    recursive: true,
    filter(source) {
        return !source.split(path.sep).some((part) => part === ".DS_Store");
    }
});

const launcherIconSize = installLauncherIcon();

function escapeXml(value) {
    return String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "\\'");
}

const titles = game.titles && typeof game.titles === "object" ? game.titles : {};
for (const [language, directory] of Object.entries(ANDROID_LOCALES)) {
    const name = String(titles[language] ?? "").trim()
        || String(titles.en ?? "").trim()
        || DEFAULT_APP_NAME;
    const appStrings = APP_STRINGS[language] ?? APP_STRINGS["zh-hans"];
    const strings = [
        `    <string name="app_name" formatted="false">${escapeXml(name)}</string>`,
        ...Object.entries(appStrings).map(([key, value]) =>
            `    <string name="${key}" formatted="false">${escapeXml(value)}</string>`)
    ];
    const target = path.join(ANDROID_RES_DIR, directory, "strings.xml");
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const xml = `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n${strings.join("\n")}\n</resources>\n`;
    fs.writeFileSync(target, xml, "utf8");
}

let fileCount = 0;
let totalBytes = 0;
function countFiles(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const current = path.join(directory, entry.name);
        if (entry.isDirectory()) countFiles(current);
        else if (entry.isFile()) {
            fileCount++;
            totalBytes += fs.statSync(current).size;
        }
    }
}
countFiles(ANDROID_ASSETS_DIR);

function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

console.log(`[android:assets] 已复制游戏 ${game.id} 的网页资源`);
console.log(`[android:assets] ${fileCount} 个文件，${formatBytes(totalBytes)}`);
console.log(`[android:assets] 输出目录：${path.relative(ROOT, ANDROID_ASSETS_DIR)}`);
console.log(`[android:assets] 已生成 ${Object.keys(ANDROID_LOCALES).length} 种语言的应用名称`);
console.log(`[android:assets] 已使用 icon.png 生成桌面图标（${launcherIconSize}）`);
