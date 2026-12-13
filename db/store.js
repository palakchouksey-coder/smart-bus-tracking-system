const fs = require("fs");
const path = require("path");
const { createSeedData } = require("./seed");

const DATA_DIR = path.join(__dirname, "..", "data");
const DB_FILE = path.join(DATA_DIR, "tora-db.json");

let state = null;
let saveTimer = null;

/**
 * Loads the persisted JSON database from disk, or initializes it with seed data.
 */
function loadStore() {
    if (state) return state;

    if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
    }

    if (fs.existsSync(DB_FILE)) {
        try {
            const raw = fs.readFileSync(DB_FILE, "utf8");
            state = JSON.parse(raw);
            return state;
        } catch (err) {
            console.warn("⚠️ Could not parse existing database, recreating seed data:", err.message);
        }
    }

    state = createSeedData();
    saveNow();
    return state;
}

/**
 * Immediately writes the current database state to disk safely via temp file rename.
 */
function saveNow() {
    if (!state) return;
    if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpFile = `${DB_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), "utf8");
    fs.renameSync(tmpFile, DB_FILE);
}

/**
 * Schedules a short debounced write to avoid excessive disk I/O during GPS ticks.
 */
function scheduleSave() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
        saveTimer = null;
        try {
            saveNow();
        } catch (err) {
            console.error("❌ Failed to persist database:", err.message);
        }
    }, 1500);
}

function getState() {
    return loadStore();
}

function generateId(prefix) {
    const rand = Math.random().toString(36).slice(2, 7);
    return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

/**
 * Strips sensitive fields (like passwordHash) before sending user objects to clients.
 */
function sanitizeUser(user) {
    if (!user) return null;
    const { passwordHash, ...safe } = user;
    return safe;
}

module.exports = {
    getState,
    saveNow,
    scheduleSave,
    generateId,
    sanitizeUser
};
