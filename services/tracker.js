const { getState, generateId, scheduleSave, saveNow } = require("../db/store");
const { haversineMeters, interpolateCoords, estimateEtaMinutes } = require("../utils/geo");

const MAX_ALERTS = 80;
let tickHandle = null;

/**
 * Computes distance-based heading in degrees from point A to point B.
 */
function computeBearing(lat1, lng1, lat2, lng2) {
    const dLng = ((lng2 - lng1) * Math.PI) / 180;
    const y = Math.sin(dLng) * Math.cos((lat2 * Math.PI) / 180);
    const x =
        Math.cos((lat1 * Math.PI) / 180) * Math.sin((lat2 * Math.PI) / 180) -
        Math.sin((lat1 * Math.PI) / 180) *
            Math.cos((lat2 * Math.PI) / 180) *
            Math.cos(dLng);
    const brng = (Math.atan2(y, x) * 180) / Math.PI;
    return Math.round((brng + 360) % 360);
}

/**
 * Adds a notification/alert to the top of the alerts feed and caps list size.
 */
function pushAlert(alertData) {
    const db = getState();
    const alert = {
        id: generateId("alt"),
        status: "Active",
        createdAt: new Date().toISOString(),
        ...alertData
    };
    db.alerts.unshift(alert);
    if (db.alerts.length > MAX_ALERTS) {
        db.alerts.length = MAX_ALERTS;
    }
    return alert;
}

/**
 * Checks if a bus has entered any stop's geofence on its assigned route,
 * updates currentStop/nextStop/ETA, and emits geofence alerts on stop arrival.
 */
function evaluateBusTelemetry(bus) {
    const db = getState();
    const route = db.routes.find((r) => r.id === bus.routeId);
    if (!route || !route.stops || route.stops.length === 0) {
        bus.currentStop = "Unassigned";
        bus.nextStop = "N/A";
        bus.etaMinutes = null;
        return;
    }

    const stops = route.stops;
    let nearestIdx = 0;
    let nearestDist = Infinity;

    stops.forEach((stop, idx) => {
        const dist = haversineMeters(bus.lat, bus.lng, stop.lat, stop.lng);
        if (dist < nearestDist) {
            nearestDist = dist;
            nearestIdx = idx;
        }
    });

    const nearestStop = stops[nearestIdx];
    const geofenceRadius = nearestStop.geofenceRadiusM || 250;

    if (nearestDist <= geofenceRadius && bus.lastGeofenceStopId !== nearestStop.id) {
        bus.lastGeofenceStopId = nearestStop.id;
        bus.currentStopIndex = nearestIdx;
        bus.currentStop = nearestStop.name;

        if (bus.status === "Active") {
            pushAlert({
                type: "geofence",
                severity: "info",
                title: `${bus.busNumber} Reached ${nearestStop.name}`,
                message: `${bus.busNumber} entered the ${geofenceRadius}m geofence at ${nearestStop.name} (${route.name}).`,
                busId: bus.id,
                busNumber: bus.busNumber,
                routeId: route.id,
                stopName: nearestStop.name,
                reportedBy: "TORA Geofence Engine"
            });
        }
    }

    // Determine next stop according to travel direction
    const dir = bus.direction === -1 ? -1 : 1;
    let nextIdx = (bus.currentStopIndex ?? nearestIdx) + dir;
    if (nextIdx >= stops.length) nextIdx = Math.max(0, stops.length - 2);
    if (nextIdx < 0) nextIdx = Math.min(1, stops.length - 1);

    const nextStop = stops[nextIdx] || nearestStop;
    const currentStopObj = stops[bus.currentStopIndex ?? nearestIdx] || nearestStop;

    bus.currentStop = currentStopObj.name;
    bus.nextStop = nextStop.name;

    if (bus.status !== "Active") {
        bus.etaMinutes = null;
    } else {
        const distToNext = haversineMeters(bus.lat, bus.lng, nextStop.lat, nextStop.lng);
        bus.etaMinutes = estimateEtaMinutes(distToNext, bus.speedKmh);
    }
}

/**
 * Advances simulated active buses smoothly along their route stops.
 */
