import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import logger from "./depends/logger.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WEBSITE_DIR = path.join(ROOT, "website");
const ANDROID_ASSETS_DIR = path.join(
    ROOT,
    "android",
    "app",
    "src",
    "main",
    "assets"
);
const ANDROID_RES_DIR = path.join(ROOT, "android", "app", "src", "main", "res");
const ANDROID_LOCALE_DIRS = [
    "values-en",
    "values-zh-rCN",
    "values-zh-rTW",
    "values-ko",
    "values-ru",
    "values-de",
    "values-fr",
    "values-es",
    "values-pt-rBR",
    "values-ja"
];
const MIPMAP_DIRS = [
    "mipmap-mdpi",
    "mipmap-hdpi",
    "mipmap-xhdpi",
    "mipmap-xxhdpi",
    "mipmap-xxxhdpi"
];
const MIPMAP_ANYDPI_V26_DIR = path.join(ANDROID_RES_DIR, "mipmap-anydpi-v26");
const LAUNCHER_ICON_NAMES = ["ic_launcher.png", "ic_launcher_round.png"];
const ADAPTIVE_ICON_NAMES = ["ic_launcher.xml", "ic_launcher_round.xml"];
const KEEP_WEBSITE_FILES = new Set(["index.html", "game.html", "manager.html", "depends"]);

function removeEmptyDirectory(directory) {
    if (!fs.existsSync(directory)) return;
    if (fs.readdirSync(directory).length === 0) {
        fs.rmdirSync(directory);
    }
}

if (fs.existsSync(WEBSITE_DIR)) {
    for (const entry of fs.readdirSync(WEBSITE_DIR, { withFileTypes: true })) {
        if (!KEEP_WEBSITE_FILES.has(entry.name)) {
            fs.rmSync(path.join(WEBSITE_DIR, entry.name), { recursive: true, force: true });
        }
    }

}

fs.rmSync(path.join(ROOT, "game-metadata.json"), { force: true });
fs.rmSync(path.join(ROOT, "dist"), { recursive: true, force: true });
fs.rmSync(ANDROID_ASSETS_DIR, { recursive: true, force: true });
fs.mkdirSync(ANDROID_ASSETS_DIR, { recursive: true });
fs.writeFileSync(path.join(ANDROID_ASSETS_DIR, ".gitkeep"), "", "utf8");

for (const directory of ANDROID_LOCALE_DIRS) {
    fs.rmSync(path.join(ANDROID_RES_DIR, directory), { recursive: true, force: true });
}

for (const directory of MIPMAP_DIRS) {
    const targetDir = path.join(ANDROID_RES_DIR, directory);
    for (const name of LAUNCHER_ICON_NAMES) {
        fs.rmSync(path.join(targetDir, name), { force: true });
    }
    removeEmptyDirectory(targetDir);
}
for (const name of ADAPTIVE_ICON_NAMES) {
    fs.rmSync(path.join(MIPMAP_ANYDPI_V26_DIR, name), { force: true });
}
removeEmptyDirectory(MIPMAP_ANYDPI_V26_DIR);

logger.tlog("clean", "website 游戏资源、GAME 数据、元数据、Android assets、多语言资源、桌面图标、空目录和 dist 已清理");
