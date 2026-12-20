import * as asar from "@electron/asar";
import yauzl from "yauzl";
import axios from "axios";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import logger from "./depends/logger.js";
import { KagParser, MAP_TAGS } from "./depends/parser.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WEBSITE_DIR = path.join(ROOT, "website");
const DATA_DIR = path.join(WEBSITE_DIR, "data");
const SCENARIO_DIR = path.join(DATA_DIR, "scenario");
const TEXTS_XML_PATH = path.join(WEBSITE_DIR, "texts.xml");
const METADATA_PATH = path.join(ROOT, "game-metadata.json");

const STAGES = new Set(["all", "metadata", "prepare", "texts"]);
const args = process.argv.slice(2);
const stage = STAGES.has(args[0]) ? args[0] : "all";
const gameId = STAGES.has(args[0]) ? args[1] : args[0];
const sourceArchive = STAGES.has(args[0]) ? args[2] : args[1];

const languageList = ["en", "zh-hans", "zh-hant", "ko", "ru", "de", "fr", "es", "pt-br", "ja"];
const translationLanguages = languageList.filter((language) => language !== "ja");
const TRANSLATION_CHECK_URL = "https://novelgame.jp/trans/api_check_trans";
const TRANSLATION_GET_URL = "https://novelgame.jp/trans/api_get_trans";
const TRANSLATION_INTERVAL_MS = 500;
const TEXT_XML_NS = "urn:tyrano-android:translations:1";
const protectedWebsiteFiles = new Set(["index.html", "game.html", "strings.json"]);

// 运行时按列表替换 website 中已存在的游戏文件；源文件在脚本运行时读取。
const FILE_REPLACEMENTS = [
    {
        target: path.join("data", "scenario", "novecole.ks"),
        source: path.join(ROOT, "scripts", "replacements", "novecole.ks")
    }
];

function requireGameId(value) {
    if (!value || !/^\d+$/.test(String(value))) {
        throw new Error("用法: node scripts/build.js [all|metadata|prepare|texts] <game_id> [source_archive.zip]");
    }
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed) || parsed <= 0) {
        throw new Error(`无效的游戏 ID: ${value}`);
    }
    return parsed;
}

function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0) return "--";
    const units = ["B", "KB", "MB", "GB"];
    let value = bytes;
    let index = 0;
    while (value >= 1024 && index < units.length - 1) {
        value /= 1024;
        index++;
    }
    return `${value.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

function formatEta(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return "--:--";
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = Math.floor(seconds % 60);
    return `${minutes}:${remainingSeconds.toString().padStart(2, "0")}`;
}

function renderProgress(received, total, speed) {
    const width = 28;
    const ratio = total > 0 ? Math.min(received / total, 1) : 0;
    const filled = Math.round(width * ratio);
    const bar = "█".repeat(filled) + "·".repeat(width - filled);
    const percent = (ratio * 100).toFixed(1);
    const detail = total > 0
        ? `${formatBytes(received)} / ${formatBytes(total)}  ${formatBytes(speed)}/s  剩余 ${formatEta((total - received) / Math.max(speed, 1))}`
        : `${formatBytes(received)}  ${formatBytes(speed)}/s`;
    process.stdout.write(`\r  下载中 [${bar}] ${percent}%  ${detail}   `);
}

async function getGameArchiveDownloadInfo(id) {
    const response = await axios.get(`https://novelgame.jp/games/download/win/${id}`, {
        headers: { Referer: "https://novelgame.jp/" },
        timeout: 60_000
    });
    const html = String(response.data);

    const urlMatch = html.match(/<a\s+href="([^"]+)"\s+class="primaryBtn">ダウンロードする<\/a>/i);
    if (!urlMatch?.[1]) {
        throw new Error(`无法从 novelgame.jp 游戏资源包页面解析游戏 ${id} 的下载地址。`);
    }

    return {
        id,
        url: new URL(urlMatch[1], "https://novelgame.jp/").href,
        icon: `https://novelgame.jp/files/icon/${id}_pwa_icon.png`
    };
}

