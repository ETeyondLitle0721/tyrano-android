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
const DEFAULT_APP_NAME = "Tyrano Android";

function fail(message) {
    console.error(`\n[android:assets] ${message}\n`);
    process.exit(1);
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

function escapeXml(value) {
    return String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&apos;");
}

const titles = game.titles && typeof game.titles === "object" ? game.titles : {};
for (const [language, directory] of Object.entries(ANDROID_LOCALES)) {
    const name = String(titles[language] ?? "").trim()
        || String(titles.en ?? "").trim()
        || DEFAULT_APP_NAME;
    const target = path.join(ANDROID_RES_DIR, directory, "strings.xml");
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const xml = `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <string name="app_name" formatted="false">${escapeXml(name)}</string>\n</resources>\n`;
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
