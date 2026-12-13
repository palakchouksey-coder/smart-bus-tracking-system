const express = require("express");
const { getState, saveNow, generateId, sanitizeUser } = require("../db/store");
const { hashPassword, requireAuth, requireRole } = require("../utils/auth");
const { evaluateBusTelemetry, pushAlert } = require("../services/tracker");
const { enrichBus } = require("./publicRoutes");

const router = express.Router();

// Protect all admin routes
router.use(requireAuth, requireRole("admin"));

// Full admin operations snapshot
router.get("/overview", (req, res) => {
    const db = getState();
    const buses = db.buses.map((b) => enrichBus(b, db));
    const students = db.users.filter((u) => u.role === "student").map(sanitizeUser);
    const activeAlerts = db.alerts.filter((a) => a.status === "Active");
    const criticalSos = activeAlerts.filter((a) => a.type === "sos");

    const completedTrips = db.trips.filter((t) => t.status !== "In Progress");
    const onTimeCount = completedTrips.filter((t) => (t.delayMin || 0) <= 2).length;
    const onTimeRate = completedTrips.length
        ? Math.round((onTimeCount / completedTrips.length) * 100)
        : 100;

    res.json({
        kpis: {
            totalBuses: buses.length,
            activeBuses: buses.filter((b) => b.status === "Active").length,
            inactiveBuses: buses.filter((b) => b.status === "Inactive").length,
            offlineBuses: buses.filter((b) => b.status === "Offline").length,
            totalDrivers: db.drivers.length,
            totalRoutes: db.routes.length,
            totalStudents: students.length,
            activeAlerts: activeAlerts.length,
            criticalSos: criticalSos.length,
            tripsToday: db.trips.filter(
                (t) => new Date(t.startedAt).toDateString() === new Date().toDateString()
            ).length,
            onTimeRate
        },
        settings: db.settings,
        buses,
        drivers: db.drivers,
        routes: db.routes,
        students,
        alerts: db.alerts,
        trips: db.trips
    });
});

// Toggle real-time simulation
router.post("/simulation", (req, res) => {
    const db = getState();
    const { enabled } = req.body || {};
    db.settings.simulationEnabled = Boolean(enabled);
    saveNow();
    res.json({
        simulationEnabled: db.settings.simulationEnabled,
        message: db.settings.simulationEnabled
            ? "Live GPS simulation resumed."
            : "Live GPS simulation paused."
    });
});

// ==================== BUS MANAGEMENT ====================

router.post("/buses", (req, res) => {
    const { busNumber, plateNumber, routeId, driverId, capacity, status, iotDeviceId } = req.body || {};
    const cleanBusNum = busNumber ? String(busNumber).trim().toUpperCase() : "";
    if (!cleanBusNum) {
        return res.status(400).json({ error: "Bus number is required (e.g., BUS 04)." });
    }

    const db = getState();
    if (db.buses.some((b) => b.busNumber.toUpperCase() === cleanBusNum)) {
        return res.status(409).json({ error: `Bus ${cleanBusNum} already exists.` });
    }

    const cleanIotId = iotDeviceId
        ? String(iotDeviceId).trim()
        : `TORA-ESP32-${String(db.buses.length + 1).padStart(2, "0")}`;
    if (db.buses.some((b) => b.iotDeviceId === cleanIotId)) {
        return res.status(409).json({ error: `IoT Device ID ${cleanIotId} is already assigned to another bus.` });
    }

    const cleanStatus = status && ["Active", "Inactive", "Offline"].includes(status) ? status : "Inactive";
    const parsedCap = Number(capacity);
    const validCap = Number.isFinite(parsedCap) && parsedCap >= 10 && parsedCap <= 120 ? Math.round(parsedCap) : 44;

    const route = routeId ? db.routes.find((r) => r.id === routeId) : db.routes[0];
    if (routeId && !route) {
        return res.status(400).json({ error: "Selected route does not exist." });
    }
    if (driverId && !db.drivers.some((d) => d.id === driverId)) {
        return res.status(400).json({ error: "Selected driver does not exist." });
    }

    const startStop = route && route.stops && route.stops[0] ? route.stops[0] : { lat: 23.2599, lng: 77.4126, name: "LNCT Campus" };

    const newBus = {
        id: generateId("bus"),
        busNumber: cleanBusNum,
        plateNumber: plateNumber ? String(plateNumber).trim().toUpperCase() : "MP-04-PA-0000",
        routeId: route ? route.id : null,
        driverId: driverId || null,
        capacity: validCap,
        occupancy: 0,
        status: cleanStatus,
        iotDeviceId: cleanIotId,
        iotApiKey: `tora-dev-key-${generateId("k").slice(-6)}`,
        gpsSource: "simulator",
        lat: startStop.lat,
        lng: startStop.lng,
        speedKmh: cleanStatus === "Active" ? 28 : 0,
        heading: 0,
        currentStopIndex: 0,
        progressToNext: 0,
        direction: 1,
        currentStop: startStop.name,
        nextStop: route && route.stops[1] ? route.stops[1].name : startStop.name,
        etaMinutes: cleanStatus === "Active" ? 8 : null,
        delayMinutes: 0,
        lastUpdated: new Date().toISOString(),
        lastGeofenceStopId: startStop.id || null
    };

    evaluateBusTelemetry(newBus);
    db.buses.push(newBus);
    saveNow();
    res.status(201).json({ bus: enrichBus(newBus, db) });
});