async function getGameInfoById(id) {
    const extras = {};

    async function fetchLanguage(language) {
        const response = await axios.get(
            `https://novelgame.jp/games/show/${id}?lang=${language.toUpperCase()}`,
            { timeout: 60_000 }
        );
        const html = String(response.data);

        const keywords = html.match(/<meta\s+name='keywords'\s+content='([^']*)'\s*\/>/i);
        const description = html.match(/<meta\s+name="description"\s+content="([^"]*)"\s*>/i);
        const cover = html.match(/<meta\s+property="og:image"\s+content="([^"]*)"\s*>/i);
        const detail = html.match(/<div\s+class="gameDetailInfo">\s*([\s\S]*?)<p/i);
        const avatar = html.match(/<img\s+class="user_img"\s+src="([^"]*)"\s+alt="([^"]*)"\s*>/i);

        if (!keywords?.[1]) {
            throw new Error(`游戏 ${id} 的 ${language} 页面未找到标题元数据。`);
        }

        extras.cover ??= cover?.[1] ?? "";
        extras.description ??= description?.[1] ?? "";

        if (avatar) {
            extras.avatar ??= new URL(avatar[1], "https://novelgame.jp/").href;
            extras.author ??= avatar[2];
            const authorId = avatar[1].match(/\d+/);
            extras.author_id ??= authorId ? Number(authorId[0]) : null;
        }

        const textDetail = (detail?.[1] ?? "")
            .trim()
            .replaceAll("\r\n", "")
            .replace(/<br\s*\/?>/gi, "\n")
            .replace(/<[^>]+>/g, "");

        return {
            language,
            title: keywords[1].split(",")[0].trim(),
            detail: textDetail
        };
    }

    const settled = await Promise.allSettled(languageList.map(fetchLanguage));
    const fulfilled = settled
        .filter((item) => item.status === "fulfilled")
        .map((item) => item.value);

    for (const item of settled) {
        if (item.status === "rejected") logger.twarn(
            "game_info failed:", item.reason?.message ?? item.reason
        );
    }
    if (fulfilled.length === 0) throw new Error("无法获取任何语言的游戏信息。");

    const localized = Object.fromEntries(
        fulfilled.map(({ language, ...value }) => [language, value])
    );
    return { ...localized, id, ...extras };
}

function downloadFile(url, destination, headers = {}, onProgress = null) {
    return new Promise((resolve, reject) => {
        axios.get(url, { responseType: "stream", headers, timeout: 120_000 })
            .then((response) => {
                fs.mkdirSync(path.dirname(destination), { recursive: true });
                const output = fs.createWriteStream(destination);
                const total = Number(response.headers["content-length"]) || 0;
                let received = 0;
                let lastRender = 0;
                const startedAt = Date.now();

                response.data.on("data", (chunk) => {
                    received += chunk.length;
                    if (!onProgress) return;
                    const now = Date.now();
                    if (now - lastRender < 120 && received < total) return;
                    lastRender = now;
                    const elapsed = Math.max((now - startedAt) / 1000, 0.001);
                    onProgress(received, total, received / elapsed);
                });

                output.on("finish", () => {
                    if (onProgress) {
                        const elapsed = Math.max((Date.now() - startedAt) / 1000, 0.001);
                        onProgress(received, total, received / elapsed);
                        process.stdout.write("\n");
                    }
                    resolve();
                });
                output.on("error", reject);
                response.data.on("error", reject);
                response.data.pipe(output);
            })
            .catch(reject);
    });
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
const JPEG_SIGNATURE = Buffer.from([0xFF, 0xD8, 0xFF]);
const GIF_SIGNATURE = Buffer.from([0x47, 0x49, 0x46, 0x38]);
const BMP_SIGNATURE = Buffer.from([0x42, 0x4D]);

function readFileHeader(filePath, length) {
    const handle = fs.openSync(filePath, "r");
    try {
        const header = Buffer.alloc(length);
        const bytesRead = fs.readSync(handle, header, 0, length, 0);
        return bytesRead === length ? header : Buffer.alloc(0);
    } finally {
        fs.closeSync(handle);
    }
}

function assertNonEmptyFile(filePath, label) {
    if (fs.statSync(filePath).size === 0) throw new Error(`${label} 下载结果为空: ${filePath}`);
}

function assertPngFile(filePath, label) {
    assertNonEmptyFile(filePath, label);
    const header = readFileHeader(filePath, PNG_SIGNATURE.length);
    if (!header.equals(PNG_SIGNATURE)) throw new Error(`${label} 不是有效的 PNG 文件: ${filePath}`);
}

function assertImageFile(filePath, label) {
    assertNonEmptyFile(filePath, label);
    const header = readFileHeader(filePath, 8);
    const valid = header.equals(PNG_SIGNATURE)
        || header.subarray(0, JPEG_SIGNATURE.length).equals(JPEG_SIGNATURE)
        || header.subarray(0, GIF_SIGNATURE.length).equals(GIF_SIGNATURE)
        || header.subarray(0, BMP_SIGNATURE.length).equals(BMP_SIGNATURE);
    if (!valid) throw new Error(`${label} 不是有效的图片文件: ${filePath}`);
}

function isInsideDirectory(root, target) {
    const relative = path.relative(root, target);
    return relative !== "" && !relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative);
}

