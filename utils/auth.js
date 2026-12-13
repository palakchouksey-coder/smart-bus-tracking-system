const crypto = require("crypto");

// In production, set TORA_JWT_SECRET in environment variables.
const TOKEN_SECRET = process.env.TORA_JWT_SECRET || "tora-campus-transit-secret-key-2026";
if (process.env.NODE_ENV === "production" && !process.env.TORA_JWT_SECRET) {
    console.warn("⚠️ SECURITY WARNING: TORA_JWT_SECRET is not set in production environment.");
}
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

/**
 * Hashes a plain-text password using Node's built-in scrypt with a random salt.
 */
function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString("hex");
    const derived = crypto.scryptSync(String(password), salt, 64).toString("hex");
    return `${salt}:${derived}`;
}

/**
 * Verifies a plain-text password against a stored "salt:hash" string.
 */
function verifyPassword(password, storedHash) {
    if (!storedHash || typeof storedHash !== "string" || !storedHash.includes(":")) return false;
    try {
        const [salt, keyHex] = storedHash.split(":");
        if (!salt || !keyHex) return false;
        const keyBuffer = Buffer.from(keyHex, "hex");
        const derivedBuffer = crypto.scryptSync(String(password), salt, 64);
        if (keyBuffer.length !== derivedBuffer.length) return false;
        return crypto.timingSafeEqual(keyBuffer, derivedBuffer);
    } catch {
        return false;
    }
}

/**
 * Signs a compact JSON payload into an HMAC-SHA256 bearer token.
 */
function signToken(payload) {
    const data = {
        ...payload,
        iat: Date.now(),
        exp: Date.now() + TOKEN_TTL_MS
    };
    const encoded = Buffer.from(JSON.stringify(data)).toString("base64url");
    const signature = crypto
        .createHmac("sha256", TOKEN_SECRET)
        .update(encoded)
        .digest("base64url");
    return `${encoded}.${signature}`;
}

/**
 * Verifies an HMAC-SHA256 bearer token and returns its decoded payload or null.
 */
function verifyToken(token) {
    if (!token || typeof token !== "string") return null;
    const parts = token.split(".");
    if (parts.length !== 2) return null;

    const [encoded, signature] = parts;
    const expected = crypto
        .createHmac("sha256", TOKEN_SECRET)
        .update(encoded)
        .digest("base64url");

    const sigBuf = Buffer.from(signature);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        return null;
    }

    try {
        const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
        if (!payload.exp || Date.now() > payload.exp) return null;
        return payload;
    } catch {
        return null;
    }
}

/**
 * Express middleware that attaches req.user if a valid Bearer token is provided.
 */
function optionalAuth(req, res, next) {
    const header = req.headers.authorization || "";
    if (header.startsWith("Bearer ")) {
        const token = header.slice(7).trim();
        const user = verifyToken(token);
        if (user) req.user = user;
    }
    next();
}

/**
 * Express middleware that requires an authenticated user.
 */
function requireAuth(req, res, next) {
    const header = req.headers.authorization || "";
    if (!header.startsWith("Bearer ")) {
        return res.status(401).json({ error: "Authentication required. Please log in." });
    }
    const user = verifyToken(header.slice(7).trim());
    if (!user) {
        return res.status(401).json({ error: "Session expired or invalid. Please log in again." });
    }
    req.user = user;
    next();
}

/**
 * Express middleware that restricts access to specific roles (e.g., 'admin').
 */
function requireRole(...roles) {
    return (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({ error: "Authentication required." });
        }
        if (!roles.includes(req.user.role)) {
            return res.status(403).json({ error: "Access denied. Insufficient permissions." });
        }
        next();
    };
}

module.exports = {
    hashPassword,
    verifyPassword,
    signToken,
    verifyToken,
    optionalAuth,
    requireAuth,
    requireRole
};