router.patch("/buses/:id", (req, res) => {
    const db = getState();
    const bus = db.buses.find((b) => b.id === req.params.id);
    if (!bus) return res.status(404).json({ error: "Bus not found." });

    const { busNumber, plateNumber, routeId, driverId, capacity, occupancy, status, iotDeviceId, delayMinutes } = req.body || {};
    if (busNumber !== undefined) {
        const cleanBusNum = String(busNumber).trim().toUpperCase();
        if (!cleanBusNum) return res.status(400).json({ error: "Bus number cannot be empty." });
        if (db.buses.some((b) => b.id !== bus.id && b.busNumber.toUpperCase() === cleanBusNum)) {
            return res.status(409).json({ error: `Bus ${cleanBusNum} already exists.` });
        }
        bus.busNumber = cleanBusNum;
    }
    if (plateNumber !== undefined) bus.plateNumber = String(plateNumber).trim().toUpperCase();
    if (routeId !== undefined) {
        if (routeId && !db.routes.some((r) => r.id === routeId)) {
            return res.status(400).json({ error: "Selected route does not exist." });
        }
        bus.routeId = routeId;
        bus.currentStopIndex = 0;
        bus.progressToNext = 0;
        const route = db.routes.find((r) => r.id === routeId);
        if (route && route.stops[0]) {
            bus.lat = route.stops[0].lat;
            bus.lng = route.stops[0].lng;
        }
    }
    if (driverId !== undefined) {
        if (driverId && !db.drivers.some((d) => d.id === driverId)) {
            return res.status(400).json({ error: "Selected driver does not exist." });
        }
        bus.driverId = driverId || null;
    }
    if (capacity !== undefined) {
        const cap = Number(capacity);
        if (!Number.isFinite(cap) || cap < 10 || cap > 120) {
            return res.status(400).json({ error: "Capacity must be between 10 and 120." });
        }
        bus.capacity = Math.round(cap);
    }
    if (occupancy !== undefined) bus.occupancy = Math.max(0, Math.min(bus.capacity, Number(occupancy) || 0));
    if (iotDeviceId !== undefined) {
        const cleanIot = String(iotDeviceId).trim();
        if (db.buses.some((b) => b.id !== bus.id && b.iotDeviceId === cleanIot)) {
            return res.status(409).json({ error: `IoT Device ID ${cleanIot} is already in use.` });
        }
        bus.iotDeviceId = cleanIot;
    }
    if (delayMinutes !== undefined) bus.delayMinutes = Math.max(0, Number(delayMinutes) || 0);
    if (status !== undefined) {
        if (!["Active", "Inactive", "Offline"].includes(status)) {
            return res.status(400).json({ error: "Status must be Active, Inactive, or Offline." });
        }
        bus.status = status;
        bus.lastUpdated = new Date().toISOString();
        if (status !== "Active") {
            bus.speedKmh = 0;
            bus.etaMinutes = null;
        }
    }

    evaluateBusTelemetry(bus);
    saveNow();
    res.json({ bus: enrichBus(bus, db) });
});

