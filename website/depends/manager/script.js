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

const HTML_LANG = {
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

const VALID_LANGS = new Set(LANGUAGES.map(([code]) => code));
const LAUNCHER_SETTINGS_KEY = "novelgame_launcher_settings";
const MANAGER_PREFIX = "novelgame_manager_";
const INDEX_KEY = MANAGER_PREFIX + "backups";
const PAYLOAD_PREFIX = MANAGER_PREFIX + "backup_";
const JOURNAL_KEY = MANAGER_PREFIX + "restore_journal";
const MAX_BACKUPS = 10;

const UI_TEXTS = {};
const FILE_BRIDGE = "FileBridge";
let currentLang = "zh-hans";
let backupIndex = { version: 1, backups: [] };
let toastTimer = null;
let fileBridgeRequestId = 0;
const fileBridgePending = new Map();

function t(key, vars = {}) {
    let text = UI_TEXTS[key]?.[currentLang] || UI_TEXTS[key]?.["zh-hans"] || UI_TEXTS[key]?.["en"] || key;
    for (const [name, value] of Object.entries(vars)) {
        text = text.split(`{${name}}`).join(String(value));
    }
    return text;
}

async function loadStrings() {
    const response = await fetch("./depends/manager/strings.json");
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const strings = await response.json();
    for (const [key, translations] of Object.entries(strings)) {
        UI_TEXTS[key] = {};
        for (const [lang, value] of Object.entries(translations)) {
            UI_TEXTS[key][lang] = value;
        }
    }
}

function detectLang() {
    try {
        const raw = localStorage.getItem(LAUNCHER_SETTINGS_KEY);
        if (raw) {
            const settings = JSON.parse(raw);
            if (settings && VALID_LANGS.has(settings.lang)) return settings.lang;
        }
    } catch {
        // 忽略损坏的启动器设置
    }

    const queryLocale = new URLSearchParams(location.search).get("locale");
    if (VALID_LANGS.has(queryLocale)) return queryLocale;

    const candidates = [
        ...(Array.isArray(navigator.languages) ? navigator.languages : []),
        navigator.language
    ];
    for (const tag of candidates) {
        const normalized = String(tag || "").trim().toLowerCase().replace(/_/g, "-");
        if (!normalized) continue;
        if (VALID_LANGS.has(normalized)) return normalized;
        if (normalized.startsWith("zh")) {
            if (normalized.includes("hant") || normalized.endsWith("-tw") || normalized.endsWith("-hk") || normalized.endsWith("-mo")) {
                return "zh-hant";
            }
            return "zh-hans";
        }
        if (normalized.startsWith("pt")) return "pt-br";
        const primary = normalized.split("-")[0];
        if (VALID_LANGS.has(primary)) return primary;
    }
    return "zh-hans";
}

function applyLanguage() {
    document.documentElement.lang = HTML_LANG[currentLang] || currentLang;
    const setText = (id, value) => {
        const element = document.getElementById(id);
        if (element) element.textContent = value;
    };
    setText("page-title", t("pageTitle"));
    setText("manager-title", t("managerTitle"));
    setText("back-to-game", t("backToGame"));
    setText("back-to-launcher", t("backToLauncher"));
    setText("notice-text", t("noticeText"));
    setText("label-create", t("createSection"));
    setText("label-note", t("noteLabel"));
    setText("create-button", t("createButton"));
    setText("import-button-text", t("importButton"));
    setText("clear-button", t("clearButton"));
    setText("label-backups", t("backupsSection"));
    const noteInput = document.getElementById("note-input");
    if (noteInput) noteInput.placeholder = t("notePlaceholder");
}

function isProtectedKey(key) {
    if (!key || typeof key !== "string") return true;
    return key === LAUNCHER_SETTINGS_KEY || key.startsWith(MANAGER_PREFIX);
}

function listGameKeys() {
    const keys = [];
    for (let i = 0; i < localStorage.length; i += 1) {
        const key = localStorage.key(i);
        if (key && !isProtectedKey(key)) keys.push(key);
    }
    return keys;
}

function collectEntries() {
    const entries = Object.create(null);
    for (const key of listGameKeys()) {
        entries[key] = localStorage.getItem(key) ?? "";
    }
    return entries;
}

function sanitizeEntries(raw, strict = false) {
    const entries = Object.create(null);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return entries;
    for (const [key, value] of Object.entries(raw)) {
        if (isProtectedKey(key)) continue;
        if (typeof value !== "string") {
            if (strict) throw new Error("Invalid entry value");
            continue;
        }
        entries[key] = value;
    }
    return entries;
}

function estimateSize(entries) {
    let chars = 0;
    for (const [key, value] of Object.entries(entries)) {
        chars += key.length + value.length;
    }
    return chars * 2;
}

function fingerprint(entries) {
    const keys = Object.keys(entries).sort();
    let hash = 2166136261;
    for (const key of keys) {
        const text = `${key}\u0000${entries[key]}`;
        for (let i = 0; i < text.length; i += 1) {
            hash ^= text.charCodeAt(i);
            hash = Math.imul(hash, 16777619);
        }
    }
    return (hash >>> 0).toString(16).padStart(8, "0");
}

function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
    const units = ["B", "KB", "MB", "GB"];
    let value = bytes;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
        value /= 1024;
        unit += 1;
    }
    return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

