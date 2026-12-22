const LANGUAGES = [
    ["en", "English"],
    ["zh-hans", "简体中文"],
    ["zh-hant", "繁體中文"],
    ["ko", "한국어"],
    ["ru", "Русский"],
    ["de", "Deutsch"],
    ["fr", "Français"],
    ["es", "Español"],
    ["pt-br", "Português"],
    ["ja", "日本語"]
];

const htmlLang = {
    "zh-hans": "zh-CN",
    "zh-hant": "zh-Hant",
    "en": "en",
    "ja": "ja",
    "ko": "ko",
    "ru": "ru",
    "de": "de",
    "fr": "fr",
    "es": "es",
    "pt-br": "pt-BR"
};

const UI_TEXTS = {};
const COMPACT_LABELS = {};

const TEXT_XML_NS = "urn:tyrano-android:translations:1";
const LOCALIZATION_LANGS = LANGUAGES.filter(([code]) => code !== "ja").map(([code]) => code);
const LOCALIZATION_TARGETS = ["all", "text", "tag", "image", "chara"];
let localizationStatsPromise = null;
let localizationModalOpen = false;
let localizationTarget = "text";
let savedScrollY = 0;

async function loadUiStrings() {
    const response = await fetch("./depends/index/strings.json");
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const strings = await response.json();
    for (const [key, translations] of Object.entries(strings)) {
        for (const [lang, value] of Object.entries(translations)) {
            if (key === "compactIntroLabel") {
                COMPACT_LABELS[lang] = value;
            } else {
                if (!UI_TEXTS[lang]) UI_TEXTS[lang] = {};
                UI_TEXTS[lang][key] = value;
            }
        }
    }
}

const STORAGE_KEY = "novelgame_launcher_settings";
const VALID_LANGS = new Set(LANGUAGES.map(([code]) => code));

let GAME = {};

async function loadGameData() {
    const response = await fetch("./res/info.json");
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (!data || typeof data !== "object" || Array.isArray(data)) {
        throw new Error("info.json 顶层必须是对象");
    }
    GAME = data;
}

let autoTransSupported = true;
let hasShownNoAutoTransAlert = false;

function mapLocaleTagToLang(tag) {
    if (!tag || typeof tag !== "string") return null;
    const normalized = tag.trim().toLowerCase().replace(/_/g, "-");
    if (!normalized) return null;
    if (VALID_LANGS.has(normalized)) return normalized;
    if (normalized.startsWith("zh")) {
        if (
            normalized.includes("hant") ||
            normalized.endsWith("-tw") ||
            normalized.endsWith("-hk") ||
            normalized.endsWith("-mo")
        ) {
            return VALID_LANGS.has("zh-hant") ? "zh-hant" : "zh-hans";
        }
        return VALID_LANGS.has("zh-hans") ? "zh-hans" : "zh-hant";
    }
    if (normalized.startsWith("pt")) {
        return VALID_LANGS.has("pt-br") ? "pt-br" : "en";
    }
    const primary = normalized.split("-")[0];
    return VALID_LANGS.has(primary) ? primary : null;
}

function detectBrowserLanguage() {
    // A host may optionally supply an initial locale in the query string.
    // Saved user choice still takes precedence in the launcher settings below.
    const queryLocale = new URLSearchParams(location.search).get("locale");
    const queryMatch = mapLocaleTagToLang(queryLocale);
    if (queryMatch) return queryMatch;

    const candidates = [
        ...(Array.isArray(navigator.languages) ? navigator.languages : []),
        navigator.language
    ];
    for (const tag of candidates) {
        const matched = mapLocaleTagToLang(tag);
        if (matched) return matched;
    }
    return VALID_LANGS.has("en") ? "en" : LANGUAGES[0][0];
}

function getUiText(lang) {
    return UI_TEXTS[lang] || UI_TEXTS["zh-hans"] || UI_TEXTS["en"] || null;
}

function loadSettings() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
        return {};
    }
}

function saveSettings(partial) {
    try {
        const current = loadSettings();
        const next = { ...current, ...partial };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
        // 忽略存储配额或权限受限异常
    }
}