router.post("/buses/:id/status", (req, res) => {
    const db = getState();
    const bus = db.buses.find((b) => b.id === req.params.id);
    if (!bus) return res.status(404).json({ error: "Bus not found." });

    const { status } = req.body || {};
    if (!["Active", "Inactive", "Offline"].includes(status)) {
        return res.status(400).json({ error: "Status must be Active, Inactive, or Offline." });
    }

    const prevStatus = bus.status;
    bus.status = status;
    bus.lastUpdated = new Date().toISOString();

    if (status !== "Active") {
        bus.speedKmh = 0;
        bus.etaMinutes = null;
        // Close any open in-progress trip for this bus
        const activeTrip = db.trips.find((t) => t.busId === bus.id && t.status === "In Progress");
        if (activeTrip) {
            activeTrip.endedAt = new Date().toISOString();
            activeTrip.status = status === "Offline" ? "Interrupted" : "Completed";
            activeTrip.durationMin = Math.max(
                1,
                Math.round((new Date(activeTrip.endedAt) - new Date(activeTrip.startedAt)) / 60000)
            );
        }
    } else if (prevStatus !== "Active") {
        bus.speedKmh = 28;
        const route = db.routes.find((r) => r.id === bus.routeId);
        const driver = db.drivers.find((d) => d.id === bus.driverId);
        db.trips.unshift({
            id: generateId("trip"),
            busId: bus.id,
            busNumber: bus.busNumber,
            routeId: bus.routeId,
            routeName: route ? route.name : "Unassigned",
            driverName: driver ? driver.name : "Unassigned",
            startedAt: new Date().toISOString(),
            endedAt: null,
            durationMin: 0,
            distanceKm: route ? route.distanceKm : 0,
            passengers: bus.occupancy || 18,
            delayMin: bus.delayMinutes || 0,
            status: "In Progress"
        });
    }

    evaluateBusTelemetry(bus);
    saveNow();
    res.json({ bus: enrichBus(bus, db) });
});

router.delete("/buses/:id", (req, res) => {
    const db = getState();
    const idx = db.buses.findIndex((b) => b.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: "Bus not found." });
    db.buses.splice(idx, 1);
    saveNow();
    res.json({ message: "Bus deleted successfully." });
});

// ==================== DRIVER MANAGEMENT ====================

router.get("/drivers", (req, res) => {
    res.json(getState().drivers);
});

router.post("/drivers", (req, res) => {
    const { name, phone, licenseNumber, experienceYears, status } = req.body || {};
    if (!name || !phone) {
        return res.status(400).json({ error: "Driver name and phone are required." });
    }
    const db = getState();
    const driver = {
        id: generateId("drv"),
        name: String(name).trim(),
        phone: String(phone).trim(),
        licenseNumber: licenseNumber ? String(licenseNumber).trim().toUpperCase() : "MP04-DL-PENDING",
        experienceYears: Number(experienceYears) || 1,
        status: status || "On Duty"
    };
    db.drivers.push(driver);
    saveNow();
    res.status(201).json({ driver });
});

router.patch("/drivers/:id", (req, res) => {
    const db = getState();
    const driver = db.drivers.find((d) => d.id === req.params.id);
    if (!driver) return res.status(404).json({ error: "Driver not found." });

    const { name, phone, licenseNumber, experienceYears, status } = req.body || {};
    if (name !== undefined) driver.name = String(name).trim();
    if (phone !== undefined) driver.phone = String(phone).trim();
    if (licenseNumber !== undefined) driver.licenseNumber = String(licenseNumber).trim().toUpperCase();
    if (experienceYears !== undefined) driver.experienceYears = Number(experienceYears) || 1;
    if (status !== undefined) driver.status = status;

    saveNow();
    res.json({ driver });
});

router.delete("/drivers/:id", (req, res) => {
    const db = getState();
    const idx = db.drivers.findIndex((d) => d.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: "Driver not found." });
    db.drivers.splice(idx, 1);
    // Unassign from any buses
    db.buses.forEach((b) => {
        if (b.driverId === req.params.id) b.driverId = null;
    });
    saveNow();
    res.json({ message: "Driver removed." });
});

// ==================== ROUTE & STOP MANAGEMENT ====================

function parseValidatedStops(stops) {
    if (!Array.isArray(stops) || stops.length < 2) {
        return { error: "At least 2 stops are required." };
    }
    const formatted = [];
    for (let idx = 0; idx < stops.length; idx++) {
        const s = stops[idx] || {};
        const name = s.name ? String(s.name).trim() : "";
        const lat = Number(s.lat);
        const lng = Number(s.lng);
        if (!name || !Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
            return { error: `Stop ${idx + 1} requires a valid name, latitude (-90..90), and longitude (-180..180).` };
        }
        formatted.push({
            id: s.id || generateId("stop"),
            name,
            label: idx === 0 ? "Starting Point" : idx === stops.length - 1 ? "Final Stop" : `Stop 0${idx + 1}`,
            lat,
            lng,
            geofenceRadiusM: Math.max(50, Math.min(2000, Number(s.geofenceRadiusM) || 250)),
            scheduledOffsetMin: Math.max(0, Number(s.scheduledOffsetMin) || idx * 8)
        });
    }
    return { stops: formatted };
}