function formatDate(timestamp) {
    const date = new Date(timestamp);
    if (Number.isNaN(date.getTime())) return "";
    try {
        return new Intl.DateTimeFormat(HTML_LANG[currentLang] || currentLang, {
            dateStyle: "medium",
            timeStyle: "short"
        }).format(date);
    } catch {
        return date.toLocaleString();
    }
}

function sanitizeFileName(text) {
    return String(text).replace(/[\\/:*?"<>|\r\n\t]/g, "_").slice(0, 40) || "backup";
}

function readFileText(file) {
    if (typeof file.text === "function") return file.text();
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(reader.error);
        reader.readAsText(file);
    });
}

function loadIndex() {
    try {
        const raw = localStorage.getItem(INDEX_KEY);
        if (!raw) return { version: 1, backups: [] };
        const parsed = JSON.parse(raw);
        if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.backups)) {
            return { version: 1, backups: [] };
        }
        const backups = parsed.backups
            .filter((item) => item && typeof item.id === "string")
            .map((item) => ({
                id: item.id,
                createdAt: Number.isFinite(item.createdAt) ? item.createdAt : Date.now(),
                note: typeof item.note === "string" ? item.note : "",
                sizeBytes: Number.isFinite(item.sizeBytes) ? item.sizeBytes : 0,
                keyCount: Number.isFinite(item.keyCount) ? item.keyCount : 0,
                fingerprint: typeof item.fingerprint === "string" ? item.fingerprint : ""
            }));
        return { version: 1, backups };
    } catch {
        return { version: 1, backups: [] };
    }
}

function saveIndex(index) {
    localStorage.setItem(INDEX_KEY, JSON.stringify(index));
}

function loadPayload(id) {
    const raw = localStorage.getItem(PAYLOAD_PREFIX + id);
    if (!raw) throw new Error("Missing payload");
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.version !== 1 || !parsed.entries || typeof parsed.entries !== "object" || Array.isArray(parsed.entries)) {
        throw new Error("Invalid payload");
    }
    return parsed.entries;
}

function newId() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function persistBackup(entries, note) {
    const id = newId();
    const payload = { version: 1, id, entries };
    localStorage.setItem(PAYLOAD_PREFIX + id, JSON.stringify(payload));

    const record = {
        id,
        createdAt: Date.now(),
        note,
        sizeBytes: estimateSize(entries),
        keyCount: Object.keys(entries).length,
        fingerprint: fingerprint(entries)
    };

    const index = loadIndex();
    index.backups.unshift(record);
    const removedIds = [];
    while (index.backups.length > MAX_BACKUPS) {
        const removed = index.backups.pop();
        if (removed && removed.id) removedIds.push(removed.id);
    }

    try {
        saveIndex(index);
    } catch (error) {
        localStorage.removeItem(PAYLOAD_PREFIX + id);
        throw error;
    }

    for (const removedId of removedIds) {
        localStorage.removeItem(PAYLOAD_PREFIX + removedId);
    }

    backupIndex = index;
    return { record, removedCount: removedIds.length };
}