function unzip(zipPath, destinationDirectory) {
    return new Promise((resolve, reject) => {
        yauzl.open(zipPath, { lazyEntries: true, decodeStrings: true }, (openError, zipFile) => {
            if (openError) return reject(openError);
            const root = path.resolve(destinationDirectory);
            let finished = false;

            const fail = (error) => {
                if (finished) return;
                finished = true;
                zipFile.close();
                reject(error);
            };

            zipFile.on("entry", (entry) => {
                const portableName = entry.fileName.replace(/[\\/]+/g, path.sep);
                const target = path.resolve(root, portableName);
                if (target !== root && !isInsideDirectory(root, target)) {
                    logger.twarn("跳过 ZIP 中不安全的路径:", entry.fileName);
                    zipFile.readEntry();
                    return;
                }

                if (/[\\/]$/.test(entry.fileName)) {
                    fs.mkdirSync(target, { recursive: true });
                    zipFile.readEntry();
                    return;
                }

                fs.mkdirSync(path.dirname(target), { recursive: true });
                zipFile.openReadStream(entry, (streamError, stream) => {
                    if (streamError) return fail(streamError);
                    const output = fs.createWriteStream(target);
                    output.on("finish", () => zipFile.readEntry());
                    output.on("error", fail);
                    stream.on("error", fail);
                    stream.pipe(output);
                });
            });
            zipFile.on("end", () => {
                if (finished) return;
                finished = true;
                resolve();
            });
            zipFile.on("error", fail);
            zipFile.readEntry();
        });
    });
}

function findFile(directory, wantedName) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const current = path.join(directory, entry.name);
        if (entry.isDirectory()) {
            const found = findFile(current, wantedName);
            if (found) return found;
        } else if (entry.isFile() && entry.name.toLowerCase() === wantedName.toLowerCase()) {
            return current;
        }
    }
    return null;
}

function cleanWebsiteOutput() {
    if (!fs.existsSync(WEBSITE_DIR)) throw new Error("website/ 目录不存在。");
    for (const entry of fs.readdirSync(WEBSITE_DIR, { withFileTypes: true })) {
        if (protectedWebsiteFiles.has(entry.name)) continue;
        fs.rmSync(path.join(WEBSITE_DIR, entry.name), { recursive: true, force: true });
    }
}

function safeAsarTarget(baseDirectory, relativePath) {
    const normalized = relativePath.replace(/\\/g, "/").replace(/^\/+/, "");
    if (!normalized || normalized.split("/").some((part) =>
        part === ".." || part === "" || part.includes(":") || part.includes("\0")
    )) {
        return null;
    }
    const target = path.resolve(baseDirectory, ...normalized.split("/"));
    return isInsideDirectory(baseDirectory, target) ? target : null;
}

function restoreGamePlaceholder(html) {
    const restored = html.replace(/const GAME = \{[\s\S]*?\n\s*\};/, "const GAME = {};");
    if (!restored.includes("const GAME = {};")) {
        throw new Error("website/index.html 中未找到 const GAME = {}; 注入占位符。");
    }
    return restored;
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function sha256Hex(value) {
    return crypto.createHash("sha256").update(value).digest("hex");
}

function shortId(parts) {
    return `e${crypto.createHash("sha1").update(parts.join("\u001f")).digest("hex").slice(0, 16)}`;
}

function escapeXml(value) {
    return String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&apos;");
}

function trimTranslation(value) {
    if (!value) return "";
    return String(value).replace(/^\s+|\s+$/g, "");
}

function walkKsFiles(directory) {
    const result = [];
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const current = path.join(directory, entry.name);
        if (entry.isDirectory()) result.push(...walkKsFiles(current));
        else if (entry.isFile() && entry.name.endsWith(".ks")) result.push(current);
    }
    return result;
}