router.post("/routes", (req, res) => {
    const { code, name, estimatedDurationMin, distanceKm, color, stops } = req.body || {};
    if (!name || !String(name).trim()) {
        return res.status(400).json({ error: "Route name is required." });
    }

    const parsed = parseValidatedStops(stops);
    if (parsed.error) {
        return res.status(400).json({ error: parsed.error });
    }

    const db = getState();
    const cleanCode = code ? String(code).trim().toUpperCase() : `ROUTE 0${db.routes.length + 1}`;
    if (db.routes.some((r) => r.code.toUpperCase() === cleanCode)) {
        return res.status(409).json({ error: `Route code ${cleanCode} already exists.` });
    }

    const formattedStops = parsed.stops;

    const newRoute = {
        id: generateId("route"),
        code: cleanCode,
        name: String(name).trim(),
        origin: formattedStops[0].name,
        destination: formattedStops[formattedStops.length - 1].name,
        status: "Active",
        estimatedDurationMin: Number(estimatedDurationMin) || 30,
        distanceKm: Number(distanceKm) || 15,
        color: color || "#8b68bd",
        stops: formattedStops
    };

    db.routes.push(newRoute);
    saveNow();
    res.status(201).json({ route: newRoute });
});

router.patch("/routes/:id", (req, res) => {
    const db = getState();
    const route = db.routes.find((r) => r.id === req.params.id);
    if (!route) return res.status(404).json({ error: "Route not found." });

    const { code, name, status, estimatedDurationMin, distanceKm, color, stops } = req.body || {};
    if (code !== undefined) {
        const cleanCode = String(code).trim().toUpperCase();
        if (db.routes.some((r) => r.id !== route.id && r.code.toUpperCase() === cleanCode)) {
            return res.status(409).json({ error: `Route code ${cleanCode} already exists.` });
        }
        route.code = cleanCode;
    }
    if (name !== undefined) route.name = String(name).trim();
    if (status !== undefined) route.status = status;
    if (estimatedDurationMin !== undefined) route.estimatedDurationMin = Number(estimatedDurationMin) || route.estimatedDurationMin;
    if (distanceKm !== undefined) route.distanceKm = Number(distanceKm) || route.distanceKm;
    if (color !== undefined) route.color = color;
    if (stops !== undefined) {
        const parsed = parseValidatedStops(stops);
        if (parsed.error) return res.status(400).json({ error: parsed.error });
        route.stops = parsed.stops;
        route.origin = route.stops[0].name;
        route.destination = route.stops[route.stops.length - 1].name;

        // Keep buses assigned to this route consistent with updated stop bounds
        db.buses
            .filter((b) => b.routeId === route.id)
            .forEach((b) => {
                if ((b.currentStopIndex || 0) >= route.stops.length) {
                    b.currentStopIndex = 0;
                    b.progressToNext = 0;
                }
                evaluateBusTelemetry(b);
            });
    }

    saveNow();
    res.json({ route });
});

router.delete("/routes/:id", (req, res) => {
    const db = getState();
    const idx = db.routes.findIndex((r) => r.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: "Route not found." });
    db.routes.splice(idx, 1);
    db.buses.forEach((b) => {
        if (b.routeId === req.params.id) b.routeId = null;
    });
    saveNow();
    res.json({ message: "Route deleted." });
});

// ==================== STUDENT ACCOUNT MANAGEMENT ====================

router.get("/students", (req, res) => {
    const db = getState();
    res.json(db.users.filter((u) => u.role === "student").map(sanitizeUser));
});

router.post("/students", (req, res) => {
    const { userId, name, email, phone, department, routeId, boardingStop, password } = req.body || {};
    const cleanId = userId ? String(userId).trim().toUpperCase() : "";
    const cleanName = name ? String(name).trim() : "";
    if (!cleanId || !cleanName) {
        return res.status(400).json({ error: "Student ID and full name are required." });
    }
    const db = getState();
    const cleanEmail = email ? String(email).trim().toLowerCase() : `${cleanId.toLowerCase()}@student.tora.edu`;
    if (
        db.users.some(
            (u) => u.userId.toUpperCase() === cleanId || (u.email && u.email.toLowerCase() === cleanEmail)
        )
    ) {
        return res.status(409).json({ error: "Student ID or email already exists." });
    }

    const student = {
        id: generateId("usr"),
        userId: cleanId,
        name: cleanName,
        email: cleanEmail,
        phone: phone ? String(phone).trim() : "",
        department: department ? String(department).trim() : "B.Tech",
        role: "student",
        routeId: routeId || (db.routes[0] ? db.routes[0].id : null),
        boardingStop: boardingStop ? String(boardingStop).trim() : "",
        status: "Active",
        passwordHash: hashPassword(password || "student123"),
        createdAt: new Date().toISOString()
    };

    db.users.push(student);
    saveNow();
    res.status(201).json({ student: sanitizeUser(student) });
});

