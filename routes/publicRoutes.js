const express = require("express");
const { getState, saveNow, generateId, sanitizeUser } = require("../db/store");
const {
    hashPassword,
    verifyPassword,
    signToken,
    optionalAuth,
    requireAuth
} = require("../utils/auth");
const { ingestIoTGps, pushAlert } = require("../services/tracker");

const router = express.Router();

/**
 * Helper: enriches a bus record with its route name and driver details.
 */
function enrichBus(bus, db) {
    const route = db.routes.find((r) => r.id === bus.routeId);
    const driver = db.drivers.find((d) => d.id === bus.driverId);
    return {
        id: bus.id,
        busNumber: bus.busNumber,
        plateNumber: bus.plateNumber,
        routeId: bus.routeId,
        route: route ? route.name : "Unassigned",
        routeCode: route ? route.code : "",
        routeColor: route ? route.color : "#8b68bd",
        driverId: bus.driverId,
        driverName: driver ? driver.name : "Unassigned",
        driverPhone: driver ? driver.phone : "",
        capacity: bus.capacity,
        occupancy: bus.occupancy,
        status: bus.status,
        iotDeviceId: bus.iotDeviceId,
        gpsSource: bus.gpsSource,
        lat: bus.lat,
        lng: bus.lng,
        speedKmh: bus.speedKmh,
        heading: bus.heading,
        currentStop: bus.currentStop,
        nextStop: bus.nextStop,
        etaMinutes: bus.etaMinutes,
        delayMinutes: bus.delayMinutes || 0,
        lastUpdated: bus.lastUpdated
    };
}

// Health check
router.get("/health", (req, res) => {
    const db = getState();
    res.json({
        status: "ok",
        app: "TORA",
        fullName: "Transit Operations & Route Analytics",
        message: "🚌 TORA Backend is Working!",
        simulationEnabled: db.settings.simulationEnabled,
        timestamp: new Date().toISOString()
    });
});

// Login (Student or Admin)
router.post("/auth/login", (req, res) => {
    const { userId, password } = req.body || {};
    if (!userId || !password) {
        return res.status(400).json({ error: "Please enter both ID/Email and password." });
    }

    const db = getState();
    const lookup = String(userId).trim().toLowerCase();
    const user = db.users.find(
        (u) =>
            u.userId.toLowerCase() === lookup ||
            (u.email && u.email.toLowerCase() === lookup)
    );

    if (!user || !verifyPassword(password, user.passwordHash)) {
        return res.status(401).json({ error: "Invalid Student/Admin ID or password." });
    }

    if (user.status !== "Active") {
        return res.status(403).json({ error: "This account is currently deactivated. Contact transport admin." });
    }

    const token = signToken({
        id: user.id,
        userId: user.userId,
        role: user.role,
        name: user.name
    });

    res.json({
        token,
        user: sanitizeUser(user)
    });
});

// Student self-registration
router.post("/auth/register", (req, res) => {
    const { userId, name, email, phone, department, routeId, boardingStop, password } = req.body || {};
    const cleanId = userId ? String(userId).trim().toUpperCase() : "";
    const cleanName = name ? String(name).trim() : "";

    if (!cleanId || !cleanName || !password) {
        return res.status(400).json({ error: "Student ID, full name, and password are required." });
    }
    if (String(password).length < 6) {
        return res.status(400).json({ error: "Password must be at least 6 characters long." });
    }

    const db = getState();
    const cleanEmail = email ? String(email).trim().toLowerCase() : `${cleanId.toLowerCase()}@student.tora.edu`;
    const exists = db.users.some(
        (u) =>
            u.userId.toUpperCase() === cleanId ||
            (u.email && u.email.toLowerCase() === cleanEmail)
    );
    if (exists) {
        return res.status(409).json({ error: "A student with this ID or email already exists." });
    }

    const validRoute = routeId ? db.routes.find((r) => r.id === routeId) : db.routes[0];

    const newUser = {
        id: generateId("usr"),
        userId: cleanId,
        name: cleanName,
        email: cleanEmail,
        phone: phone ? String(phone).trim() : "",
        department: department ? String(department).trim() : "Student",
        role: "student",
        routeId: validRoute ? validRoute.id : null,
        boardingStop: boardingStop ? String(boardingStop).trim() : "",
        status: "Active",
        passwordHash: hashPassword(password),
        createdAt: new Date().toISOString()
    };

    db.users.push(newUser);
    saveNow();

    const token = signToken({
        id: newUser.id,
        userId: newUser.userId,
        role: newUser.role,
        name: newUser.name
    });

    res.status(201).json({
        token,
        user: sanitizeUser(newUser)
    });
});

// Current authenticated user profile
router.get("/auth/me", requireAuth, (req, res) => {
    const db = getState();
    const user = db.users.find((u) => u.id === req.user.id);
    if (!user) return res.status(404).json({ error: "User not found." });
    res.json({ user: sanitizeUser(user) });
});

