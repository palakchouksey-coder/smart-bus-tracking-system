const { hashPassword } = require("../utils/auth");

/**
 * Generates initial seed data for TORA (Bhopal / LNCT Campus context).
 * Used only on first launch when data/tora-db.json does not exist yet.
 */
function createSeedData() {
    const now = new Date();
    const hoursAgo = (h) => new Date(now.getTime() - h * 3600 * 1000).toISOString();
    const daysAgo = (d, h = 8) => {
        const dt = new Date(now);
        dt.setDate(dt.getDate() - d);
        dt.setHours(h, 30, 0, 0);
        return dt.toISOString();
    };

    const routes = [
        {
            id: "route-01",
            code: "ROUTE 01",
            name: "LNCT Campus → City Center",
            origin: "LNCT Campus",
            destination: "City Center",
            status: "Active",
            estimatedDurationMin: 25,
            distanceKm: 14.2,
            color: "#8b68bd",
            stops: [
                {
                    id: "stop-r1-1",
                    name: "LNCT Campus Gate",
                    label: "Starting Point",
                    lat: 23.2512,
                    lng: 77.5236,
                    geofenceRadiusM: 250,
                    scheduledOffsetMin: 0
                },
                {
                    id: "stop-r1-2",
                    name: "Anand Nagar",
                    label: "Stop 02",
                    lat: 23.2554,
                    lng: 77.4841,
                    geofenceRadiusM: 250,
                    scheduledOffsetMin: 7
                },
                {
                    id: "stop-r1-3",
                    name: "Hostel Square",
                    label: "Stop 03",
                    lat: 23.2468,
                    lng: 77.4485,
                    geofenceRadiusM: 250,
                    scheduledOffsetMin: 13
                },
                {
                    id: "stop-r1-4",
                    name: "MP Nagar Zone 1",
                    label: "Stop 04",
                    lat: 23.2332,
                    lng: 77.4343,
                    geofenceRadiusM: 250,
                    scheduledOffsetMin: 19
                },
                {
                    id: "stop-r1-5",
                    name: "City Center",
                    label: "Final Stop",
                    lat: 23.2395,
                    lng: 77.4065,
                    geofenceRadiusM: 250,
                    scheduledOffsetMin: 25
                }
            ]
        },
        {
            id: "route-02",
            code: "ROUTE 02",
            name: "LNCT Campus → Airport",
            origin: "LNCT Campus",
            destination: "Raja Bhoj Airport",
            status: "Active",
            estimatedDurationMin: 35,
            distanceKm: 22.8,
            color: "#5b8def",
            stops: [
                {
                    id: "stop-r2-1",
                    name: "LNCT Campus Gate",
                    label: "Starting Point",
                    lat: 23.2512,
                    lng: 77.5236,
                    geofenceRadiusM: 250,
                    scheduledOffsetMin: 0
                },
                {
                    id: "stop-r2-2",
                    name: "Ayodhya Bypass",
                    label: "Stop 02",
                    lat: 23.2745,
                    lng: 77.4792,
                    geofenceRadiusM: 250,
                    scheduledOffsetMin: 10
                },
                {
                    id: "stop-r2-3",
                    name: "Railway Station",
                    label: "Stop 03",
                    lat: 23.2599,
                    lng: 77.4126,
                    geofenceRadiusM: 250,
                    scheduledOffsetMin: 20
                },
                {
                    id: "stop-r2-4",
                    name: "Lalghati Square",
                    label: "Stop 04",
                    lat: 23.2785,
                    lng: 77.3672,
                    geofenceRadiusM: 250,
                    scheduledOffsetMin: 28
                },
                {
                    id: "stop-r2-5",
                    name: "Raja Bhoj Airport",
                    label: "Final Stop",
                    lat: 23.2875,
                    lng: 77.3374,
                    geofenceRadiusM: 300,
                    scheduledOffsetMin: 35
                }
            ]
        },
        {
            id: "route-03",
            code: "ROUTE 03",
            name: "LNCT Campus → Kolar Road",
            origin: "LNCT Campus",
            destination: "Kolar Square",
            status: "Active",
            estimatedDurationMin: 30,
            distanceKm: 17.5,
            color: "#53a67c",
            stops: [
                {
                    id: "stop-r3-1",
                    name: "LNCT Campus Gate",
                    label: "Starting Point",
                    lat: 23.2512,
                    lng: 77.5236,
                    geofenceRadiusM: 250,
                    scheduledOffsetMin: 0
                },
                {
                    id: "stop-r3-2",
                    name: "Barkheda",
                    label: "Stop 02",
                    lat: 23.2268,
                    lng: 77.4581,
                    geofenceRadiusM: 250,
                    scheduledOffsetMin: 11
                },
                {
                    id: "stop-r3-3",
                    name: "Shahpura Lake",
                    label: "Stop 03",
                    lat: 23.2041,
                    lng: 77.4282,
                    geofenceRadiusM: 250,
                    scheduledOffsetMin: 21
                },
                {
                    id: "stop-r3-4",
                    name: "Kolar Square",
                    label: "Final Stop",
                    lat: 23.1846,
                    lng: 77.4175,
                    geofenceRadiusM: 250,
                    scheduledOffsetMin: 30
                }
            ]
        }
    ];

    const drivers = [
        {
            id: "drv-01",
            name: "Rajesh Patel",
            phone: "+91 98260 11204",
            licenseNumber: "MP04-DL-2019-4418",
            experienceYears: 9,
            status: "On Duty"
        },
        {
            id: "drv-02",
            name: "Suresh Verma",
            phone: "+91 98260 22319",
            licenseNumber: "MP04-DL-2020-8832",
            experienceYears: 6,
            status: "On Duty"
        },
        {
            id: "drv-03",
            name: "Mahesh Yadav",
            phone: "+91 98260 33490",
            licenseNumber: "MP04-DL-2018-1205",
            experienceYears: 11,
            status: "Standby"
        }
    ];

    const buses = [
        {
            id: "bus-01",
            busNumber: "BUS 01",
            plateNumber: "MP-04-PA-2101",
            routeId: "route-01",
            driverId: "drv-01",
            capacity: 48,
            occupancy: 31,
            status: "Active", // Active | Inactive | Offline
            iotDeviceId: "TORA-ESP32-01",
            iotApiKey: "tora-dev-key-01",
            gpsSource: "simulator", // simulator | iot
            lat: 23.2554,
            lng: 77.4841,
            speedKmh: 34,
            heading: 265,
            currentStopIndex: 1,
            progressToNext: 0.15,
            direction: 1,
            currentStop: "Anand Nagar",
            nextStop: "Hostel Square",
            etaMinutes: 8,
            delayMinutes: 0,
            lastUpdated: now.toISOString(),
            lastGeofenceStopId: "stop-r1-2"
        },
        {
            id: "bus-02",
            busNumber: "BUS 02",
            plateNumber: "MP-04-PA-2102",
            routeId: "route-02",
            driverId: "drv-02",
            capacity: 44,
            occupancy: 24,
            status: "Active",
            iotDeviceId: "TORA-ESP32-02",
            iotApiKey: "tora-dev-key-02",
            gpsSource: "simulator",
            lat: 23.2599,
            lng: 77.4126,
            speedKmh: 38,
            heading: 280,
            currentStopIndex: 2,
            progressToNext: 0.05,
            direction: 1,
            currentStop: "Railway Station",
            nextStop: "Lalghati Square",
            etaMinutes: 7,
            delayMinutes: 2,
            lastUpdated: now.toISOString(),
            lastGeofenceStopId: "stop-r2-3"
        },
        {
            id: "bus-03",
            busNumber: "BUS 03",
            plateNumber: "MP-04-PA-2103",
            routeId: "route-03",
            driverId: "drv-03",
            capacity: 40,
            occupancy: 0,
            status: "Inactive",
            iotDeviceId: "TORA-ESP32-03",
            iotApiKey: "tora-dev-key-03",
            gpsSource: "simulator",
            lat: 23.2512,
            lng: 77.5236,
            speedKmh: 0,
            heading: 0,
            currentStopIndex: 0,
            progressToNext: 0,
            direction: 1,
            currentStop: "LNCT Campus Gate",
            nextStop: "Barkheda",
            etaMinutes: null,
            delayMinutes: 0,
            lastUpdated: hoursAgo(2),
            lastGeofenceStopId: "stop-r3-1"
        }
    ];

    const users = [
        {
            id: "usr-admin-01",
            userId: "ADMIN01",
            name: "Dr. Ananya Deshmukh",
            email: "transport.admin@tora.edu",
            phone: "+91 755 240 9900",
            role: "admin",
            routeId: null,
            boardingStop: null,
            status: "Active",
            passwordHash: hashPassword("admin123"),
            createdAt: daysAgo(30)
        },
        {
            id: "usr-stu-101",
            userId: "STU101",
            name: "Aarav Sharma",
            email: "aarav.sharma@student.tora.edu",
            phone: "+91 98261 44510",
            role: "student",
            department: "B.Tech CSE (Sem 5)",
            routeId: "route-01",
            boardingStop: "Hostel Square",
            status: "Active",
            passwordHash: hashPassword("student123"),
            createdAt: daysAgo(25)
        },
        {
            id: "usr-stu-102",
            userId: "STU102",
            name: "Priya Verma",
            email: "priya.verma@student.tora.edu",
            phone: "+91 98261 77821",
            role: "student",
            department: "B.Tech IT (Sem 5)",
            routeId: "route-02",
            boardingStop: "Railway Station",
            status: "Active",
            passwordHash: hashPassword("student123"),
            createdAt: daysAgo(20)
        },
        {
            id: "usr-stu-103",
            userId: "STU103",
            name: "Rohan Joshi",
            email: "rohan.joshi@student.tora.edu",
            phone: "+91 98261 91042",
            role: "student",
            department: "B.Tech ECE (Sem 3)",
            routeId: "route-03",
            boardingStop: "Shahpura Lake",
            status: "Active",
            passwordHash: hashPassword("student123"),
            createdAt: daysAgo(14)
        }
    ];

    const trips = [
        {
            id: "trip-1001",
            busId: "bus-01",
            busNumber: "BUS 01",
            routeId: "route-01",
            routeName: "LNCT Campus → City Center",
            driverName: "Rajesh Patel",
            startedAt: hoursAgo(1),
            endedAt: null,
            durationMin: 18,
            distanceKm: 10.4,
            passengers: 31,
            delayMin: 0,
            status: "In Progress"
        },
        {
            id: "trip-1002",
            busId: "bus-02",
            busNumber: "BUS 02",
            routeId: "route-02",
            routeName: "LNCT Campus → Airport",
            driverName: "Suresh Verma",
            startedAt: hoursAgo(1),
            endedAt: null,
            durationMin: 22,
            distanceKm: 14.9,
            passengers: 24,
            delayMin: 2,
            status: "In Progress"
        },
        {
            id: "trip-1003",
            busId: "bus-01",
            busNumber: "BUS 01",
            routeId: "route-01",
            routeName: "LNCT Campus → City Center",
            driverName: "Rajesh Patel",
            startedAt: daysAgo(0, 7),
            endedAt: daysAgo(0, 8),
            durationMin: 26,
            distanceKm: 14.2,
            passengers: 42,
            delayMin: 1,
            status: "Completed"
        },
        {
            id: "trip-1004",
            busId: "bus-02",
            busNumber: "BUS 02",
            routeId: "route-02",
            routeName: "LNCT Campus → Airport",
            driverName: "Suresh Verma",
            startedAt: daysAgo(1, 8),
            endedAt: daysAgo(1, 9),
            durationMin: 37,
            distanceKm: 22.8,
            passengers: 38,
            delayMin: 2,
            status: "Completed"
        },
        {
            id: "trip-1005",
            busId: "bus-03",
            busNumber: "BUS 03",
            routeId: "route-03",
            routeName: "LNCT Campus → Kolar Road",
            driverName: "Mahesh Yadav",
            startedAt: daysAgo(1, 8),
            endedAt: daysAgo(1, 9),
            durationMin: 29,
            distanceKm: 17.5,
            passengers: 35,
            delayMin: 0,
            status: "Completed"
        },
        {
            id: "trip-1006",
            busId: "bus-01",
            busNumber: "BUS 01",
            routeId: "route-01",
            routeName: "LNCT Campus → City Center",
            driverName: "Rajesh Patel",
            startedAt: daysAgo(2, 8),
            endedAt: daysAgo(2, 9),
            durationMin: 25,
            distanceKm: 14.2,
            passengers: 44,
            delayMin: 0,
            status: "Completed"
        },
        {
            id: "trip-1007",
            busId: "bus-02",
            busNumber: "BUS 02",
            routeId: "route-02",
            routeName: "LNCT Campus → Airport",
            driverName: "Suresh Verma",
            startedAt: daysAgo(3, 8),
            endedAt: daysAgo(3, 9),
            durationMin: 41,
            distanceKm: 22.8,
            passengers: 36,
            delayMin: 6,
            status: "Delayed"
        },
        {
            id: "trip-1008",
            busId: "bus-03",
            busNumber: "BUS 03",
            routeId: "route-03",
            routeName: "LNCT Campus → Kolar Road",
            driverName: "Mahesh Yadav",
            startedAt: daysAgo(4, 8),
            endedAt: daysAgo(4, 9),
            durationMin: 30,
            distanceKm: 17.5,
            passengers: 33,
            delayMin: 0,
            status: "Completed"
        }
    ];

    const alerts = [
        {
            id: "alt-01",
            type: "geofence",
            severity: "info",
            title: "Bus 01 Reached Anand Nagar",
            message: "BUS 01 entered the geofence for Anand Nagar stop on Route 01.",
            busId: "bus-01",
            busNumber: "BUS 01",
            routeId: "route-01",
            stopName: "Anand Nagar",
            reportedBy: "TORA Geofence Engine",
            status: "Active",
            createdAt: hoursAgo(0.15)
        },
        {
            id: "alt-02",
            type: "update",
            severity: "warning",
            title: "Morning Schedule Advisory",
            message: "Bus 02 running ~2 mins behind schedule near Railway Station due to traffic.",
            busId: "bus-02",
            busNumber: "BUS 02",
            routeId: "route-02",
            stopName: "Railway Station",
            reportedBy: "Transport Control",
            status: "Active",
            createdAt: hoursAgo(0.4)
        }
    ];

    return {
        settings: {
            simulationEnabled: true,
            offlineThresholdSeconds: 45,
            campusName: "LNCT Campus, Bhopal"
        },
        routes,
        drivers,
        buses,
        users,
        trips,
        alerts
    };
}

module.exports = { createSeedData };
