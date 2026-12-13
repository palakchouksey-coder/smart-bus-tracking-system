/**
 * TORA Admin Command Center Controller
 */
(function () {
    const API = window.ToraAPI;
    const esc = API.escapeHtml;

    const state = {
        overview: null,
        analytics: null,
        adminMap: null,
        markers: {},
        routeLayers: null,
        lastRouteSignature: "",
        pollHandle: null,
        activeTab: "ops"
    };

    document.addEventListener("DOMContentLoaded", () => {
        checkAdminSession();
    });

    function checkAdminSession() {
        const user = API.getUser();
        const token = API.getToken();

        if (!user || !token || user.role !== "admin") {
            document.getElementById("adminAuthGate").style.display = "flex";
            document.getElementById("adminShell").style.display = "none";
            return;
        }

        document.getElementById("adminAuthGate").style.display = "none";
        document.getElementById("adminShell").style.display = "grid";
        document.getElementById("adminWelcomeName").textContent = `Signed in as ${user.name}`;

        initAdminMap();
        loadAdminData();
        if (!state.pollHandle) {
            state.pollHandle = setInterval(loadAdminData, 4000);
        }
    }

    window.adminLoginSubmit = async function () {
        const userId = document.getElementById("adminLoginId").value.trim();
        const password = document.getElementById("adminLoginPassword").value;
        const errEl = document.getElementById("adminLoginError");
        errEl.textContent = "";

        try {
            const res = await API.request("/auth/login", {
                method: "POST",
                body: JSON.stringify({ userId, password })
            });
            if (res.user.role !== "admin") {
                errEl.textContent = "This account does not have Administrator privileges.";
                return;
            }
            API.setSession(res.token, res.user);
            checkAdminSession();
        } catch (err) {
            errEl.textContent = err.message;
        }
    };

    window.fillAdminDemo = function () {
        document.getElementById("adminLoginId").value = "ADMIN01";
        document.getElementById("adminLoginPassword").value = "admin123";
    };

    window.adminLogout = function () {
        API.clearSession();
        if (state.pollHandle) {
            clearInterval(state.pollHandle);
            state.pollHandle = null;
        }
        checkAdminSession();
    };

    window.switchAdminTab = function (tabId) {
        state.activeTab = tabId;
        document.querySelectorAll(".nav-item").forEach((btn) => {
            btn.classList.toggle("active", btn.dataset.tab === tabId);
        });
        document.querySelectorAll(".view-section").forEach((sec) => {
            sec.classList.toggle("active", sec.id === `tab-${tabId}`);
        });
        if (tabId === "ops" && state.adminMap) {
            setTimeout(() => state.adminMap.invalidateSize(), 120);
        }
    };

    // ==================== DATA LOADING ====================

    async function loadAdminData() {
        try {
            const [overview, analytics] = await Promise.all([
                API.request("/admin/overview"),
                API.request("/admin/analytics")
            ]);
            state.overview = overview;
            state.analytics = analytics;

            renderKpis();
            renderSimulationToggle();
            renderAdminMap();
            renderOpsAlerts();
            renderBusesTable();
            renderDriversTable();
            renderRoutesTable();
            renderStudentsTable();
            renderAnalytics();
            populateQuickSelects();
        } catch (err) {
            if (err.status === 401 || err.status === 403) {
                window.adminLogout();
            } else {
                console.error("Admin refresh failed:", err);
            }
        }
    }

    // ==================== MAP & LIVE OPS ====================

    function initAdminMap() {
        const el = document.getElementById("adminMap");
        if (!el || state.adminMap || typeof L === "undefined") return;

        state.adminMap = L.map("adminMap").setView([23.255, 77.445], 12);
        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
            attribution: "&copy; OpenStreetMap contributors"
        }).addTo(state.adminMap);
        state.routeLayers = L.layerGroup().addTo(state.adminMap);
    }

    function renderAdminMap() {
        if (!state.adminMap || !state.overview) return;

        const activeSos = state.overview.alerts.filter((a) => a.type === "sos" && a.status === "Active" && a.lat && a.lng);
        const signature = JSON.stringify({
            routes: state.overview.routes.map((r) => ({ id: r.id, stops: r.stops })),
            sos: activeSos.map((s) => s.id)
        });

        if (signature !== state.lastRouteSignature) {
            state.lastRouteSignature = signature;
            state.routeLayers.clearLayers();
            state.overview.routes.forEach((route) => {
                if (!route.stops || route.stops.length < 2) return;
                const coords = route.stops.map((s) => [s.lat, s.lng]);
                L.polyline(coords, {
                    color: route.color || "#8b68bd",
                    weight: 3,
                    opacity: 0.65,
                    dashArray: "6, 6"
                }).addTo(state.routeLayers);

                route.stops.forEach((s) => {
                    L.circleMarker([s.lat, s.lng], {
                        radius: 4,
                        color: "#fff",
                        weight: 1.5,
                        fillColor: route.color || "#8b68bd",
                        fillOpacity: 0.9
                    })
                        .bindPopup(`<b>${esc(s.name)}</b> (${esc(route.code)})`)
                        .addTo(state.routeLayers);
                });
            });

            // SOS active alert pins
            activeSos.forEach((sos) => {
                L.circleMarker([sos.lat, sos.lng], {
                    radius: 10,
                    color: "#c82b47",
                    fillColor: "#ff4d6d",
                    fillOpacity: 0.75
                })
                    .bindPopup(`<b>🚨 ${esc(sos.title)}</b><br>${esc(sos.message)}`)
                    .addTo(state.routeLayers);
            });
        }

        // Bus markers
        const seen = new Set();
        state.overview.buses.forEach((bus) => {
            seen.add(bus.id);
            const color =
                bus.status === "Active" ? "#2f7d46" : bus.status === "Inactive" ? "#d99b26" : "#6b6575";
            const icon = L.divIcon({
                className: "admin-bus-icon",
                html: `<div style="background:white;border:2px solid ${color};border-radius:16px;padding:3px 9px;font-size:11px;font-weight:700;white-space:nowrap;box-shadow:0 4px 12px rgba(0,0,0,0.2);">🚌 ${esc(bus.busNumber)}</div>`,
                iconSize: [86, 28],
                iconAnchor: [43, 14]
            });

            const popup = `<b>🚌 ${esc(bus.busNumber)}</b> (${esc(bus.status)})<br>Route: ${esc(bus.route)}<br>Next: ${esc(bus.nextStop)}<br>Speed: ${esc(bus.speedKmh)} km/h`;
            if (state.markers[bus.id]) {
                state.markers[bus.id].setLatLng([bus.lat, bus.lng]);
                state.markers[bus.id].setIcon(icon);
                state.markers[bus.id].setPopupContent(popup);
            } else {
                state.markers[bus.id] = L.marker([bus.lat, bus.lng], { icon })
                    .addTo(state.adminMap)
                    .bindPopup(popup);
            }
        });

        Object.keys(state.markers).forEach((id) => {
            if (!seen.has(id)) {
                state.adminMap.removeLayer(state.markers[id]);
                delete state.markers[id];
            }
        });
    }

    function renderKpis() {
        const k = state.overview.kpis;
        document.getElementById("kpiActiveBuses").textContent = `${k.activeBuses} / ${k.totalBuses}`;
        document.getElementById("kpiOfflineBuses").textContent = `${k.inactiveBuses} Inact • ${k.offlineBuses} Off`;
        document.getElementById("kpiAlerts").textContent = k.activeAlerts;
        document.getElementById("kpiSosSub").textContent = `${k.criticalSos} Critical SOS`;
        document.getElementById("kpiStudents").textContent = k.totalStudents;
        document.getElementById("kpiTrips").textContent = k.tripsToday;
        document.getElementById("kpiOnTime").textContent = `${k.onTimeRate}%`;

        const badge = document.getElementById("navAlertCount");
        if (badge) {
            badge.style.display = k.activeAlerts > 0 ? "inline-block" : "none";
            badge.textContent = k.activeAlerts;
        }
    }

    function renderSimulationToggle() {
        const btn = document.getElementById("simToggleBtn");
        if (!btn) return;
        const enabled = state.overview.settings.simulationEnabled;
        btn.textContent = enabled ? "⏸ Pause Live GPS Sim" : "▶ Resume Live GPS Sim";
        btn.classList.toggle("running", enabled);
    }

    window.toggleSimulation = async function () {
        try {
            const next = !state.overview.settings.simulationEnabled;
            await API.request("/admin/simulation", {
                method: "POST",
                body: JSON.stringify({ enabled: next })
            });
            toast(next ? "Live GPS simulation resumed." : "Live GPS simulation paused.", "success");
            loadAdminData();
        } catch (err) {
            toast(err.message, "danger");
        }
    };

    function renderOpsAlerts() {
        const container = document.getElementById("opsAlertsList");
        if (!container) return;
        const alerts = state.overview.alerts.slice(0, 20);
        if (alerts.length === 0) {
            container.innerHTML = `<p style="color:#81768a;font-size:13px;">No alerts recorded.</p>`;
            return;
        }
        container.innerHTML = alerts
            .map((a) => {
                const isSos = a.type === "sos";
                const resolveBtn =
                    a.status === "Active"
                        ? `<button class="mini-btn" onclick="window.resolveAlert('${esc(a.id)}')">✓ Mark Resolved</button>`
                        : `<span class="status-pill resolved">Resolved</span>`;
                return `
                    <div class="alert-card ${isSos ? "sos" : ""}">
                        <div class="alert-card-top">
                            <strong>${isSos ? "🚨" : a.type === "geofence" ? "📍" : "📢"} ${esc(a.title)}</strong>
                            <small style="color:#81768a;">${esc(API.formatRelativeTime(a.createdAt))}</small>
                        </div>
                        <p>${esc(a.message)}</p>
                        <div class="action-row" style="justify-content:space-between;align-items:center;">
                            <small style="color:#81768a;">By ${esc(a.reportedBy || "System")}</small>
                            ${resolveBtn}
                        </div>
                    </div>
                `;
            })
            .join("");
    }

    window.resolveAlert = async function (id) {
        try {
            await API.request(`/admin/alerts/${id}`, {
                method: "PATCH",
                body: JSON.stringify({ status: "Resolved" })
            });
            toast("Alert marked as resolved.", "success");
            loadAdminData();
        } catch (err) {
            toast(err.message, "danger");
        }
    };

    window.sendBroadcastAlert = async function () {
        const title = document.getElementById("broadcastTitle").value.trim();
        const message = document.getElementById("broadcastMessage").value.trim();
        const severity = document.getElementById("broadcastSeverity").value;
        const routeId = document.getElementById("broadcastRoute").value || null;

        if (!title || !message) {
            toast("Enter both alert title and message.", "danger");
            return;
        }

        try {
            await API.request("/admin/alerts/broadcast", {
                method: "POST",
                body: JSON.stringify({ title, message, severity, routeId })
            });

            document.getElementById("broadcastTitle").value = "";
            document.getElementById("broadcastMessage").value = "";
            toast("Journey update broadcast to students!", "success");
            loadAdminData();
        } catch (err) {
            toast(err.message, "danger");
        }
    };

    // ==================== BUSES CRUD ====================

    function renderBusesTable() {
        const tbody = document.getElementById("busesTableBody");
        if (!tbody) return;
        tbody.innerHTML = state.overview.buses
            .map(
                (b) => `
                <tr>
                    <td><strong>${b.busNumber}</strong><br><small style="color:#81768a;">${b.plateNumber}</small></td>
                    <td>${b.route}</td>
                    <td>${b.driverName}</td>
                    <td><span class="status-pill ${b.status.toLowerCase()}">${b.status}</span></td>
                    <td>${b.currentStop} → ${b.nextStop}<br><small style="color:#81768a;">${b.speedKmh} km/h • ${b.gpsSource}</small></td>
                    <td>${b.occupancy} / ${b.capacity}</td>
                    <td><code>${b.iotDeviceId}</code></td>
                    <td>
                        <div class="action-row">
                            <button class="mini-btn" onclick="window.setBusStatus('${b.id}','Active')">Active</button>
                            <button class="mini-btn" onclick="window.setBusStatus('${b.id}','Inactive')">Inactive</button>
                            <button class="mini-btn" onclick="window.setBusStatus('${b.id}','Offline')">Offline</button>
                            <button class="mini-btn" onclick="window.openBusModal('${b.id}')">Edit</button>
                            <button class="danger-btn" onclick="window.deleteBus('${b.id}')">Del</button>
                        </div>
                    </td>
                </tr>
            `
            )
            .join("");
    }

    window.setBusStatus = async function (id, status) {
        try {
            await API.request(`/admin/buses/${id}/status`, {
                method: "POST",
                body: JSON.stringify({ status })
            });
            toast(`Bus status updated to ${status}.`, "success");
            loadAdminData();
        } catch (err) {
            toast(err.message, "danger");
        }
    };

    window.openBusModal = function (busId = null) {
        const bus = busId ? state.overview.buses.find((b) => b.id === busId) : null;
        const routeOpts = state.overview.routes
            .map((r) => `<option value="${r.id}" ${bus && bus.routeId === r.id ? "selected" : ""}>${r.code}: ${r.name}</option>`)
            .join("");
        const driverOpts =
            `<option value="">Unassigned</option>` +
            state.overview.drivers
                .map((d) => `<option value="${d.id}" ${bus && bus.driverId === d.id ? "selected" : ""}>${d.name}</option>`)
                .join("");

        openFormModal(
            bus ? `Edit ${bus.busNumber}` : "Add New Bus",
            `
            <div class="form-grid">
                <div class="field"><label>Bus Number</label><input id="mBusNumber" value="${bus ? bus.busNumber : ""}" placeholder="BUS 04"></div>
                <div class="field"><label>Plate Number</label><input id="mPlate" value="${bus ? bus.plateNumber : ""}" placeholder="MP-04-PA-2104"></div>
                <div class="field"><label>Assigned Route</label><select id="mBusRoute">${routeOpts}</select></div>
                <div class="field"><label>Driver</label><select id="mBusDriver">${driverOpts}</select></div>
                <div class="field"><label>Capacity</label><input id="mBusCap" type="number" value="${bus ? bus.capacity : 44}"></div>
                <div class="field"><label>IoT Device ID</label><input id="mIotId" value="${bus ? bus.iotDeviceId : "TORA-ESP32-04"}"></div>
            </div>
            <button class="primary-btn" style="width:100%;" onclick="window.saveBusModal('${bus ? bus.id : ""}')">Save Bus</button>
            `
        );
    };

    window.saveBusModal = async function (busId) {
        const payload = {
            busNumber: document.getElementById("mBusNumber").value.trim(),
            plateNumber: document.getElementById("mPlate").value.trim(),
            routeId: document.getElementById("mBusRoute").value,
            driverId: document.getElementById("mBusDriver").value || null,
            capacity: Number(document.getElementById("mBusCap").value),
            iotDeviceId: document.getElementById("mIotId").value.trim()
        };
        if (!payload.busNumber) {
            toast("Bus number is required.", "danger");
            return;
        }
        try {
            if (busId) {
                await API.request(`/admin/buses/${busId}`, { method: "PATCH", body: JSON.stringify(payload) });
            } else {
                await API.request("/admin/buses", { method: "POST", body: JSON.stringify(payload) });
            }
            closeFormModal();
            toast("Bus saved successfully.", "success");
            loadAdminData();
        } catch (err) {
            toast(err.message, "danger");
        }
    };

    window.deleteBus = async function (id) {
        if (!confirm("Delete this bus from the fleet?")) return;
        try {
            await API.request(`/admin/buses/${id}`, { method: "DELETE" });
            toast("Bus deleted.", "success");
            loadAdminData();
        } catch (err) {
            toast(err.message, "danger");
        }
    };

    // ==================== DRIVERS CRUD ====================

    function renderDriversTable() {
        const tbody = document.getElementById("driversTableBody");
        if (!tbody) return;
        tbody.innerHTML = state.overview.drivers
            .map(
                (d) => `
                <tr>
                    <td><strong>${d.name}</strong></td>
                    <td>${d.phone}</td>
                    <td><code>${d.licenseNumber}</code></td>
                    <td>${d.experienceYears} yrs</td>
                    <td><span class="status-pill ${d.status === "On Duty" ? "active" : "inactive"}">${d.status}</span></td>
                    <td>
                        <div class="action-row">
                            <button class="mini-btn" onclick="window.openDriverModal('${d.id}')">Edit</button>
                            <button class="danger-btn" onclick="window.deleteDriver('${d.id}')">Del</button>
                        </div>
                    </td>
                </tr>
            `
            )
            .join("");
    }

    window.openDriverModal = function (driverId = null) {
        const d = driverId ? state.overview.drivers.find((x) => x.id === driverId) : null;
        openFormModal(
            d ? `Edit Driver: ${d.name}` : "Add New Driver",
            `
            <div class="form-grid">
                <div class="field"><label>Full Name</label><input id="mDrvName" value="${d ? d.name : ""}"></div>
                <div class="field"><label>Phone</label><input id="mDrvPhone" value="${d ? d.phone : "+91 98260 "}"></div>
                <div class="field"><label>License No.</label><input id="mDrvLic" value="${d ? d.licenseNumber : "MP04-DL-2026-"}"></div>
                <div class="field"><label>Experience (Years)</label><input id="mDrvExp" type="number" value="${d ? d.experienceYears : 4}"></div>
                <div class="field"><label>Status</label>
                    <select id="mDrvStatus">
                        <option ${d && d.status === "On Duty" ? "selected" : ""}>On Duty</option>
                        <option ${d && d.status === "Standby" ? "selected" : ""}>Standby</option>
                        <option ${d && d.status === "Off Duty" ? "selected" : ""}>Off Duty</option>
                    </select>
                </div>
            </div>
            <button class="primary-btn" style="width:100%;" onclick="window.saveDriverModal('${d ? d.id : ""}')">Save Driver</button>
            `
        );
    };

    window.saveDriverModal = async function (driverId) {
        const payload = {
            name: document.getElementById("mDrvName").value.trim(),
            phone: document.getElementById("mDrvPhone").value.trim(),
            licenseNumber: document.getElementById("mDrvLic").value.trim(),
            experienceYears: Number(document.getElementById("mDrvExp").value),
            status: document.getElementById("mDrvStatus").value
        };
        if (!payload.name || !payload.phone) {
            toast("Driver name and phone are required.", "danger");
            return;
        }
        try {
            if (driverId) {
                await API.request(`/admin/drivers/${driverId}`, { method: "PATCH", body: JSON.stringify(payload) });
            } else {
                await API.request("/admin/drivers", { method: "POST", body: JSON.stringify(payload) });
            }
            closeFormModal();
            toast("Driver saved.", "success");
            loadAdminData();
        } catch (err) {
            toast(err.message, "danger");
        }
    };

    window.deleteDriver = async function (id) {
        if (!confirm("Remove this driver?")) return;
        try {
            await API.request(`/admin/drivers/${id}`, { method: "DELETE" });
            toast("Driver removed.", "success");
            loadAdminData();
        } catch (err) {
            toast(err.message, "danger");
        }
    };

    // ==================== ROUTES & STOPS CRUD ====================

    function renderRoutesTable() {
        const tbody = document.getElementById("routesTableBody");
        if (!tbody) return;
        tbody.innerHTML = state.overview.routes
            .map(
                (r) => `
                <tr>
                    <td><strong>${r.code}</strong></td>
                    <td>${r.name}</td>
                    <td>${(r.stops || []).map((s) => s.name).join(" → ")}</td>
                    <td>${r.distanceKm} km / ~${r.estimatedDurationMin} min</td>
                    <td><span class="status-pill active">${r.status}</span></td>
                    <td>
                        <div class="action-row">
                            <button class="mini-btn" onclick="window.openRouteModal('${r.id}')">Edit</button>
                            <button class="danger-btn" onclick="window.deleteRoute('${r.id}')">Del</button>
                        </div>
                    </td>
                </tr>
            `
            )
            .join("");
    }

    window.openRouteModal = function (routeId = null) {
        const r = routeId ? state.overview.routes.find((x) => x.id === routeId) : null;
        const stopsText = r
            ? r.stops.map((s) => `${s.name}, ${s.lat}, ${s.lng}, ${s.geofenceRadiusM || 250}`).join("\n")
            : "LNCT Campus Gate, 23.2512, 77.5236, 250\nMP Nagar Zone 1, 23.2332, 77.4343, 250\nBhopal Junction, 23.2688, 77.4126, 250";

        openFormModal(
            r ? `Edit ${r.code}` : "Create Route & Stops",
            `
            <div class="form-grid">
                <div class="field"><label>Route Code</label><input id="mRouteCode" value="${r ? r.code : "ROUTE 04"}"></div>
                <div class="field"><label>Route Name</label><input id="mRouteName" value="${r ? r.name : "LNCT Campus → BHEL"}"></div>
                <div class="field"><label>Distance (km)</label><input id="mRouteDist" type="number" step="0.1" value="${r ? r.distanceKm : 16}"></div>
                <div class="field"><label>Duration (min)</label><input id="mRouteDur" type="number" value="${r ? r.estimatedDurationMin : 30}"></div>
            </div>
            <div class="field" style="margin-bottom:14px;">
                <label>Stops (One per line: Name, Latitude, Longitude, GeofenceMeters)</label>
                <textarea id="mRouteStops" rows="5">${stopsText}</textarea>
            </div>
            <button class="primary-btn" style="width:100%;" onclick="window.saveRouteModal('${r ? r.id : ""}')">Save Route</button>
            `
        );
    };

    window.saveRouteModal = async function (routeId) {
        const lines = document
            .getElementById("mRouteStops")
            .value.split("\n")
            .map((l) => l.trim())
            .filter(Boolean);

        if (lines.length < 2) {
            toast("Please enter at least 2 stops.", "danger");
            return;
        }

        const stops = [];
        for (let idx = 0; idx < lines.length; idx++) {
            const parts = lines[idx].split(",").map((p) => p.trim());
            const name = parts[0];
            const lat = Number(parts[1]);
            const lng = Number(parts[2]);
            const radius = parts[3] ? Number(parts[3]) : 250;
            if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) {
                toast(`Stop ${idx + 1} must be: Name, Latitude, Longitude`, "danger");
                return;
            }
            stops.push({
                name,
                lat,
                lng,
                geofenceRadiusM: Number.isFinite(radius) && radius >= 50 ? radius : 250,
                scheduledOffsetMin: idx * 8
            });
        }

        const payload = {
            code: document.getElementById("mRouteCode").value.trim(),
            name: document.getElementById("mRouteName").value.trim(),
            distanceKm: Number(document.getElementById("mRouteDist").value),
            estimatedDurationMin: Number(document.getElementById("mRouteDur").value),
            stops
        };

        try {
            if (routeId) {
                await API.request(`/admin/routes/${routeId}`, { method: "PATCH", body: JSON.stringify(payload) });
            } else {
                await API.request("/admin/routes", { method: "POST", body: JSON.stringify(payload) });
            }
            closeFormModal();
            toast("Route saved.", "success");
            loadAdminData();
        } catch (err) {
            toast(err.message, "danger");
        }
    };

    window.deleteRoute = async function (id) {
        if (!confirm("Delete this route?")) return;
        try {
            await API.request(`/admin/routes/${id}`, { method: "DELETE" });
            toast("Route deleted.", "success");
            loadAdminData();
        } catch (err) {
            toast(err.message, "danger");
        }
    };

    // ==================== STUDENTS CRUD ====================

    function renderStudentsTable() {
        const tbody = document.getElementById("studentsTableBody");
        if (!tbody) return;
        tbody.innerHTML = state.overview.students
            .map((s) => {
                const route = state.overview.routes.find((r) => r.id === s.routeId);
                return `
                    <tr>
                        <td><strong>${esc(s.userId)}</strong></td>
                        <td>${esc(s.name)}<br><small style="color:#81768a;">${esc(s.email)}</small></td>
                        <td>${esc(s.department || "—")}</td>
                        <td>${route ? esc(route.code) : "Unassigned"} • ${esc(s.boardingStop || "—")}</td>
                        <td><span class="status-pill ${esc(s.status.toLowerCase())}">${esc(s.status)}</span></td>
                        <td>
                            <div class="action-row">
                                <button class="mini-btn" onclick="window.toggleStudentStatus('${esc(s.id)}','${s.status === "Active" ? "Inactive" : "Active"}')">
                                    ${s.status === "Active" ? "Deactivate" : "Activate"}
                                </button>
                                <button class="danger-btn" onclick="window.deleteStudent('${esc(s.id)}')">Del</button>
                            </div>
                        </td>
                    </tr>
                `;
            })
            .join("");
    }

    window.openStudentModal = function () {
        const routeOpts = state.overview.routes
            .map((r) => `<option value="${r.id}">${r.code}: ${r.name}</option>`)
            .join("");

        openFormModal(
            "Add Student Account",
            `
            <div class="form-grid">
                <div class="field"><label>Student ID</label><input id="mStuId" placeholder="STU104"></div>
                <div class="field"><label>Full Name</label><input id="mStuName" placeholder="Anjali Patel"></div>
                <div class="field"><label>Email</label><input id="mStuEmail" placeholder="anjali@student.tora.edu"></div>
                <div class="field"><label>Department</label><input id="mStuDept" placeholder="B.Tech CSE"></div>
                <div class="field"><label>Assigned Route</label><select id="mStuRoute">${routeOpts}</select></div>
                <div class="field"><label>Boarding Stop</label><input id="mStuStop" placeholder="Hostel Square"></div>
            </div>
            <button class="primary-btn" style="width:100%;" onclick="window.saveStudentModal()">Create Student</button>
            `
        );
    };

    window.saveStudentModal = async function () {
        const payload = {
            userId: document.getElementById("mStuId").value.trim(),
            name: document.getElementById("mStuName").value.trim(),
            email: document.getElementById("mStuEmail").value.trim(),
            department: document.getElementById("mStuDept").value.trim(),
            routeId: document.getElementById("mStuRoute").value,
            boardingStop: document.getElementById("mStuStop").value.trim()
        };
        if (!payload.userId || !payload.name) {
            toast("Student ID and full name are required.", "danger");
            return;
        }
        try {
            await API.request("/admin/students", { method: "POST", body: JSON.stringify(payload) });
            closeFormModal();
            toast("Student account created (default password: student123).", "success");
            loadAdminData();
        } catch (err) {
            toast(err.message, "danger");
        }
    };

    window.toggleStudentStatus = async function (id, status) {
        try {
            await API.request(`/admin/students/${id}`, {
                method: "PATCH",
                body: JSON.stringify({ status })
            });
            toast(`Student status set to ${status}.`, "success");
            loadAdminData();
        } catch (err) {
            toast(err.message, "danger");
        }
    };

    window.deleteStudent = async function (id) {
        if (!confirm("Delete this student account?")) return;
        try {
            await API.request(`/admin/students/${id}`, { method: "DELETE" });
            toast("Student account deleted.", "success");
            loadAdminData();
        } catch (err) {
            toast(err.message, "danger");
        }
    };

    // ==================== ANALYTICS, TRIPS & IOT TESTER ====================

    function renderAnalytics() {
        if (!state.analytics) return;
        const { summary, routeStats, trips } = state.analytics;

        document.getElementById("analyticsSummaryText").textContent =
            `${summary.totalTrips} Total Trips • ${summary.totalPassengersServed} Students Served • ${summary.totalDistanceKm} km Covered • ${summary.delayed} Delayed`;

        const chartBox = document.getElementById("routeAnalyticsBars");
        if (chartBox) {
            const maxDur = Math.max(40, ...routeStats.map((r) => r.avgDurationMin));
            chartBox.innerHTML = routeStats
                .map((r) => {
                    const pct = Math.min(100, Math.round((r.avgDurationMin / maxDur) * 100));
                    return `
                        <div class="bar-row">
                            <div class="bar-label">
                                <strong>${r.code} (${r.name})</strong>
                                <span>Avg ${r.avgDurationMin}m (Sched ${r.scheduledDurationMin}m) • ${r.avgPassengers} riders/trip</span>
                            </div>
                            <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
                        </div>
                    `;
                })
                .join("");
        }

        const tripsBody = document.getElementById("tripsTableBody");
        if (tripsBody) {
            tripsBody.innerHTML = trips
                .slice(0, 25)
                .map((t) => {
                    const cls = t.status.toLowerCase().replace(/\s+/g, "-");
                    return `
                        <tr>
                            <td><strong>${t.busNumber}</strong></td>
                            <td>${t.routeName}</td>
                            <td>${t.driverName}</td>
                            <td>${new Date(t.startedAt).toLocaleString()}</td>
                            <td>${t.durationMin} min (${t.distanceKm} km)</td>
                            <td>${t.passengers}</td>
                            <td>${t.delayMin || 0} min</td>
                            <td><span class="status-pill ${cls}">${t.status}</span></td>
                        </tr>
                    `;
                })
                .join("");
        }
    }

    window.exportTripsCsv = function () {
        if (!state.analytics || !state.analytics.trips.length) return;
        const headers = ["Bus", "Route", "Driver", "Started", "DurationMin", "DistanceKm", "Passengers", "DelayMin", "Status"];
        const rows = state.analytics.trips.map((t) => [
            t.busNumber,
            `"${t.routeName}"`,
            `"${t.driverName}"`,
            t.startedAt,
            t.durationMin,
            t.distanceKm,
            t.passengers,
            t.delayMin || 0,
            t.status
        ]);
        const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
        const blob = new Blob([csv], { type: "text/csv" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "tora-trip-history.csv";
        a.click();
        URL.revokeObjectURL(url);
    };

    function populateQuickSelects() {
        const bRoute = document.getElementById("broadcastRoute");
        if (bRoute) {
            const currentRoute = bRoute.value;
            bRoute.innerHTML =
                `<option value="">All Routes</option>` +
                state.overview.routes.map((r) => `<option value="${esc(r.id)}">${esc(r.code)}: ${esc(r.name)}</option>`).join("");
            if (currentRoute) bRoute.value = currentRoute;
        }

        const iotBus = document.getElementById("iotTestBus");
        if (iotBus) {
            const currentBus = iotBus.value;
            iotBus.innerHTML = state.overview.buses
                .map((b) => `<option value="${esc(b.id)}">${esc(b.busNumber)} (${esc(b.iotDeviceId)})</option>`)
                .join("");
            if (currentBus) iotBus.value = currentBus;
        }
    }

    window.sendTestIoTPing = async function () {
        const busId = document.getElementById("iotTestBus").value;
        const lat = Number(document.getElementById("iotTestLat").value);
        const lng = Number(document.getElementById("iotTestLng").value);
        const speedKmh = Number(document.getElementById("iotTestSpeed").value);

        try {
            await API.request("/iot/gps", {
                method: "POST",
                body: JSON.stringify({ busId, lat, lng, speedKmh })
            });
            toast("📡 IoT GPS telemetry ping ingested!", "success");
            loadAdminData();
        } catch (err) {
            toast(err.message, "danger");
        }
    };

    // ==================== SHARED MODAL & TOAST ====================

    function openFormModal(title, bodyHtml) {
        document.getElementById("formModalTitle").textContent = title;
        document.getElementById("formModalBody").innerHTML = bodyHtml;
        document.getElementById("formModalBackdrop").classList.add("open");
    }

    window.closeFormModal = function () {
        document.getElementById("formModalBackdrop").classList.remove("open");
    };

    function toast(msg, type = "info") {
        const stack = document.getElementById("adminToastStack");
        if (!stack) return;
        const el = document.createElement("div");
        el.className = `tora-toast ${type}`;
        el.textContent = msg;
        stack.appendChild(el);
        setTimeout(() => el.remove(), 3800);
    }
})();
