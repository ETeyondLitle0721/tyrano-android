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
        exit_confirm_message: "当前位于游戏页面，请选择您的操作。",
        return_to_launcher: "返回启动器",
        exit_app: "退出应用程序",
        external_navigation_title: "跳转到外部程序",
        external_navigation_message: "即将打开以下地址：",
        external_navigation_allow: "允许",
        external_navigation_cancel: "取消",
        external_navigation_unavailable: "没有可用于打开此地址的外部程序",
        external_post_navigation_message: "即将使用外部程序向以下地址提交 POST 请求：",
        external_post_submitting_message: "正在向目标网站提交请求……",
        external_post_invalid_message: "无法处理该外部 POST 请求，请检查目标地址和提交数据。"
    },
    "zh-hant": {
        exit_confirm_title: "結束確認",
        dialog_source_launcher: "來自啟動器",
        dialog_source_game: "來自遊戲頁面",
        exit_confirm_message: "目前位於遊戲頁面，請選擇您的操作。",
        return_to_launcher: "返回啟動器",
        exit_app: "結束應用程式",
        external_navigation_title: "跳轉至外部程式",
        external_navigation_message: "即將開啟以下網址：",
        external_navigation_allow: "允許",
        external_navigation_cancel: "取消",
        external_navigation_unavailable: "沒有可用於開啟此網址的外部程式",
        external_post_navigation_message: "即將使用外部程式向以下網址提交 POST 請求：",
        external_post_submitting_message: "正在向目標網站提交請求……",
        external_post_invalid_message: "無法處理此外部 POST 請求，請檢查目標網址與提交資料。"
    },
    en: {
        exit_confirm_title: "Exit confirmation",
        dialog_source_launcher: "From launcher",
        dialog_source_game: "From game page",
        exit_confirm_message: "You are currently on the game page. Please select your action.",
        return_to_launcher: "Return to launcher",
        exit_app: "Exit application",
        external_navigation_title: "Open in external app",
        external_navigation_message: "The following address will be opened:",
        external_navigation_allow: "Allow",
        external_navigation_cancel: "Cancel",
        external_navigation_unavailable: "No external app is available to open this address",
        external_post_navigation_message: "A POST request will be sent to the following address via an external app:",
        external_post_submitting_message: "Submitting the request to the target website...",
        external_post_invalid_message: "Unable to handle this external POST request. Please check the target address and submitted data."
    },
    ja: {
        exit_confirm_title: "終了の確認",
        dialog_source_launcher: "ランチャーから",
        dialog_source_game: "ゲーム画面から",
        exit_confirm_message: "現在、ゲームページにいます。行いたい操作を選択してください。",
        return_to_launcher: "ランチャーに戻る",
        exit_app: "アプリケーションを終了",
        external_navigation_title: "外部アプリで開く",
        external_navigation_message: "次のアドレスを開きます：",
        external_navigation_allow: "許可",
        external_navigation_cancel: "キャンセル",
        external_navigation_unavailable: "このアドレスを開ける外部アプリがありません",
        external_post_navigation_message: "次のアドレスに外部アプリから POST リクエストを送信します：",
        external_post_submitting_message: "対象のウェブサイトにリクエストを送信しています……",
        external_post_invalid_message: "この外部 POST リクエストを処理できません。送信先アドレスと送信データを確認してください。"
    },
    ko: {
        exit_confirm_title: "종료 확인",
        dialog_source_launcher: "런처에서",
        dialog_source_game: "게임 화면에서",
        exit_confirm_message: "현재 게임 페이지에 있습니다. 수행하고자 하는 작업을 선택해 주세요.",
        return_to_launcher: "런처로 돌아가기",
        exit_app: "애플리케이션 종료",
        external_navigation_title: "외부 앱으로 열기",
        external_navigation_message: "다음 주소를 엽니다:",
        external_navigation_allow: "허용",
        external_navigation_cancel: "취소",
        external_navigation_unavailable: "이 주소를 열 수 있는 외부 앱이 없습니다",
        external_post_navigation_message: "다음 주소로 외부 앱을 통해 POST 요청을 보냅니다:",
        external_post_submitting_message: "대상 웹사이트에 요청을 제출하는 중……",
        external_post_invalid_message: "이 외부 POST 요청을 처리할 수 없습니다. 대상 주소와 전송 데이터를 확인하세요."
    },
    ru: {
        exit_confirm_title: "Подтверждение выхода",
        dialog_source_launcher: "Из лаунчера",
        dialog_source_game: "Со страницы игры",
        exit_confirm_message: "Вы находитесь на странице игры. Выберите, что вы хотите сделать.",
        return_to_launcher: "Вернуться в лаунчер",
        exit_app: "Выйти из приложения",
        external_navigation_title: "Переход во внешнее приложение",
        external_navigation_message: "Будет открыт следующий адрес:",
        external_navigation_allow: "Разрешить",
        external_navigation_cancel: "Отмена",
        external_navigation_unavailable: "Нет внешнего приложения для открытия этого адреса",
        external_post_navigation_message: "Через внешнее приложение будет отправлен POST-запрос на следующий адрес:",
        external_post_submitting_message: "Отправка запроса на целевой сайт……",
        external_post_invalid_message: "Не удалось обработать внешний POST-запрос. Проверьте адрес назначения и отправляемые данные."
    },
    de: {
        exit_confirm_title: "Beendigung bestätigen",
        dialog_source_launcher: "Vom Launcher",
        dialog_source_game: "Von der Spielseite",
        exit_confirm_message: "Du befindest dich aktuell auf der Spieleseite. Bitte wähle die Aktion aus, die du ausführen möchtest.",
        return_to_launcher: "Zum Launcher zurückkehren",
        exit_app: "Anwendung beenden",
        external_navigation_title: "In externer App öffnen",
        external_navigation_message: "Die folgende Adresse wird geöffnet:",
        external_navigation_allow: "Erlauben",
        external_navigation_cancel: "Abbrechen",
        external_navigation_unavailable: "Es ist keine externe App zum Öffnen dieser Adresse verfügbar",
        external_post_navigation_message: "An die folgende Adresse wird über eine externe App eine POST-Anfrage gesendet:",
        external_post_submitting_message: "Die Anfrage wird an die Zielwebsite gesendet……",
        external_post_invalid_message: "Diese externe POST-Anfrage kann nicht verarbeitet werden. Bitte überprüfen Sie die Zieladresse und die übermittelten Daten."
    },
    fr: {
        exit_confirm_title: "Confirmation de sortie",
        dialog_source_launcher: "Depuis le lanceur",
        dialog_source_game: "Depuis la page du jeu",
        exit_confirm_message: "Vous êtes actuellement sur la page du jeu. Veuillez sélectionner l'action que vous souhaitez effectuer.",
        return_to_launcher: "Revenir au lanceur",
        exit_app: "Quitter l'application",
        external_navigation_title: "Ouvrir dans une application externe",
        external_navigation_message: "L’adresse suivante va être ouverte :",
        external_navigation_allow: "Autoriser",
        external_navigation_cancel: "Annuler",
        external_navigation_unavailable: "Aucune application externe n’est disponible pour ouvrir cette adresse",
        external_post_navigation_message: "Une requête POST va être envoyée à l’adresse suivante via une application externe :",
        external_post_submitting_message: "Envoi de la requête vers le site cible……",
        external_post_invalid_message: "Impossible de traiter cette requête POST externe. Veuillez vérifier l’adresse cible et les données envoyées."
    },
    es: {
        exit_confirm_title: "Confirmar salida",
        dialog_source_launcher: "Desde el iniciador",
        dialog_source_game: "Desde la página del juego",
        exit_confirm_message: "Te encuentras actualmente en la página del juego. Por favor, selecciona la acción que deseas realizar.",
        return_to_launcher: "Volver al iniciador",
        exit_app: "Salir de la aplicación",
        external_navigation_title: "Abrir en una aplicación externa",
        external_navigation_message: "Se abrirá la siguiente dirección:",
        external_navigation_allow: "Permitir",
        external_navigation_cancel: "Cancelar",
        external_navigation_unavailable: "No hay ninguna aplicación externa disponible para abrir esta dirección",
        external_post_navigation_message: "Se enviará una solicitud POST a la siguiente dirección mediante una aplicación externa:",
        external_post_submitting_message: "Enviando la solicitud al sitio de destino……",
        external_post_invalid_message: "No se puede procesar esta solicitud POST externa. Compruebe la dirección de destino y los datos enviados."
    },
    "pt-br": {
        exit_confirm_title: "Confirmar saída",
        dialog_source_launcher: "Do iniciador",
        dialog_source_game: "Da página do jogo",
        exit_confirm_message: "Você está, no momento, na página do jogo. Selecione a ação que deseja realizar.",
        return_to_launcher: "Voltar ao iniciador",
        exit_app: "Sair do aplicativo",
        external_navigation_title: "Abrir em aplicativo externo",
        external_navigation_message: "O seguinte endereço será aberto:",
        external_navigation_allow: "Permitir",
        external_navigation_cancel: "Cancelar",
        external_navigation_unavailable: "Não há nenhum aplicativo externo disponível para abrir este endereço",
        external_post_navigation_message: "Uma solicitação POST será enviada ao seguinte endereço por meio de um aplicativo externo:",
        external_post_submitting_message: "Enviando a solicitação para o site de destino……",
        external_post_invalid_message: "Não é possível processar esta solicitação POST externa. Verifique o endereço de destino e os dados enviados."
    }
};
const LAUNCHER_EXIT_MESSAGES = {
    "zh-hans": "确定要退出应用程序吗？",
    "zh-hant": "確定要退出應用程式嗎？",
    en: "Are you sure you want to exit the application?",
    ja: "アプリケーションを終了してもよろしいですか？",
    ko: "애플리케이션을 종료하시겠습니까?",
    ru: "Вы уверены, что хотите выйти из приложения?",
    de: "Möchten Sie die Anwendung wirklich beenden?",
    fr: "Voulez-vous vraiment quitter l'application ?",
    es: "¿Está seguro de que desea salir de la aplicación?",
    "pt-br": "Tem certeza de que deseja sair do aplicativo?"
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

if (!fs.existsSync(path.join(WEBSITE_DIR, "texts.xml"))) {
    fail("website/texts.xml 不存在。请先运行 node scripts/build.js texts <game_id>。");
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
    const appStrings = {
        ...(APP_STRINGS[language] ?? APP_STRINGS["zh-hans"]),
        launcher_exit_confirm_message:
            LAUNCHER_EXIT_MESSAGES[language] ?? LAUNCHER_EXIT_MESSAGES["zh-hans"]
    };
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