function scenarioNameFor(file) {
    const base = file.startsWith(`${SCENARIO_DIR}${path.sep}`) ? SCENARIO_DIR : DATA_DIR;
    return path.relative(base, file).split(path.sep).join("/");
}

function buildLineMaps(array_s) {
    const text = new Map();
    const tag = new Map();

    for (const item of array_s) {
        if (item.name === "text" && typeof item.pm?.val === "string") {
            if (!text.has(item.pm.val)) text.set(item.pm.val, []);
            if (!text.get(item.pm.val).includes(item.line)) text.get(item.pm.val).push(item.line);
        }

        const pm_names = MAP_TAGS[item.name];
        if (!pm_names) continue;

        for (const pm_name of pm_names) {
            const value = item.pm?.[pm_name];
            if (typeof value !== "string") continue;

            const key = `${item.name}\u001f${pm_name}\u001f${value}`;
            if (!tag.has(key)) tag.set(key, []);
            if (!tag.get(key).includes(item.line)) tag.get(key).push(item.line);
        }
    }

    return { text, tag };
}

function hasTranslatableContent(scene) {
    if (Object.keys(scene.scenario).length > 0) return true;
    if (Object.keys(scene.chara).length > 0) return true;
    if (Object.keys(scene.image).length > 0) return true;

    for (const tagName of Object.keys(scene.tag)) {
        for (const paramName of Object.keys(scene.tag[tagName])) {
            if (Object.keys(scene.tag[tagName][paramName]).length > 0) return true;
        }
    }
    return false;
}

async function postTranslationForm(url, form) {
    const response = await axios.post(url, form.toString(), {
        headers: {
            "Content-Type": "application/x-www-form-urlencoded;charset=utf-8",
            "Accept": "application/json, text/plain, */*",
            "Referer": "https://novelgame.jp/"
        },
        timeout: 60_000,
        responseType: "text"
    });
    const raw = typeof response.data === "string" ? response.data : JSON.stringify(response.data);
    try {
        return JSON.parse(raw);
    } catch {
        throw new Error(`翻译接口返回非 JSON: ${raw.slice(0, 200)}`);
    }
}

async function checkTranslation(id, scenario, lang) {
    const form = new URLSearchParams({
        game_id: String(id),
        scenario,
        lang: lang.toUpperCase()
    });
    const json = await postTranslationForm(TRANSLATION_CHECK_URL, form);
    return json && typeof json === "object" ? json.data ?? null : null;
}

async function getTranslation(id, scenario, lang, scene) {
    const form = new URLSearchParams({
        work_id: String(id),
        scenario,
        lang: lang.toUpperCase(),
        map_trans: JSON.stringify(scene)
    });
    const json = await postTranslationForm(TRANSLATION_GET_URL, form);
    return json && typeof json === "object" ? json.data ?? null : null;
}