function escapeHtml(text) {
    return text.replace(/[&<>"']/g, (char) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[char]);
}

function linkifyIntro(text) {
    const urlPattern = /(?:https?:\/\/|www\.)[^\s<>"']+/gi;
    const trailingPunctuation = /[.,;:!?，。；：！？、）)\]}]+$/;
    let result = "";
    let lastIndex = 0;
    let match;

    while ((match = urlPattern.exec(text)) !== null) {
        let url = match[0];
        let tail = "";
        const punctuation = url.match(trailingPunctuation);
        if (punctuation) {
            tail = punctuation[0];
            url = url.slice(0, url.length - tail.length);
        }

        result += escapeHtml(text.slice(lastIndex, match.index));
        if (url) {
            const href = url.toLowerCase().startsWith("www.") ? `https://${url}` : url;
            const safeHref = escapeHtml(href);
            result += `<a href="${safeHref}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a>`;
        } else {
            result += escapeHtml(match[0]);
        }
        result += escapeHtml(tail);
        lastIndex = match.index + match[0].length;
    }

    result += escapeHtml(text.slice(lastIndex));
    return result;
}

function renderGameIntro(lang) {
    const raw = GAME.intros?.[lang] ?? "";
    const normalized = String(raw).replace(/\r\n?/g, "\n");
    const text = compactIntroCheckbox.checked
        ? normalized.replace(/\n{2,}/g, "\n")
        : normalized;
    gameIntro.innerHTML = linkifyIntro(text);
}

function checkExternalTranslationSupport() {
    return true;
}

async function launchGame(lang, isFullscreen) {
    const langParam = autoTransSupported ? lang.toUpperCase() : "default";
    const params = new URLSearchParams({
        lang: langParam, game_id: String(GAME.id),
        "fullscreen": isFullscreen ? "yes" : "no"
    });
    location.replace(`./game.html?${params}`);
}

const savedSettings = loadSettings();
const hasSavedLang = VALID_LANGS.has(savedSettings.lang);
let selectedLang = hasSavedLang ? savedSettings.lang : detectBrowserLanguage();
const initialFullscreen = typeof savedSettings.fullscreen === "boolean" ? savedSettings.fullscreen : false;
const queryParams = new URLSearchParams(location.search);
// 存档管理器的“返回游戏”入口：仅在本次加载中复用“之后都这样”的自动进入逻辑，不写入 skipLauncher。
const returnToGame = queryParams.get("return_to_game") === "yes";
const shouldSkipLauncher = savedSettings.skipLauncher === true || returnToGame;
const returnedFromGame = !returnToGame && queryParams.get("from_back") === "yes";
let shouldOfferDisableAutoLaunch = returnedFromGame && savedSettings.skipLauncher === true;

const fullscreenCheckbox = document.getElementById("fullscreen");
fullscreenCheckbox.checked = initialFullscreen;
fullscreenCheckbox.addEventListener("change", () => {
    saveSettings({ fullscreen: fullscreenCheckbox.checked });
});

const compactIntroCheckbox = document.getElementById("compact-intro");
compactIntroCheckbox.checked = savedSettings.compactIntro === true;
compactIntroCheckbox.addEventListener("change", () => {
    saveSettings({ compactIntro: compactIntroCheckbox.checked });
    renderGameIntro(selectedLang);
});

const gameIntro = document.getElementById("game-intro");

const cover = document.getElementById("game-cover");
cover.src = "./res/cover.png";
cover.hidden = false;
cover.addEventListener("error", () => {
    cover.hidden = true;
});

const startButton = document.getElementById("start");
const alwaysButton = document.getElementById("always-this-way");
const manageButton = document.getElementById("manage-saves");
const localizationButton = document.getElementById("localization-progress");
const launcherMain = document.querySelector("main.launcher");
const localizationModal = document.getElementById("localization-modal");
const localizationModalTitle = document.getElementById("localization-modal-title");
const localizationModalClose = document.getElementById("localization-modal-close");
const localizationModalBody = document.getElementById("localization-modal-body");