// Update student boarding stop / preferred route
router.patch("/auth/me", requireAuth, (req, res) => {
    const db = getState();
    const user = db.users.find((u) => u.id === req.user.id);
    if (!user) return res.status(404).json({ error: "User not found." });

    const { routeId, boardingStop, phone } = req.body || {};
    if (routeId !== undefined) {
        if (routeId !== null && !db.routes.some((r) => r.id === routeId)) {
            return res.status(400).json({ error: "Selected route does not exist." });
        }
        user.routeId = routeId;
    }
    if (boardingStop !== undefined) user.boardingStop = String(boardingStop).trim();
    if (phone !== undefined) user.phone = String(phone).trim();

    saveNow();
    res.json({ user: sanitizeUser(user) });
});

// List all buses with live telemetry
router.get("/buses", (req, res) => {
    const db = getState();
    const enriched = db.buses.map((b) => enrichBus(b, db));
    res.json(enriched);
});

// Get single bus telemetry
router.get("/buses/:id", (req, res) => {
    const db = getState();
    const bus = db.buses.find((b) => b.id === req.params.id);
    if (!bus) return res.status(404).json({ error: "Bus not found." });
    res.json(enrichBus(bus, db));
});

// List all routes & stops
router.get("/routes", (req, res) => {
    const db = getState();
    const routes = db.routes.map((route) => {
        const assignedBuses = db.buses
            .filter((b) => b.routeId === route.id)
            .map((b) => ({
                id: b.id,
                busNumber: b.busNumber,
                status: b.status,
                etaMinutes: b.etaMinutes
            }));
        return {
            ...route,
            assignedBuses
        };
    });
    res.json(routes);
});

// Public alerts & journey updates feed
router.get("/alerts", (req, res) => {
    const db = getState();
    const { routeId, type, status } = req.query;
    let items = db.alerts;
    if (routeId) items = items.filter((a) => !a.routeId || a.routeId === routeId);
    if (type) items = items.filter((a) => a.type === type);
    if (status) items = items.filter((a) => a.status === status);
    res.json(items.slice(0, 40));
});

// Student / Driver Emergency SOS submission
router.post("/alerts/sos", optionalAuth, (req, res) => {
    const { category, message, busId, lat, lng, contactName, contactPhone } = req.body || {};
    const db = getState();
    const bus = busId ? db.buses.find((b) => b.id === busId) : null;

    const reporter = req.user
        ? `${req.user.name} (${req.user.userId})`
        : contactName
        ? `${contactName}${contactPhone ? ` (${contactPhone})` : ""}`
        : "Campus Student";

    const safeCategory = category ? String(category).trim() : "General Emergency";
    const safeMsg = message
        ? String(message).trim()
        : `Emergency assistance requested (${safeCategory}).`;

    const alert = pushAlert({
        type: "sos",
        severity: "critical",
        title: `SOS Alert: ${safeCategory}${bus ? ` (${bus.busNumber})` : ""}`,
        message: safeMsg,
        busId: bus ? bus.id : null,
        busNumber: bus ? bus.busNumber : "General",
        routeId: bus ? bus.routeId : null,
        lat: typeof lat === "number" ? lat : bus ? bus.lat : 23.2599,
        lng: typeof lng === "number" ? lng : bus ? bus.lng : 77.4126,
        reportedBy: reporter,
        contactPhone: contactPhone || ""
    });

    saveNow();
    res.status(201).json({
        message: "Emergency SOS alert sent to Transport Control & Campus Security.",
        alert
    });
});

// IoT GPS ingestion endpoint (for ESP32 / NEO-6M GPS or mobile driver app)
router.post("/iot/gps", optionalAuth, (req, res) => {
    const { deviceId, busId, apiKey, lat, lng, speedKmh, heading, occupancy } = req.body || {};

    if (
        typeof lat !== "number" ||
        typeof lng !== "number" ||
        !Number.isFinite(lat) ||
        !Number.isFinite(lng) ||
        lat < -90 ||
        lat > 90 ||
        lng < -180 ||
        lng > 180
    ) {
        return res.status(400).json({ error: "Valid numeric lat (-90..90) and lng (-180..180) coordinates are required." });
    }

    const db = getState();
    const target = db.buses.find(
        (b) => (deviceId && b.iotDeviceId === deviceId) || (busId && b.id === busId)
    );
    if (!target) {
        return res.status(404).json({ error: "No matching bus or IoT device found." });
    }

    const isAdmin = req.user && req.user.role === "admin";
    if (!isAdmin && target.iotApiKey && apiKey !== target.iotApiKey) {
        return res.status(403).json({ error: "Invalid IoT device API key." });
    }

    const updated = ingestIoTGps({ deviceId, busId, lat, lng, speedKmh, heading, occupancy });
    res.json({
        message: "IoT GPS telemetry updated.",
        bus: enrichBus(updated, db)
    });
});

module.exports = {
    publicRouter: router,
    enrichBus
};