function asObject(value) {
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function collectTranslations(target, sourceKeys, payload) {
    for (const source of sourceKeys) {
        const translated = payload[source];
        if (typeof translated === "string" && translated) target[source] = translated;
    }
}

function normalizeTranslationData(data, item, translationStore, lang) {
    const languageStore = translationStore[lang];
    const response = asObject(data);
    const arrayScenario = asObject(response.array_scenario);
    const scenarioPayload = Object.prototype.hasOwnProperty.call(arrayScenario, "scenario")
        ? asObject(arrayScenario.scenario)
        : arrayScenario;
    const tagPayload = asObject(arrayScenario.tag);
    const charaPayload = { ...asObject(arrayScenario.chara), ...asObject(response.array_chara) };
    const imagePayload = { ...asObject(arrayScenario.image), ...asObject(response.array_image) };

    const sceneTranslations = { scenario: {}, tag: {} };
    languageStore.scenes[item.file] = sceneTranslations;

    collectTranslations(
        sceneTranslations.scenario,
        Object.keys(item.scene.scenario),
        scenarioPayload
    );

    for (const tagName of Object.keys(item.scene.tag)) {
        for (const paramName of Object.keys(item.scene.tag[tagName])) {
            const sourcePayload = asObject(asObject(tagPayload[tagName])[paramName]);
            const tagStore = sceneTranslations.tag[tagName] ??= {};
            const paramStore = tagStore[paramName] ??= {};

            collectTranslations(
                paramStore,
                Object.keys(item.scene.tag[tagName][paramName]),
                sourcePayload
            );
        }
    }

    for (const source of Object.keys(item.scene.chara)) {
        const translated = trimTranslation(charaPayload[source]);
        if (translated) languageStore.charas[source] = translated;
    }

    for (const source of Object.keys(item.scene.image)) {
        const translated = imagePayload[source];
        if (typeof translated === "string" && translated) languageStore.images[source] = translated;
    }
}

function writeTranslations(out, indent, translations) {
    const pad = (level) => "    ".repeat(level);

    out.push(`${pad(indent)}<translations>`);
    for (const lang of translationLanguages) {
        const translated = translations[lang];
        if (typeof translated !== "string" || !translated) continue;

        out.push(
            `${pad(indent + 1)}<translation lang="${lang}" status="translated" source="api" xml:space="preserve">${escapeXml(translated)}</translation>`
        );
    }
    out.push(`${pad(indent)}</translations>`);
}

function writeOccurrences(out, indent, lines) {
    if (!lines?.length) return;
    const pad = (level) => "    ".repeat(level);

    out.push(`${pad(indent)}<occurrences>`);
    for (const line of lines) {
        out.push(`${pad(indent + 1)}<occurrence line="${line}"/>`);
    }
    out.push(`${pad(indent)}</occurrences>`);
}

function writeEntry(out, indent, name, attributes, source, translations, lines) {
    const pad = (level) => "    ".repeat(level);
    const attrs = [];
    for (const [key, value] of Object.entries(attributes)) {
        if (value === undefined || value === null || value === "") continue;
        attrs.push(` ${key}="${escapeXml(value)}"`);
    }

    out.push(`${pad(indent)}<${name}${attrs.join("")}>`);
    out.push(`${pad(indent + 1)}<source xml:space="preserve">${escapeXml(source)}</source>`);
    writeTranslations(out, indent + 1, translations);
    writeOccurrences(out, indent + 1, lines);
    out.push(`${pad(indent)}</${name}>`);
}

function translationsFor(getter) {
    const result = {};
    for (const lang of translationLanguages) result[lang] = getter(lang);
    return result;
}

function buildTranslationXml(id, scenes, charaSources, imageSources, translationStore, sourceHash) {
    const out = [];
    const pad = (level) => "    ".repeat(level);

    out.push(`<?xml version="1.0" encoding="utf-8"?>`);
    out.push(
        `<gameTranslationCatalog xmlns="${TEXT_XML_NS}" schemaVersion="1.0" gameId="${id}" sourceLanguage="ja" generatedAt="${new Date().toISOString()}" sourceHash="${sourceHash}" generator="scripts/build.js">`
    );

    out.push(`${pad(1)}<targetLanguages>`);
    for (const lang of translationLanguages) {
        out.push(`${pad(2)}<language code="${lang}"/>`);
    }
    out.push(`${pad(1)}</targetLanguages>`);

    out.push(`${pad(1)}<sharedEntries>`);

    out.push(`${pad(2)}<charaEntries>`);
    for (const [source, info] of charaSources) {
        writeEntry(
            out,
            3,
            "charaEntry",
            { id: info.id },
            source,
            translationsFor((lang) => translationStore[lang].charas[source]),
            null
        );
    }
    out.push(`${pad(2)}</charaEntries>`);

    out.push(`${pad(2)}<imageEntries>`);
    for (const [source, info] of imageSources) {
        writeEntry(
            out,
            3,
            "imageEntry",
            { id: info.id, filename: info.filename },
            source,
            translationsFor((lang) => translationStore[lang].images[source]),
            null
        );
    }
    out.push(`${pad(2)}</imageEntries>`);

    out.push(`${pad(1)}</sharedEntries>`);
    out.push(`${pad(1)}<scenarios>`);

    for (const item of scenes) {
        out.push(`${pad(2)}<scenario file="${escapeXml(item.file)}" sha256="${item.sha256}">`);

        out.push(`${pad(3)}<textEntries>`);
        for (const source of Object.keys(item.scene.scenario)) {
            const lines = item.lines.text.get(source);
            writeEntry(
                out,
                4,
                "textEntry",
                { id: shortId(["text", item.file, source]), line: lines?.[0] ?? "" },
                source,
                translationsFor((lang) => translationStore[lang].scenes[item.file]?.scenario?.[source]),
                lines
            );
        }
        out.push(`${pad(3)}</textEntries>`);

        out.push(`${pad(3)}<tagEntries>`);
        for (const tagName of Object.keys(item.scene.tag)) {
            for (const paramName of Object.keys(item.scene.tag[tagName])) {
                for (const source of Object.keys(item.scene.tag[tagName][paramName])) {
                    const lines = item.lines.tag.get(`${tagName}\u001f${paramName}\u001f${source}`);
                    writeEntry(
                        out,
                        4,
                        "tagEntry",
                        {
                            id: shortId(["tag", item.file, tagName, paramName, source]),
                            tag: tagName,
                            param: paramName,
                            line: lines?.[0] ?? ""
                        },
                        source,
                        translationsFor((lang) => translationStore[lang].scenes[item.file]?.tag?.[tagName]?.[paramName]?.[source]),
                        lines
                    );
                }
            }
        }
        out.push(`${pad(3)}</tagEntries>`);

        const charaKeys = Object.keys(item.scene.chara);
        if (charaKeys.length > 0) {
            out.push(`${pad(3)}<charaRefs>`);
            for (const source of charaKeys) {
                out.push(`${pad(4)}<entryRef ref="${charaSources.get(source).id}"/>`);
            }
            out.push(`${pad(3)}</charaRefs>`);
        }

        const imageKeys = Object.keys(item.scene.image);
        if (imageKeys.length > 0) {
            out.push(`${pad(3)}<imageRefs>`);
            for (const source of imageKeys) {
                out.push(`${pad(4)}<entryRef ref="${imageSources.get(source).id}"/>`);
            }
            out.push(`${pad(3)}</imageRefs>`);
        }

        out.push(`${pad(2)}</scenario>`);
    }

    out.push(`${pad(1)}</scenarios>`);
    out.push(`</gameTranslationCatalog>`);

    return `${out.join("\n")}\n`;
}

async function stageTexts(id) {
    logger.tlog("stage", "texts", id);

    if (!fs.existsSync(SCENARIO_DIR)) {
        throw new Error("website/data/scenario 不存在，请先运行 prepare 阶段。");
    }

    const ksFiles = walkKsFiles(WEBSITE_DIR).sort();
    if (ksFiles.length === 0) throw new Error("website 下未找到 .ks 文件。");

    const parser = new KagParser();
    const scenes = [];
    let sourceConcat = "";

    for (const file of ksFiles) {
        const text = fs.readFileSync(file, "utf8");
        const scenario = scenarioNameFor(file);
        const parsed = parser.parse(text, scenario);
        const scene = parser.makeMapScene(scenario, parsed.array_s);

        scenes.push({
            file: scenario,
            text,
            sha256: sha256Hex(text),
            scene,
            lines: buildLineMaps(parsed.array_s)
        });
        sourceConcat += text;
    }

    const charaSources = new Map();
    const imageSources = new Map();

    for (const item of scenes) {
        for (const source of Object.keys(item.scene.chara)) {
            if (!charaSources.has(source)) charaSources.set(source, { id: shortId(["chara", source]) });
        }
        for (const source of Object.keys(item.scene.image)) {
            if (!imageSources.has(source)) {
                imageSources.set(source, {
                    id: shortId(["image", source]),
                    filename: parser.mapTmpImage[source] || ""
                });
            }
        }
    }

    const translationStore = Object.fromEntries(
        translationLanguages.map((lang) => [lang, { scenes: {}, charas: {}, images: {} }])
    );
    for (const lang of translationLanguages) {
        for (const item of scenes) {
            translationStore[lang].scenes[item.file] = { scenario: {}, tag: {} };
        }
    }

    const translatableScenes = scenes.filter((item) => hasTranslatableContent(item.scene));

    for (const [index, item] of translatableScenes.entries()) {
        if (index > 0) await sleep(TRANSLATION_INTERVAL_MS);
        logger.tlog("texts", `${index + 1}/${translatableScenes.length}`, item.file, translationLanguages.join(","));

        const settled = await Promise.allSettled(translationLanguages.map(async (lang) => {
            let data = null;
            try {
                const checked = await checkTranslation(id, item.file, lang);
                data = checked?.hit === true
                    ? checked
                    : await getTranslation(id, item.file, lang, item.scene);
            } catch (error) {
                logger.twarn("texts", item.file, lang, error?.message ?? error);
                return null;
            }

            if (!data) return null;
            if (data.err_msg) {
                logger.twarn("texts", item.file, lang, data.err_msg);
                return null;
            }
            return { lang, data };
        }));

        for (const result of settled) {
            if (result.status === "fulfilled" && result.value) {
                normalizeTranslationData(result.value.data, item, translationStore, result.value.lang);
            }
        }
    }

    const sourceHash = sha256Hex(sourceConcat);
    const xml = buildTranslationXml(id, scenes, charaSources, imageSources, translationStore, sourceHash);
    fs.writeFileSync(TEXTS_XML_PATH, xml, "utf8");

    logger.tlog("texts", "saved", TEXTS_XML_PATH);
    logger.tlog("texts", `scenarios=${scenes.length} queried=${translatableScenes.length} skipped=${scenes.length - translatableScenes.length}`);
}

async function stageMetadata(id) {
    logger.tlog("stage", "metadata", id);
    const [gameInfo, downloadInfo] = await Promise.all([
        getGameInfoById(id),
        getGameArchiveDownloadInfo(id)
    ]);
    const metadata = { game_info: gameInfo, download_info: downloadInfo };
    fs.writeFileSync(METADATA_PATH, `${JSON.stringify(metadata, null, 2)}\n`, "utf8");
    logger.tinfo("游戏标题:", gameInfo.ja?.title || gameInfo.en?.title || `NovelGame ${id}`);
    logger.tlog("metadata", "saved to", METADATA_PATH);
    return metadata;
}

async function stagePrepare(id, localSourceArchive, metadata) {
    logger.tlog("stage", "prepare", id);
    if (Number(metadata.game_info?.id) !== id || Number(metadata.download_info?.id) !== id) {
        throw new Error("game-metadata.json 中的游戏 ID 与输入 ID 不一致。");
    }

    const templateIndexPath = path.join(WEBSITE_DIR, "index.html");
    const templateGamePath = path.join(WEBSITE_DIR, "game.html");
    if (!fs.existsSync(templateIndexPath) || !fs.existsSync(templateGamePath)) {
        throw new Error("website/index.html 或 website/game.html 模板缺失。");
    }

    // Allow repeat builds in the same checkout: put the GAME object back to its placeholder.
    const templateHtml = restoreGamePlaceholder(fs.readFileSync(templateIndexPath, "utf8"));
    fs.writeFileSync(templateIndexPath, templateHtml, "utf8");
    cleanWebsiteOutput();

    const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), `novelgame-build-${id}-`));
    try {
        let zipPath;
        if (localSourceArchive) {
            zipPath = path.resolve(ROOT, localSourceArchive);
            if (!fs.existsSync(zipPath)) throw new Error(`游戏资源包不存在: ${zipPath}`);
            logger.tlog("download", "使用本地资源包", zipPath);
        } else {
            zipPath = path.join(tempDirectory, "game.zip");
            logger.tlog("download", metadata.download_info.url);
            await downloadFile(
                metadata.download_info.url,
                zipPath,
                { Referer: "https://novelgame.jp/" },
                renderProgress
            );
        }
        logger.tlog("download", "ready");

        const extractedDirectory = path.join(tempDirectory, "extracted");
        fs.mkdirSync(extractedDirectory, { recursive: true });
        await unzip(zipPath, extractedDirectory);
        logger.tlog("unzip", "ready");

        const asarPath = findFile(extractedDirectory, "app.asar");
        if (!asarPath) throw new Error("下载的游戏资源包中未找到 app.asar。");

        // The downloaded archive is only an input container. Keep the browser game files,
        // not the desktop application's entry points or package metadata.
        const excludedRootFiles = new Set([
            "index.html", "game.html", "main.js", "package.json", "preload.js"
        ]);
        let extractedCount = 0;
        let skippedCount = 0;
        const invalidSegmentPattern = /[\u0000-\u001F\u007F<>:|?*"]/;
        for (const packedPath of asar.listPackage(asarPath)) {
            const relative = packedPath.replace(/^[\\/]/, "").replace(/\\/g, "/");
            const isRootDesktopIcon = !relative.includes("/") && /\.(?:ico|icns)$/i.test(relative);
            if (!relative || excludedRootFiles.has(relative) || relative.startsWith("node_modules/") || isRootDesktopIcon) continue;

            if (relative.split("/").some((segment) => invalidSegmentPattern.test(segment))) {
                logger.twarn("跳过 ASAR 中名称不合法的路径:", relative);
                skippedCount++;
                continue;
            }

            const target = safeAsarTarget(WEBSITE_DIR, relative);
            if (!target) {
                logger.twarn("跳过 ASAR 中不安全的路径:", relative);
                skippedCount++;
                continue;
            }

            const info = asar.statFile(asarPath, packedPath.replace(/^[\\/]/, ""));
            if ("files" in info || "link" in info) continue;

            const content = asar.extractFile(asarPath, packedPath.replace(/^[\\/]/, ""));

            fs.mkdirSync(path.dirname(target), { recursive: true });
            fs.writeFileSync(target, content);
            extractedCount++;
        }
        logger.tlog("asar", `${extractedCount} 个文件已提取到 website/，跳过 ${skippedCount} 个`);

        const iconPath = path.join(WEBSITE_DIR, "icon.png");
        await downloadFile(metadata.download_info.icon, iconPath);
        assertPngFile(iconPath, "icon.png");
        logger.tlog("icon", "ready");

        const coverPath = path.join(WEBSITE_DIR, "cover.png");
        await downloadFile(metadata.game_info.cover, coverPath);
        assertImageFile(coverPath, "cover.png");
        logger.tlog("cover", "ready");

        const avatarPath = path.join(WEBSITE_DIR, "avatar.jpeg");
        await downloadFile(metadata.game_info.avatar, avatarPath);
        assertImageFile(avatarPath, "avatar.jpeg");
        logger.tlog("avatar", "ready");

        const configPath = path.join(WEBSITE_DIR, "data", "system", "Config.tjs");
        if (fs.existsSync(configPath)) {
            let config = fs.readFileSync(configPath, "utf8");
            if (config.includes(";configSave=file")) {
                config = config.replace(";configSave=file", ";configSave=webstorage");
                fs.writeFileSync(configPath, config, "utf8");
                logger.tlog("Config.tjs", "configSave -> webstorage");
            } else {
                logger.twarn("Config.tjs 未找到 ;configSave=file，跳过修改");
            }
        } else {
            logger.twarn("ASAR 中未找到 data/system/Config.tjs，跳过存储模式修改");
        }

        for (const { target: relativeTarget, source } of FILE_REPLACEMENTS) {
            const target = path.join(WEBSITE_DIR, relativeTarget);
            if (!fs.existsSync(target)) {
                logger.tdebug("replace", `${relativeTarget} 不存在，跳过`);
                continue;
            }
            if (!fs.existsSync(source)) {
                throw new Error(`替换源文件不存在: ${source}`);
            }
            fs.copyFileSync(source, target);
            logger.tlog("replace", `${relativeTarget} 已替换`);
        }

        const gameData = {
            id,
            author: metadata.game_info.author ?? "",
            author_id: metadata.game_info.author_id ?? null,
            titles: {},
            intros: {}
        };
        for (const language of languageList) {
            gameData.titles[language] = metadata.game_info[language]?.title ?? "";
            gameData.intros[language] = metadata.game_info[language]?.detail ?? "";
        }

        let html = fs.readFileSync(templateIndexPath, "utf8");
        html = restoreGamePlaceholder(html);
        const serialized = JSON.stringify(gameData, null, 4).replace(/</g, "\\u003c");
        html = html.replace("const GAME = {};", () => `const GAME = ${serialized.
            split("\n").map((line, index) => {
                if (index === 0) return line;

                return " ".repeat(8) + line;
            }).join("\n")};`);
        fs.writeFileSync(templateIndexPath, html, "utf8");
        logger.tlog("index.html", `GAME.id=${id} (game_id) 已注入`);

        logger.tlog("prepare", "done");
    } finally {
        fs.rmSync(tempDirectory, { recursive: true, force: true });
    }
}

async function main() {
    const id = requireGameId(gameId);

    if (stage === "metadata") {
        await stageMetadata(id);
        return;
    }

    if (stage === "prepare") {
        if (!fs.existsSync(METADATA_PATH)) {
            throw new Error("缺少 game-metadata.json，请先运行 metadata 阶段。");
        }
        await stagePrepare(id, sourceArchive, JSON.parse(fs.readFileSync(METADATA_PATH, "utf8")));
        return;
    }

    if (stage === "texts") {
        await stageTexts(id);
        return;
    }

    const metadata = await stageMetadata(id);
    await stagePrepare(id, sourceArchive, metadata);
    await stageTexts(id);
}

main().catch((error) => {
    logger.terror(error?.stack ?? error);
    process.exitCode = 1;
});
