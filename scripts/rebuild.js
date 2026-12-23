import axios from "axios";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import yauzl from "yauzl";
import { fileURLToPath } from "node:url";
import logger from "./depends/logger.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WEBSITE_DIR = path.join(ROOT, "website");
const RES_DIR = path.join(WEBSITE_DIR, "res");
const GAME_JSON_PATH = path.join(RES_DIR, "info.json");
const PROTECTED_WEBSITE_FILES = new Set(["index.html", "game.html", "manager.html", "depends"]);
const TEXT_XML_NS = "urn:tyrano-android:translations:1";

const [baseTag, textsAssetName] = process.argv.slice(2).filter((arg) => arg !== "--");

function fail(message) {
    throw new Error(message);
}

function readGameObject(html) {
    const declaration = /(?:const|let|var)\s+GAME\s*=/g;
    let match;

    while ((match = declaration.exec(html)) !== null) {
        const start = html.indexOf("{", match.index + match[0].length);
        if (start < 0) continue;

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
                if (depth === 0) {
                    const serialized = html.slice(start, index + 1);
                    if (serialized !== "{}") return serialized;
                    break;
                }
            }
        }
    }

    return null;
}

function normalizeZipPath(name) {
    return name.replace(/[\\/]+/g, "/").replace(/^\/+/, "");
}

function safeRelativePath(relative) {
    if (!relative || path.isAbsolute(relative) || relative.includes(":")) return false;
    return !relative.split("/").some((segment) => segment === ".." || segment === "");
}

function extractApkAssets(apkPath, destination) {
    return new Promise((resolve, reject) => {
        yauzl.open(apkPath, { lazyEntries: true, decodeStrings: true }, (openError, zipFile) => {
            if (openError) return reject(openError);

            let finished = false;
            const failOnce = (error) => {
                if (finished) return;
                finished = true;
                zipFile.close();
                reject(error);
            };

            zipFile.on("entry", (entry) => {
                const normalized = normalizeZipPath(entry.fileName);
                if (!normalized.startsWith("assets/")) {
                    zipFile.readEntry();
                    return;
                }

                const relative = normalized.slice("assets/".length);
                if (/\/$/.test(entry.fileName) || !safeRelativePath(relative)) {
                    logger.twarn("跳过 APK 中不安全或不合法的 assets 路径:", entry.fileName);
                    zipFile.readEntry();
                    return;
                }

                if (relative === "dexopt" || relative.startsWith("dexopt/")) {
                    zipFile.readEntry();
                    return;
                }

                const target = path.resolve(destination, ...relative.split("/"));
                if (!target.startsWith(`${path.resolve(destination)}${path.sep}`)) {
                    logger.twarn("跳过 APK 中越界的 assets 路径:", entry.fileName);
                    zipFile.readEntry();
                    return;
                }

                zipFile.openReadStream(entry, (streamError, stream) => {
                    if (streamError) return failOnce(streamError);

                    fs.mkdirSync(path.dirname(target), { recursive: true });
                    const output = fs.createWriteStream(target);
                    output.on("finish", () => zipFile.readEntry());
                    output.on("error", failOnce);
                    stream.on("error", failOnce);
                    stream.pipe(output);
                });
            });

            zipFile.on("end", () => {
                if (finished) return;
                finished = true;
                resolve();
            });
            zipFile.on("error", failOnce);
            zipFile.readEntry();
        });
    });
}

function cleanWebsiteOutput() {
    for (const entry of fs.readdirSync(WEBSITE_DIR, { withFileTypes: true })) {
        if (PROTECTED_WEBSITE_FILES.has(entry.name)) continue;
        fs.rmSync(path.join(WEBSITE_DIR, entry.name), { recursive: true, force: true });
    }
}

function copyExtractedAssets(extractedAssetsDir) {
    fs.cpSync(extractedAssetsDir, WEBSITE_DIR, {
        recursive: true,
        force: true,
        filter(source) {
            const relative = path.relative(extractedAssetsDir, source).split(path.sep).join("/");
            if (relative === "index.html" || relative === "game.html" || relative === "manager.html") return false;
            if (relative === "depends" || relative.startsWith("depends/")) return false;
            return !source.split(path.sep).includes(".DS_Store");
        }
    });
}

