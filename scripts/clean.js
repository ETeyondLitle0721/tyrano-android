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
const MIPMAP_DIRS = [
    "mipmap-mdpi",
    "mipmap-hdpi",
    "mipmap-xhdpi",
    "mipmap-xxhdpi",
    "mipmap-xxxhdpi"
];
const LAUNCHER_ICON_NAMES = ["ic_launcher.png", "ic_launcher_round.png"];
const KEEP_WEBSITE_FILES = new Set(["index.html", "game.html"]);

if (fs.existsSync(WEBSITE_DIR)) {
    for (const entry of fs.readdirSync(WEBSITE_DIR, { withFileTypes: true })) {
        if (!KEEP_WEBSITE_FILES.has(entry.name)) {
            fs.rmSync(path.join(WEBSITE_DIR, entry.name), { recursive: true, force: true });
        }
    }

    const indexPath = path.join(WEBSITE_DIR, "index.html");
    if (fs.existsSync(indexPath)) {
        const html = fs.readFileSync(indexPath, "utf8");
        const restored = html.replace(/const GAME = \{[\s\S]*?\n\s*\};/, "const GAME = {};");
        fs.writeFileSync(indexPath, restored, "utf8");
    }
}

fs.rmSync(path.join(ROOT, "game-metadata.json"), { force: true });
fs.rmSync(path.join(ROOT, "dist"), { recursive: true, force: true });
fs.rmSync(ANDROID_ASSETS_DIR, { recursive: true, force: true });
fs.mkdirSync(ANDROID_ASSETS_DIR, { recursive: true });
fs.writeFileSync(path.join(ANDROID_ASSETS_DIR, ".gitkeep"), "", "utf8");

for (const directory of MIPMAP_DIRS) {
    for (const name of LAUNCHER_ICON_NAMES) {
        fs.rmSync(path.join(ANDROID_RES_DIR, directory, name), { force: true });
    }
}
for (const name of ["ic_launcher.xml", "ic_launcher_round.xml"]) {
    fs.rmSync(path.join(ANDROID_RES_DIR, "mipmap-anydpi-v26", name), { force: true });
}

logger.tlog("clean", "website 游戏资源、GAME 数据、元数据、Android assets、桌面图标和 dist 已清理");