function stepSimulation() {
    const db = getState();
    const nowMs = Date.now();
    const offlineThresholdMs = (db.settings.offlineThresholdSeconds || 45) * 1000;
    let changed = false;

    for (const bus of db.buses) {
        // Check if an IoT-driven bus went silent past threshold
        if (bus.gpsSource === "iot" && bus.status === "Active" && bus.lastUpdated) {
            const elapsed = nowMs - new Date(bus.lastUpdated).getTime();
            if (elapsed > offlineThresholdMs) {
                bus.status = "Offline";
                bus.speedKmh = 0;
                bus.etaMinutes = null;
                pushAlert({
                    type: "offline",
                    severity: "warning",
                    title: `${bus.busNumber} Went Offline`,
                    message: `No GPS heartbeat received from IoT device ${bus.iotDeviceId} for over ${db.settings.offlineThresholdSeconds}s.`,
                    busId: bus.id,
                    busNumber: bus.busNumber,
                    routeId: bus.routeId,
                    reportedBy: "Heartbeat Monitor"
                });
                changed = true;
            }
        }

        if (!db.settings.simulationEnabled) continue;
        if (bus.status !== "Active") continue;

        // If real IoT data arrived within last 15 seconds, yield to live IoT telemetry
        if (bus.gpsSource === "iot" && bus.lastUpdated) {
            const ageMs = nowMs - new Date(bus.lastUpdated).getTime();
            if (ageMs < 15000) continue;
        }

        const route = db.routes.find((r) => r.id === bus.routeId);
        if (!route || !route.stops || route.stops.length < 2) continue;

        const stops = route.stops;
        let idx = typeof bus.currentStopIndex === "number" ? bus.currentStopIndex : 0;
        if (idx >= stops.length) idx = stops.length - 1;
        if (idx < 0) idx = 0;

        let dir = bus.direction === -1 ? -1 : 1;
        let targetIdx = idx + dir;

        if (targetIdx >= stops.length) {
            dir = -1;
            bus.direction = -1;
            targetIdx = stops.length - 2;
        } else if (targetIdx < 0) {
            dir = 1;
            bus.direction = 1;
            targetIdx = 1;
        }

        const fromStop = stops[idx];
        const toStop = stops[targetIdx];

        const segmentDist = Math.max(200, haversineMeters(fromStop.lat, fromStop.lng, toStop.lat, toStop.lng));
        // Move ~140m per 2.5s tick (~20-40 km/h scaled slightly for smooth demo visibility)
        const stepFraction = 140 / segmentDist;
        let progress = (bus.progressToNext || 0) + stepFraction;

        if (progress >= 1) {
            bus.currentStopIndex = targetIdx;
            bus.progressToNext = 0;
            bus.lat = toStop.lat;
            bus.lng = toStop.lng;
        } else {
            bus.progressToNext = Number(progress.toFixed(4));
            const nextPos = interpolateCoords(fromStop, toStop, progress);
            bus.lat = nextPos.lat;
            bus.lng = nextPos.lng;
        }

        bus.heading = computeBearing(fromStop.lat, fromStop.lng, toStop.lat, toStop.lng);
        bus.speedKmh = Math.round(28 + Math.sin(nowMs / 4000 + idx) * 8);
        bus.lastUpdated = new Date(nowMs).toISOString();
        bus.gpsSource = "simulator";

        evaluateBusTelemetry(bus);
        changed = true;
    }

    if (changed) {
        scheduleSave();
    }
}

/**
 * Processes an incoming GPS ping from an IoT device (ESP32/GPS) or Driver mobile client.
 */
function ingestIoTGps({ deviceId, busId, lat, lng, speedKmh, heading, occupancy }) {
    const db = getState();
    const bus = db.buses.find(
        (b) => (deviceId && b.iotDeviceId === deviceId) || (busId && b.id === busId)
    );
    if (!bus) return null;

    const prevStatus = bus.status;
    bus.lat = Number(lat);
    bus.lng = Number(lng);
    bus.speedKmh = typeof speedKmh === "number" ? Math.max(0, Math.round(speedKmh)) : bus.speedKmh || 25;
    if (typeof heading === "number") bus.heading = Math.round(heading);
    if (typeof occupancy === "number") bus.occupancy = Math.max(0, Math.min(bus.capacity, occupancy));
    bus.status = "Active";
    bus.gpsSource = "iot";
    bus.lastUpdated = new Date().toISOString();

    if (prevStatus === "Offline") {
        pushAlert({
            type: "recovery",
            severity: "info",
            title: `${bus.busNumber} Back Online`,
            message: `IoT GPS telemetry restored for ${bus.busNumber}.`,
            busId: bus.id,
            busNumber: bus.busNumber,
            routeId: bus.routeId,
            reportedBy: "IoT Telemetry Gateway"
        });
    }

    evaluateBusTelemetry(bus);
    saveNow();
    return bus;
}

function startTrackingEngine() {
    if (tickHandle) return;
    // Initialize telemetry fields on startup
    const db = getState();
    db.buses.forEach((bus) => evaluateBusTelemetry(bus));
    tickHandle = setInterval(stepSimulation, 2500);
}

function stopTrackingEngine() {
    if (tickHandle) {
        clearInterval(tickHandle);
        tickHandle = null;
    }
}

module.exports = {
    startTrackingEngine,
    stopTrackingEngine,
    stepSimulation,
    evaluateBusTelemetry,
    ingestIoTGps,
    pushAlert
};