function applyUiLanguage(lang) {
    const ui = getUiText(lang);
    if (!ui) return;
    document.documentElement.lang = htmlLang[lang];
    document.getElementById("page-title").textContent = ui.pageTitle;
    document.getElementById("notice-text").textContent = ui.noticeText;
    document.getElementById("notice-project-label").textContent = ui.projectLabel;
    document.getElementById("label-language").textContent = autoTransSupported
        ? ui.languageSection
        : (ui.currentLanguageSection || ui.languageSection);
    document.getElementById("label-game-info").textContent = ui.gameInfoSection;
    cover.alt = ui.coverAlt;
    document.getElementById("author-link").textContent = ui.authorLinkLabel ?? "";
    document.getElementById("game-link").textContent = ui.gameLinkLabel ?? "";
    document.getElementById("label-display-mode").textContent = ui.displayModeSection;
    document.getElementById("label-fullscreen").textContent = ui.fullscreenLabel;
    document.getElementById("label-compact-intro").textContent =
        COMPACT_LABELS[lang] || COMPACT_LABELS["zh-hans"] || "";
    document.getElementById("fullscreen-hint").textContent = ui.fullscreenHint;
    startButton.textContent = ui.startButton;
    alwaysButton.textContent = shouldOfferDisableAutoLaunch ? ui.neverButton : ui.alwaysButton;
    manageButton.textContent = ui.manageSaves;
    localizationButton.textContent = ui.localizationProgress ?? "";
    localizationModalTitle.textContent = ui.localizationProgress ?? "";
    localizationModalClose.setAttribute("aria-label", ui.localizationClose ?? "关闭");
    if (localizationModalOpen) renderLocalizationTable();
}

function selectLanguage(lang, persist = true) {
    if (!VALID_LANGS.has(lang)) return;
    selectedLang = lang;
    document.querySelectorAll(".lang").forEach((button) => {
        button.classList.toggle("active", button.dataset.lang === lang);
    });
    applyUiLanguage(lang);
    document.getElementById("game-title").textContent = GAME.titles?.[lang] ?? "";
    renderGameIntro(lang);
    if (persist && autoTransSupported) {
        saveSettings({ lang });
    }
}

const list = document.getElementById("language-list");
LANGUAGES.forEach(([code, label]) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "lang";
    button.dataset.lang = code;
    button.textContent = label;
    button.addEventListener("click", () => selectLanguage(code, true));
    list.appendChild(button);
});

function setButtonsDisabled(disabled) {
    startButton.disabled = disabled;
    alwaysButton.disabled = disabled;
    manageButton.disabled = disabled;
}

startButton.addEventListener("click", async () => {
    setButtonsDisabled(true);
    const isFullscreen = fullscreenCheckbox.checked;
    if (autoTransSupported) {
        saveSettings({ lang: selectedLang, fullscreen: isFullscreen });
    } else {
        saveSettings({ fullscreen: isFullscreen });
    }
    await launchGame(selectedLang, isFullscreen);
});

alwaysButton.addEventListener("click", async () => {
    const ui = getUiText(selectedLang);
    if (!ui) return;
    if (shouldOfferDisableAutoLaunch) {
        if (!window.confirm(ui.confirmCancelSkip)) return;
        saveSettings({ skipLauncher: false });
        shouldOfferDisableAutoLaunch = false;
        applyUiLanguage(selectedLang);
        return;
    }
    const confirmed = window.confirm(ui.confirmSkip);
    if (!confirmed) return;
    setButtonsDisabled(true);
    const isFullscreen = fullscreenCheckbox.checked;
    if (autoTransSupported) {
        saveSettings({ lang: selectedLang, fullscreen: isFullscreen, skipLauncher: true });
    } else {
        saveSettings({ fullscreen: isFullscreen, skipLauncher: true });
    }
    await launchGame(selectedLang, isFullscreen);
});

manageButton.addEventListener("click", () => {
    setButtonsDisabled(true);
    location.href = "./manager.html";
});