router.patch("/students/:id", (req, res) => {
    const db = getState();
    const student = db.users.find((u) => u.id === req.params.id && u.role === "student");
    if (!student) return res.status(404).json({ error: "Student not found." });

    const { name, email, phone, department, routeId, boardingStop, status } = req.body || {};
    if (name !== undefined) student.name = String(name).trim();
    if (email !== undefined) {
        const cleanEmail = String(email).trim().toLowerCase();
        if (db.users.some((u) => u.id !== student.id && u.email && u.email.toLowerCase() === cleanEmail)) {
            return res.status(409).json({ error: "Email is already in use by another account." });
        }
        student.email = cleanEmail;
    }
    if (phone !== undefined) student.phone = String(phone).trim();
    if (department !== undefined) student.department = String(department).trim();
    if (routeId !== undefined) student.routeId = routeId;
    if (boardingStop !== undefined) student.boardingStop = String(boardingStop).trim();
    if (status !== undefined) {
        if (!["Active", "Inactive"].includes(status)) {
            return res.status(400).json({ error: "Student status must be Active or Inactive." });
        }
        student.status = status;
    }

    saveNow();
    res.json({ student: sanitizeUser(student) });
});

router.delete("/students/:id", (req, res) => {
    const db = getState();
    const idx = db.users.findIndex((u) => u.id === req.params.id && u.role === "student");
    if (idx === -1) return res.status(404).json({ error: "Student not found." });
    db.users.splice(idx, 1);
    saveNow();
    res.json({ message: "Student account deleted." });
});

// ==================== ALERTS & BROADCASTS ====================

router.post("/alerts/broadcast", (req, res) => {
    const { title, message, severity, routeId, busId } = req.body || {};
    if (!title || !message) {
        return res.status(400).json({ error: "Alert title and message are required." });
    }
    const db = getState();
    const bus = busId ? db.buses.find((b) => b.id === busId) : null;

    const alert = pushAlert({
        type: "update",
        severity: severity || "info",
        title: String(title).trim(),
        message: String(message).trim(),
        routeId: routeId || null,
        busId: bus ? bus.id : null,
        busNumber: bus ? bus.busNumber : "All Buses",
        reportedBy: req.user.name
    });

    saveNow();
    res.status(201).json({ alert });
});

router.patch("/alerts/:id", (req, res) => {
    const db = getState();
    const alert = db.alerts.find((a) => a.id === req.params.id);
    if (!alert) return res.status(404).json({ error: "Alert not found." });

    const { status } = req.body || {};
    if (status) alert.status = status;
    alert.resolvedBy = req.user.name;
    alert.resolvedAt = new Date().toISOString();

    saveNow();
    res.json({ alert });
});

// ==================== TRIP HISTORY & ANALYTICS ====================

router.get("/analytics", (req, res) => {
    const db = getState();
    const trips = db.trips;

    // Group trips by route
    const routeStats = db.routes.map((route) => {
        const routeTrips = trips.filter((t) => t.routeId === route.id);
        const avgDuration = routeTrips.length
            ? Math.round(routeTrips.reduce((sum, t) => sum + (t.durationMin || 0), 0) / routeTrips.length)
            : route.estimatedDurationMin;
        const avgPassengers = routeTrips.length
            ? Math.round(routeTrips.reduce((sum, t) => sum + (t.passengers || 0), 0) / routeTrips.length)
            : 0;
        const delayedTrips = routeTrips.filter((t) => (t.delayMin || 0) > 2).length;
        return {
            routeId: route.id,
            code: route.code,
            name: route.name,
            tripCount: routeTrips.length,
            avgDurationMin: avgDuration,
            scheduledDurationMin: route.estimatedDurationMin,
            avgPassengers,
            delayedTrips
        };
    });

    const completed = trips.filter((t) => t.status === "Completed").length;
    const delayed = trips.filter((t) => t.status === "Delayed").length;
    const inProgress = trips.filter((t) => t.status === "In Progress").length;

    res.json({
        summary: {
            totalTrips: trips.length,
            completed,
            delayed,
            inProgress,
            totalPassengersServed: trips.reduce((sum, t) => sum + (t.passengers || 0), 0),
            totalDistanceKm: Number(trips.reduce((sum, t) => sum + (t.distanceKm || 0), 0).toFixed(1))
        },
        routeStats,
        trips
    });
});

module.exports = { adminRouter: router };