function moveRootResourcesToRes() {
    fs.mkdirSync(RES_DIR, { recursive: true });
    for (const entry of fs.readdirSync(WEBSITE_DIR, { withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const name = entry.name;
        const isResFile = name === "info.json"
            || name === "texts.xml"
            || name === "avatar.jpeg"
            || name.toLowerCase().endsWith(".png");
        if (!isResFile) continue;
        fs.renameSync(path.join(WEBSITE_DIR, name), path.join(RES_DIR, name));
    }
}

async function getReleaseByTag(tag) {
    const repository = process.env.GITHUB_REPOSITORY;
    if (!repository) fail("缺少 GITHUB_REPOSITORY 环境变量。");

    const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
    if (!token) fail("缺少 GITHUB_TOKEN 环境变量。");

    const response = await axios.get(
        `https://api.github.com/repos/${repository}/releases/tags/${encodeURIComponent(tag)}`,
        {
            headers: {
                Authorization: `Bearer ${token}`,
                Accept: "application/vnd.github+json",
                "X-GitHub-Api-Version": "2022-11-28"
            },
            timeout: 60_000
        }
    );
    return response.data;
}

async function downloadAsset(asset, destination) {
    const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
    const response = await axios.get(asset.url, {
        responseType: "stream",
        headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/octet-stream",
            "X-GitHub-Api-Version": "2022-11-28"
        },
        timeout: 120_000
    });

    await new Promise((resolve, reject) => {
        fs.mkdirSync(path.dirname(destination), { recursive: true });
        const output = fs.createWriteStream(destination);
        output.on("finish", resolve);
        output.on("error", reject);
        response.data.on("error", reject);
        response.data.pipe(output);
    });
}

function validateTextsXml(file, expectedGameId) {
    if (!fs.existsSync(file)) fail(`缺少 texts.xml: ${file}`);

    const xml = fs.readFileSync(file, "utf8");
    if (!xml.trim()) fail("texts.xml 内容为空。");
    if (!xml.includes("<gameTranslationCatalog")) fail("texts.xml 根节点不是 gameTranslationCatalog。");
    if (!xml.includes(`xmlns="${TEXT_XML_NS}"`)) fail("texts.xml 的命名空间不正确。");
    if (!xml.includes(`gameId="${expectedGameId}"`)) fail(`texts.xml 的 gameId 与游戏 ${expectedGameId} 不一致。`);
    if (!xml.includes('sourceLanguage="ja"')) fail("texts.xml 的 sourceLanguage 不是 ja。");

    return xml;
}

function writeGitHubOutput(gameId) {
    const outputPath = process.env.GITHUB_OUTPUT;
    if (!outputPath) return;
    fs.appendFileSync(outputPath, `game_id=${gameId}\n`, "utf8");
}

async function main() {
    if (!baseTag) {
        fail("用法: node scripts/rebuild.js <base_tag> [texts_asset_name]");
    }

    const currentIndexPath = path.join(WEBSITE_DIR, "index.html");
    const currentGamePath = path.join(WEBSITE_DIR, "game.html");
    const currentManagerPath = path.join(WEBSITE_DIR, "manager.html");
    if (!fs.existsSync(currentIndexPath) || !fs.existsSync(currentGamePath) || !fs.existsSync(currentManagerPath)) {
        fail("当前仓库缺少 website/index.html、website/game.html 或 website/manager.html 模板。");
    }

    logger.tlog("update", "base tag", baseTag);
    const release = await getReleaseByTag(baseTag);
    const apkAsset = release.assets?.find((asset) => asset.name.toLowerCase().endsWith(".apk"));
    if (!apkAsset) fail(`Release ${baseTag} 中未找到 APK 资产。`);

    const textsAsset = textsAssetName
        ? release.assets?.find((asset) => asset.name === textsAssetName)
        : null;
    if (textsAssetName && !textsAsset) {
        fail(`Release ${baseTag} 中未找到 texts 资产: ${textsAssetName}`);
    }

    const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), `novelgame-update-${baseTag}-`));
    try {
        const apkPath = path.join(tempDirectory, "base.apk");
        const extractedAssetsDir = path.join(tempDirectory, "assets");

        logger.tlog("update", "download", apkAsset.name);
        await downloadAsset(apkAsset, apkPath);

        logger.tlog("update", "extract", "assets/**");
        await extractApkAssets(apkPath, extractedAssetsDir);

        const oldGameCandidates = [
            path.join(extractedAssetsDir, "res", "info.json"),
            path.join(extractedAssetsDir, "info.json")
        ];
        const oldGamePath = oldGameCandidates.find((candidate) => fs.existsSync(candidate));
        let game;
        if (oldGamePath) {
            const oldGameRelative = path.relative(extractedAssetsDir, oldGamePath).split(path.sep).join("/");
            try {
                game = JSON.parse(fs.readFileSync(oldGamePath, "utf8"));
            } catch {
                fail(`旧 assets/${oldGameRelative} 不是有效 JSON。`);
            }
        } else {
            const oldIndexPath = path.join(extractedAssetsDir, "index.html");
            if (!fs.existsSync(oldIndexPath)) {
                fail("旧 APK 的 assets 中未找到 res/info.json、info.json 或 index.html。");
            }
            const serializedGame = readGameObject(fs.readFileSync(oldIndexPath, "utf8"));
            if (!serializedGame) fail("旧 assets/index.html 中未找到 GAME 对象。");
            try {
                game = JSON.parse(serializedGame);
            } catch {
                fail("旧 assets/index.html 中的 GAME 对象不是有效 JSON。");
            }
        }

        const gameId = Number(game.id);
        if (!Number.isSafeInteger(gameId) || gameId <= 0) {
            fail("旧 GAME 对象中的游戏 ID 无效。");
        }

        cleanWebsiteOutput();
        copyExtractedAssets(extractedAssetsDir);
        moveRootResourcesToRes();

        if (textsAsset) {
            const uploadedTextsPath = path.join(tempDirectory, "uploaded-texts.xml");
            logger.tlog("update", "download", textsAsset.name);
            await downloadAsset(textsAsset, uploadedTextsPath);
            fs.copyFileSync(uploadedTextsPath, path.join(RES_DIR, "texts.xml"));
        }

        validateTextsXml(path.join(RES_DIR, "texts.xml"), gameId);

        fs.writeFileSync(GAME_JSON_PATH, `${JSON.stringify(game, null, 2)}\n`, "utf8");

        writeGitHubOutput(gameId);

        logger.tlog("update", "done", {
            baseTag,
            gameId,
            textsSource: textsAsset ? textsAsset.name : "base apk"
        });
    } finally {
        fs.rmSync(tempDirectory, { recursive: true, force: true });
    }
}

main().catch((error) => {
    logger.terror(error?.stack ?? error);
    process.exitCode = 1;
});