function loadLocalizationStats() {
    if (localizationStatsPromise) return localizationStatsPromise;
    localizationStatsPromise = (async () => {
        const response = await fetch("./res/texts.xml");
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const xmlText = await response.text();
        const doc = new DOMParser().parseFromString(xmlText, "application/xml");
        if (doc.getElementsByTagName("parsererror").length > 0) {
            throw new Error("texts.xml parse error");
        }

        const stats = {};
        for (const code of LOCALIZATION_LANGS) {
            stats[code] = {
                text: 0, textAi: 0, textTotal: 0,
                tag: 0, tagAi: 0, tagTotal: 0,
                image: 0, imageAi: 0, imageTotal: 0,
                chara: 0, charaAi: 0, charaTotal: 0
            };
        }
        const nsElements = (parent, name) => parent.getElementsByTagNameNS(TEXT_XML_NS, name);
        const addEntry = (entry, category) => {
            const translations = nsElements(entry, "translations")[0];
            if (!translations) return;
            const translatedLangs = new Map();
            for (const node of nsElements(translations, "translation")) {
                if ((node.textContent || "").trim()) {
                    translatedLangs.set((node.getAttribute("lang") || "").toLowerCase(), (node.getAttribute("source") || "").toLowerCase());
                }
            }
            for (const code of LOCALIZATION_LANGS) {
                stats[code][`${category}Total`]++;
                if (translatedLangs.has(code)) {
                    stats[code][category]++;
                    if (translatedLangs.get(code) === "api") stats[code][`${category}Ai`]++;
                }
            }
        };

        for (const entry of nsElements(doc, "textEntry")) addEntry(entry, "text");
        for (const entry of nsElements(doc, "tagEntry")) addEntry(entry, "tag");
        for (const entry of nsElements(doc, "imageEntry")) addEntry(entry, "image");
        for (const entry of nsElements(doc, "charaEntry")) addEntry(entry, "chara");
        return stats;
    })();
    return localizationStatsPromise;
}

