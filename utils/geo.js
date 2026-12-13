/**
 * Geospatial and ETA calculation helpers for TORA.
 */

const EARTH_RADIUS_METERS = 6371000;

function toRadians(degrees) {
    return (degrees * Math.PI) / 180;
}

/**
 * Calculates straight-line distance in meters between two GPS coordinates
 * using the Haversine formula.
 */
function haversineMeters(lat1, lng1, lat2, lng2) {
    const dLat = toRadians(lat2 - lat1);
    const dLng = toRadians(lng2 - lng1);
    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(toRadians(lat1)) *
            Math.cos(toRadians(lat2)) *
            Math.sin(dLng / 2) *
            Math.sin(dLng / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return EARTH_RADIUS_METERS * c;
}

/**
 * Linearly interpolates between two GPS points by fraction t in [0, 1].
 */
function interpolateCoords(start, end, t) {
    const clamped = Math.max(0, Math.min(1, t));
    return {
        lat: Number((start.lat + (end.lat - start.lat) * clamped).toFixed(6)),
        lng: Number((start.lng + (end.lng - start.lng) * clamped).toFixed(6))
    };
}

/**
 * Estimates arrival time in minutes given distance in meters and speed in km/h.
 * Uses a realistic city-bus fallback speed if current speed is too low.
 */
function estimateEtaMinutes(distanceMeters, speedKmh = 28) {
    const effectiveSpeedKmh = speedKmh > 8 ? speedKmh : 24;
    const metersPerMinute = (effectiveSpeedKmh * 1000) / 60;
    const rawMinutes = distanceMeters / metersPerMinute;
    // Factor in typical road curvature vs straight-line distance (~1.25x)
    return Math.max(1, Math.round(rawMinutes * 1.25));
}

module.exports = {
    haversineMeters,
    interpolateCoords,
    estimateEtaMinutes
};
