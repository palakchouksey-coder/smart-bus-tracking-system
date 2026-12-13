/**
 * Shared API & authentication helper for TORA frontend pages.
 */
(function (window) {
    const isLiveServer =
        window.location.protocol === "file:" ||
        window.location.port === "5500" ||
        window.location.port === "5501";

    const API_BASE = window.TORA_API_BASE || (isLiveServer ? "http://localhost:5000/api" : "/api");

    const TOKEN_KEY = "tora_auth_token";
    const USER_KEY = "tora_auth_user";

    function escapeHtml(value) {
        if (value === null || value === undefined) return "";
        return String(value)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function getToken() {
        return localStorage.getItem(TOKEN_KEY);
    }

    function getUser() {
        try {
            const raw = localStorage.getItem(USER_KEY);
            return raw ? JSON.parse(raw) : null;
        } catch {
            return null;
        }
    }

    function setSession(token, user) {
        if (token) localStorage.setItem(TOKEN_KEY, token);
        if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
    }

    function clearSession() {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(USER_KEY);
    }

    async function request(path, options = {}) {
        const headers = {
            "Content-Type": "application/json",
            ...(options.headers || {})
        };
        const token = getToken();
        if (token) {
            headers.Authorization = `Bearer ${token}`;
        }

        const response = await fetch(`${API_BASE}${path}`, {
            ...options,
            headers
        });

        let data = null;
        const text = await response.text();
        try {
            data = text ? JSON.parse(text) : {};
        } catch {
            data = { message: text };
        }

        if (!response.ok) {
            const err = new Error(data.error || data.message || `Request failed (${response.status})`);
            err.status = response.status;
            err.data = data;
            throw err;
        }

        return data;
    }

    function formatRelativeTime(isoString) {
        if (!isoString) return "N/A";
        const diffSec = Math.max(0, Math.floor((Date.now() - new Date(isoString).getTime()) / 1000));
        if (diffSec < 10) return "Just now";
        if (diffSec < 60) return `${diffSec}s ago`;
        const diffMin = Math.floor(diffSec / 60);
        if (diffMin < 60) return `${diffMin}m ago`;
        const diffHr = Math.floor(diffMin / 60);
        if (diffHr < 24) return `${diffHr}h ago`;
        return new Date(isoString).toLocaleDateString();
    }

    window.ToraAPI = {
        API_BASE,
        escapeHtml,
        getToken,
        getUser,
        setSession,
        clearSession,
        request,
        formatRelativeTime
    };
})(window);