function paintLocalizationTable(stats) {
    const uiNow = getUiText(selectedLang);
    if (!uiNow) return;

    const formatNumber = (value) => value.toLocaleString(selectedLang);
    const formatPct = (done, total) => {
        const ratio = total > 0 ? done / total : 0;
        return `${(ratio * 100).toLocaleString(selectedLang, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
    };

    const targetLabels = {
        all: uiNow.targetAll,
        text: uiNow.targetText, tag: uiNow.targetTag,
        image: uiNow.targetImage, chara: uiNow.targetChara
    };
    const targetBar = `<div class="localization-targets"><span class="localization-target-label">${escapeHtml(uiNow.localizationTargetLabel ?? "")}</span>${LOCALIZATION_TARGETS.map((target) => {
        const active = target === localizationTarget ? " active" : "";
        return `<button type="button" class="target-btn${active}" data-target="${target}">${escapeHtml(targetLabels[target] ?? target)}</button>`;
    }).join("")}</div>`;

    const headers = ["language", "text", "textAi", "total"].map((key) => {
        const label = key === "language" ? uiNow.colLanguage
            : key === "text" ? uiNow.colText
            : key === "textAi" ? uiNow.colTextAi
            : uiNow.colTotal;
        return `<th>${escapeHtml(label ?? "")}</th>`;
    }).join("");

    const categoryCodes = ["text", "tag", "image", "chara"];
    const targetValues = (s, suffix) => localizationTarget === "all"
        ? categoryCodes.reduce((sum, code) => sum + s[`${code}${suffix}`], 0)
        : s[`${localizationTarget}${suffix}`];

    const rows = LANGUAGES.filter(([code]) => code !== "ja").map(([code, label]) => {
        const s = stats[code];
        const targetTotal = targetValues(s, "Total");
        const targetDone = targetValues(s, "");
        const targetAi = targetValues(s, "Ai");
        const cells = [
            `<td>${formatNumber(targetTotal - targetDone)}</td>`,
            `<td><span class="coverage-fraction">${formatNumber(targetDone - targetAi)}</span> <span class="coverage-pct" data-coverage-toggle>${formatPct(targetAi, targetDone)}</span></td>`,
            `<td><strong>${formatPct(targetDone, targetTotal)}</strong></td>`
        ].join("");
        const activeClass = code === selectedLang ? ' class="selected-language"' : "";
        return `<tr${activeClass}><th scope="row">${escapeHtml(label)}</th>${cells}</tr>`;
    }).join("");

    const jaLabel = LANGUAGES.find(([code]) => code === "ja")?.[1] ?? "日本語";
    const firstStats = stats[LOCALIZATION_LANGS[0]];
    const jaTotal = firstStats ? targetValues(firstStats, "Total") : 0;
    const jaRow = `<tr class="source-language"><th scope="row">${escapeHtml(jaLabel)}</th><td>${formatNumber(jaTotal)}</td><td>---</td><td><strong>${formatPct(1, 1)}</strong></td></tr>`;

    const table = `<table class="localization-table"><thead><tr>${headers}</tr></thead><tbody>${rows}${jaRow}</tbody></table>`;
    const hint = uiNow.localizationDetailHint ? `<p class="localization-hint">${escapeHtml(uiNow.localizationDetailHint)}</p>` : "";
    const note = uiNow.localizationNote ? `<p class="localization-note">${escapeHtml(uiNow.localizationNote)}</p>` : "";
    localizationModalBody.innerHTML = targetBar + table + hint + note;
}

function renderLocalizationTable() {
    const ui = getUiText(selectedLang);
    if (!ui) return;
    const loading = ui.localizationLoading ?? "";
    localizationModalBody.innerHTML = `<p class="localization-status">${escapeHtml(loading)}</p>`;

    loadLocalizationStats().then((stats) => {
        paintLocalizationTable(stats);
    }).catch((error) => {
        console.error("无法加载 texts.xml：", error);
        const uiNow = getUiText(selectedLang);
        const message = uiNow?.localizationError ?? "Failed to load texts.xml";
        localizationModalBody.innerHTML = `<p class="localization-status localization-error">${escapeHtml(message)}</p>`;
    });
}

function lockBodyScroll() {
    savedScrollY = window.scrollY || window.pageYOffset || 0;
    document.body.style.position = "fixed";
    document.body.style.top = `-${savedScrollY}px`;
    document.body.style.left = "0";
    document.body.style.right = "0";
    document.body.style.width = "100%";
    document.body.classList.add("modal-open");
}

function unlockBodyScroll() {
    document.body.style.position = "";
    document.body.style.top = "";
    document.body.style.left = "";
    document.body.style.right = "";
    document.body.style.width = "";
    document.body.classList.remove("modal-open");
    window.scrollTo(0, savedScrollY);
}

function closeLocalizationModal() {
    localizationModalOpen = false;
    localizationModal.hidden = true;
    launcherMain.inert = false;
    unlockBodyScroll();
    localizationButton.focus();
}

localizationButton.addEventListener("click", () => {
    localizationModalOpen = true;
    launcherMain.inert = true;
    lockBodyScroll();
    localizationModal.hidden = false;
    localizationModalClose.focus();
    renderLocalizationTable();
});

localizationModalBody.addEventListener("click", (event) => {
    const targetBtn = event.target.closest("[data-target]");
    if (targetBtn) {
        const target = targetBtn.dataset.target;
        if (LOCALIZATION_TARGETS.includes(target) && target !== localizationTarget) {
            localizationTarget = target;
            loadLocalizationStats().then((stats) => paintLocalizationTable(stats));
        }
        return;
    }
    if (event.target.closest("[data-coverage-toggle]")) {
        localizationModalBody.classList.toggle("hide-fraction");
    }
});

localizationModalClose.addEventListener("click", closeLocalizationModal);
localizationModal.addEventListener("click", (event) => {
    if (event.target === localizationModal) closeLocalizationModal();
});

const blockScrollOutsideModal = (event) => {
    if (!localizationModal.contains(event.target) || event.target === localizationModal) {
        event.preventDefault();
    }
};
localizationModal.addEventListener("wheel", blockScrollOutsideModal, { passive: false });
localizationModal.addEventListener("touchmove", blockScrollOutsideModal, { passive: false });

document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && localizationModalOpen) closeLocalizationModal();
});

async function initLauncher() {
    const supported = await checkExternalTranslationSupport();
    autoTransSupported = supported;

    if (!autoTransSupported) {
        applyUiLanguage(selectedLang);
        if (!shouldSkipLauncher && !hasShownNoAutoTransAlert) {
            hasShownNoAutoTransAlert = true;
            const alertText = getUiText(selectedLang)?.noAutoTransAlert;
            if (alertText) window.alert(alertText);
        }
    }

    if (shouldSkipLauncher && !returnedFromGame) {
        setButtonsDisabled(true);
        await launchGame(selectedLang, initialFullscreen);
    }
}