const express = require("express");
const cors = require("cors");
const path = require("path");
const { getState } = require("./db/store");
const { startTrackingEngine } = require("./services/tracker");
const { publicRouter } = require("./routes/publicRoutes");
const { adminRouter } = require("./routes/adminRoutes");

const app = express();
const PORT = process.env.PORT || 5000;

// CORS configuration: use CORS_ORIGIN (comma-separated) in production if set
const allowedOrigins = process.env.CORS_ORIGIN
    ? process.env.CORS_ORIGIN.split(",").map((o) => o.trim()).filter(Boolean)
    : null;

app.use(
    cors(
        allowedOrigins
            ? {
                  origin(origin, callback) {
                      if (!origin || allowedOrigins.includes(origin)) {
                          return callback(null, true);
                      }
                      return callback(new Error("Not allowed by CORS"));
                  }
              }
            : undefined
    )
);

// Basic security headers
app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
});

app.use(express.json({ limit: "256kb" }));

// Initialize data store and real-time GPS/geofence engine
getState();
startTrackingEngine();

// Root endpoint: serve TORA web UI to browsers, and keep plain-text status for API/root checks
app.get("/", (req, res) => {
    const accept = req.headers.accept || "";
    if (accept.includes("text/html")) {
        return res.sendFile(path.join(__dirname, "index.html"));
    }
    return res.send("🚌 TORA Backend is Working!");
});

// Explicit public frontend files (never expose server source, db/, routes/, or data/)
app.get("/index.html", (req, res) => res.sendFile(path.join(__dirname, "index.html")));
app.get("/admin.html", (req, res) => res.sendFile(path.join(__dirname, "admin.html")));
app.get("/style.css", (req, res) => res.sendFile(path.join(__dirname, "style.css")));
app.use("/css", express.static(path.join(__dirname, "css")));
app.use("/js", express.static(path.join(__dirname, "js")));

// Mount API routes
app.use("/api", publicRouter);
app.use("/api/admin", adminRouter);

// API 404 handler
app.use("/api", (req, res) => {
    res.status(404).json({ error: `API endpoint not found: ${req.method} ${req.originalUrl}` });
});

// Global error handler (handles malformed JSON, CORS errors, and unexpected failures cleanly)
app.use((err, req, res, next) => {
    if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
        return res.status(400).json({ error: "Invalid JSON request body." });
    }
    if (err && err.message === "Not allowed by CORS") {
        return res.status(403).json({ error: "Origin not permitted by CORS policy." });
    }
    console.error("❌ Unhandled server error:", err);
    return res.status(500).json({ error: "Internal server error." });
});

app.listen(PORT, () => {
    console.log(`🚌 TORA server running on http://localhost:${PORT}`);
});