function applyEntries(entries) {
    const normalized = sanitizeEntries(entries);
    const targetKeys = new Set(Object.keys(normalized));
    for (const key of listGameKeys()) {
        if (!targetKeys.has(key)) localStorage.removeItem(key);
    }
    for (const [key, value] of Object.entries(normalized)) {
        localStorage.setItem(key, value);
    }
}

function showToast(message, isError = false) {
    const toast = document.getElementById("toast");
    if (!toast) return;
    toast.textContent = message;
    toast.classList.toggle("error", isError);
    toast.classList.add("visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("visible"), 3200);
}

function hasFileBridge() {
    return !!(window[FILE_BRIDGE] && typeof window[FILE_BRIDGE].postMessage === "function");
}

function callFileBridge(payload) {
    return new Promise((resolve, reject) => {
        if (!hasFileBridge()) {
            reject(new Error("FileBridge unavailable"));
            return;
        }
        const id = ++fileBridgeRequestId;
        fileBridgePending.set(id, { resolve, reject });
        try {
            window[FILE_BRIDGE].postMessage(JSON.stringify({ bridge: FILE_BRIDGE, id, ...payload }));
        } catch (error) {
            fileBridgePending.delete(id);
            reject(error);
        }
    });
}

function handleFileBridgeReply(event) {
    let reply;
    try {
        reply = typeof event.data === "string" ? JSON.parse(event.data) : null;
    } catch {
        return;
    }
    if (!reply || reply.bridge !== FILE_BRIDGE || typeof reply.id !== "number") return;
    const pending = fileBridgePending.get(reply.id);
    if (!pending) return;
    fileBridgePending.delete(reply.id);
    if (reply.cancelled) {
        pending.resolve(null);
    } else if (reply.ok) {
        pending.resolve(reply);
    } else {
        pending.reject(new Error(reply.error || "FileBridge error"));
    }
}

async function handleImportViaBridge() {
    let reply;
    try {
        reply = await callFileBridge({ action: "import" });
    } catch (error) {
        console.error(error);
        showToast(t("errorImportReadFailed"), true);
        return;
    }
    if (!reply) return;
    await importBackupText(reply.content);
}

function handleCreate() {
    const input = document.getElementById("note-input");
    const note = input.value.trim();
    if (!note) {
        showToast(t("noteRequired"), true);
        input.focus();
        return;
    }
    try {
        const { removedCount } = persistBackup(collectEntries(), note);
        input.value = "";
        const message = removedCount
            ? `${t("toastCreated")} ${t("toastAutoRemoved")}`
            : t("toastCreated");
        showToast(message);
        render();
    } catch (error) {
        console.error(error);
        showToast(t("errorQuota"), true);
    }
}

function handleClear() {
    if (!window.confirm(t("confirmClear"))) return;

    let entries;
    let removedCount;
    try {
        entries = collectEntries();
        ({ removedCount } = persistBackup(entries, t("clearAutoBackupNote")));
    } catch (error) {
        console.error(error);
        showToast(t("errorQuota"), true);
        return;
    }

    try {
        localStorage.setItem(JOURNAL_KEY, JSON.stringify({
            version: 1,
            createdAt: Date.now(),
            targetId: "clear",
            entries
        }));
    } catch (error) {
        console.error(error);
        showToast(t("errorQuota"), true);
        render();
        return;
    }

    try {
        applyEntries({});
        localStorage.removeItem(JOURNAL_KEY);
        const message = removedCount
            ? `${t("toastCleared")} ${t("toastAutoRemoved")}`
            : t("toastCleared");
        showToast(message);
        render();
    } catch (error) {
        console.error(error);
        try {
            applyEntries(entries);
            localStorage.removeItem(JOURNAL_KEY);
        } catch (rollbackError) {
            console.error(rollbackError);
        }
        showToast(t("errorClearFailed"), true);
    }
}

function handleRestore(id) {
    const record = backupIndex.backups.find((item) => item.id === id);
    if (!record) return;
    if (!window.confirm(t("confirmRestore", { note: record.note, date: formatDate(record.createdAt) }))) return;

    let entries;
    try {
        entries = sanitizeEntries(loadPayload(id));
    } catch (error) {
        console.error(error);
        showToast(t("errorCorrupt"), true);
        return;
    }

    let journal;
    try {
        journal = { version: 1, createdAt: Date.now(), targetId: id, entries: collectEntries() };
        localStorage.setItem(JOURNAL_KEY, JSON.stringify(journal));
    } catch (error) {
        console.error(error);
        showToast(t("errorQuota"), true);
        return;
    }

    try {
        applyEntries(entries);
        localStorage.removeItem(JOURNAL_KEY);
        showToast(t("toastRestored"));
    } catch (error) {
        console.error(error);
        try {
            applyEntries(journal.entries);
            localStorage.removeItem(JOURNAL_KEY);
        } catch (rollbackError) {
            console.error(rollbackError);
        }
        showToast(t("errorRestoreFailed"), true);
    }
}

function handleDelete(id) {
    const record = backupIndex.backups.find((item) => item.id === id);
    if (!record) return;
    if (!window.confirm(t("confirmDelete", { note: record.note }))) return;

    const index = loadIndex();
    const position = index.backups.findIndex((item) => item.id === id);
    if (position < 0) return;
    index.backups.splice(position, 1);
    try {
        saveIndex(index);
    } catch (error) {
        console.error(error);
        showToast(t("errorQuota"), true);
        return;
    }
    localStorage.removeItem(PAYLOAD_PREFIX + id);
    backupIndex = index;
    showToast(t("toastDeleted"));
    render();
}

function handleEditNote(id) {
    const record = backupIndex.backups.find((item) => item.id === id);
    if (!record) return;
    const input = window.prompt(t("promptNote"), record.note);
    if (input === null) return;
    const note = input.trim();
    if (!note) {
        showToast(t("noteRequired"), true);
        return;
    }

    const index = loadIndex();
    const target = index.backups.find((item) => item.id === id);
    if (!target) return;
    target.note = note;
    try {
        saveIndex(index);
    } catch (error) {
        console.error(error);
        showToast(t("errorQuota"), true);
        return;
    }
    backupIndex = index;
    render();
}

async function handleExport(id) {
    const record = backupIndex.backups.find((item) => item.id === id);
    if (!record) return;

    let entries;
    try {
        entries = sanitizeEntries(loadPayload(id), true);
    } catch (error) {
        console.error(error);
        showToast(t("errorCorrupt"), true);
        return;
    }

    const data = {
        app: "novelgame-save-manager",
        version: 1,
        backup: {
            id: record.id,
            createdAt: record.createdAt,
            note: record.note,
            entries
        }
    };

    const fileName = `novelgame-backup-${new Date(record.createdAt).toISOString().slice(0, 10)}-${sanitizeFileName(record.note)}.json`;
    const content = JSON.stringify(data);

    if (hasFileBridge()) {
        try {
            const reply = await callFileBridge({ action: "export", fileName, content });
            if (reply) showToast(t("toastExported"));
        } catch (error) {
            console.error(error);
            showToast(t("errorExportFailed"), true);
        }
        return;
    }

    const blob = new Blob([content], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
    showToast(t("toastExported"));
}

async function handleImport(file) {
    if (!file) return;
    let text;
    try {
        text = await readFileText(file);
    } catch (error) {
        console.error(error);
        showToast(t("errorImportReadFailed"), true);
        return;
    }
    await importBackupText(text);
}

async function importBackupText(text) {
    let parsed;
    try {
        parsed = JSON.parse(text);
    } catch (error) {
        console.error(error);
        showToast(t("errorInvalidImport"), true);
        return;
    }

    const source = parsed && parsed.backup ? parsed.backup : parsed;
    if (!source || typeof source !== "object" || !source.entries || typeof source.entries !== "object" || Array.isArray(source.entries)) {
        showToast(t("errorInvalidImport"), true);
        return;
    }

    let entries;
    try {
        entries = sanitizeEntries(source.entries, true);
    } catch (error) {
        console.error(error);
        showToast(t("errorInvalidImport"), true);
        return;
    }

    const note = typeof source.note === "string" && source.note.trim()
        ? source.note.trim()
        : t("defaultImportedNote");

    try {
        const { removedCount } = persistBackup(entries, note);
        const message = removedCount
            ? `${t("toastImported")} ${t("toastAutoRemoved")}`
            : t("toastImported");
        showToast(message);
        render();
    } catch (error) {
        console.error(error);
        showToast(t("errorQuota"), true);
    }
}

function handleJournal() {
    const raw = localStorage.getItem(JOURNAL_KEY);
    if (!raw) return;

    let journal;
    try {
        journal = JSON.parse(raw);
    } catch {
        localStorage.removeItem(JOURNAL_KEY);
        return;
    }
    if (!journal || !journal.entries || typeof journal.entries !== "object" || Array.isArray(journal.entries)) {
        localStorage.removeItem(JOURNAL_KEY);
        return;
    }

    if (!window.confirm(t("journalPrompt"))) {
        localStorage.removeItem(JOURNAL_KEY);
        return;
    }

    try {
        applyEntries(journal.entries);
        localStorage.removeItem(JOURNAL_KEY);
        showToast(t("journalRollbackOk"));
    } catch (error) {
        console.error(error);
        showToast(t("journalRollbackFail"), true);
    }
}

function render() {
    const list = document.getElementById("backup-list");
    const summary = document.getElementById("summary");
    if (!list || !summary) return;

    summary.textContent = t("summary", { count: backupIndex.backups.length, max: MAX_BACKUPS });
    list.replaceChildren();

    if (!backupIndex.backups.length) {
        const empty = document.createElement("p");
        empty.className = "empty";
        empty.textContent = t("emptyState");
        list.appendChild(empty);
        return;
    }

    backupIndex.backups.forEach((record, position) => {
        const card = document.createElement("article");
        card.className = "backup-card";

        const top = document.createElement("div");
        top.className = "card-top";
        const title = document.createElement("h3");
        title.textContent = t("backupTitle", { index: backupIndex.backups.length - position });
        const meta = document.createElement("span");
        meta.className = "meta";
        meta.textContent = `${t("createdAt")}：${formatDate(record.createdAt)}`;
        top.append(title, meta);

        const note = document.createElement("p");
        note.className = "note";
        note.textContent = `${t("noteField")}：${record.note}`;

        const stats = document.createElement("p");
        stats.className = "stats";
        stats.textContent = `${t("size")}：${formatBytes(record.sizeBytes)} · ${t("keyCount")}：${record.keyCount}`;

        const actions = document.createElement("div");
        actions.className = "card-actions";
        const buttonDefs = [
            ["restore", "restoreButton"],
            ["export", "exportButton"],
            ["edit", "editNoteButton"],
            ["delete", "deleteButton"]
        ];
        for (const [action, labelKey] of buttonDefs) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = `button ${action === "restore" ? "primary" : "secondary"}`;
            button.dataset.action = action;
            button.dataset.id = record.id;
            button.textContent = t(labelKey);
            actions.appendChild(button);
        }

        card.append(top, note, stats, actions);
        list.appendChild(card);
    });
}

function bindEvents() {
    if (hasFileBridge()) {
        window[FILE_BRIDGE].onmessage = handleFileBridgeReply;
    }

    document.getElementById("create-button").addEventListener("click", handleCreate);
    document.getElementById("clear-button").addEventListener("click", handleClear);

    const importInput = document.getElementById("import-input");
    document.getElementById("import-button").addEventListener("click", () => {
        if (hasFileBridge()) {
            handleImportViaBridge();
        } else {
            importInput.click();
        }
    });
    importInput.addEventListener("change", (event) => {
        const file = event.target.files?.[0];
        handleImport(file);
        event.target.value = "";
    });

    document.getElementById("backup-list").addEventListener("click", (event) => {
        const button = event.target.closest("button[data-action]");
        if (!button) return;
        const id = button.dataset.id;
        switch (button.dataset.action) {
            case "restore":
                handleRestore(id);
                break;
            case "export":
                handleExport(id);
                break;
            case "edit":
                handleEditNote(id);
                break;
            case "delete":
                handleDelete(id);
                break;
        }
    });
}

async function init() {
    await loadStrings();
    currentLang = detectLang();
    applyLanguage();
    bindEvents();
    backupIndex = loadIndex();
    handleJournal();
    render();
}

init().catch((error) => {
    console.error(error);
    const toast = document.getElementById("toast");
    if (toast) {
        toast.textContent = t("errorInit");
        toast.classList.add("error", "visible");
    }
});
