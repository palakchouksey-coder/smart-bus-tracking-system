/**
 * TORA Student Portal Controller
 * Manages Leaflet live map, multi-bus tracking, route display, geofence notifications,
 * student/admin authentication, and emergency SOS dispatch.
 */
(function () {
    const API = window.ToraAPI;
    const esc = API.escapeHtml;

    const state = {
        buses: [],
        routes: [],
        alerts: [],
        selectedBusId: "bus-01",
        selectedRouteId: null,
        watchedStop: localStorage.getItem("tora_watched_stop") || "Hostel Square",
        lastSeenAlertId: null,
        unreadCount: 0,
        map: null,
        busMarkers: {},
        routeLayerGroup: null,
        hasCenteredOnce: false,
        sosSending: false
    };

    // ==================== INITIALIZATION ====================

    document.addEventListener("DOMContentLoaded", () => {
        initMap();
        initAuthUI();
        initEventListeners();
        refreshAll(true);

        // Poll live GPS telemetry every 3 seconds and alerts every 5 seconds
        setInterval(refreshBuses, 3000);
        setInterval(refreshAlerts, 5000);
    });

    function initMap() {
        const mapEl = document.getElementById("map");
        if (!mapEl || typeof L === "undefined") return;

        state.map = L.map("map", { zoomControl: true }).setView([23.2599, 77.4126], 13);

        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
            attribution: "&copy; OpenStreetMap contributors"
        }).addTo(state.map);

        state.routeLayerGroup = L.layerGroup().addTo(state.map);
    }

    function initEventListeners() {
        // Watch boarding stop selector
        const stopSelect = document.getElementById("watchedStopSelect");
        if (stopSelect) {
            stopSelect.addEventListener("change", async (e) => {
                state.watchedStop = e.target.value;
                localStorage.setItem("tora_watched_stop", state.watchedStop);
                showToast(`🔔 Stop alert active for "${state.watchedStop}"`, "info");

                // Persist to student profile if logged in
                const user = API.getUser();
                if (user && API.getToken()) {
                    try {
                        const res = await API.request("/auth/me", {
                            method: "PATCH",
                            body: JSON.stringify({ boardingStop: state.watchedStop })
                        });
                        API.setSession(null, res.user);
                    } catch {
                        // Ignore profile sync error when offline
                    }
                }
            });
        }

        // Alert filter pills
        document.querySelectorAll("[data-alert-filter]").forEach((btn) => {
            btn.addEventListener("click", () => {
                document.querySelectorAll("[data-alert-filter]").forEach((b) => b.classList.remove("active"));
                btn.classList.add("active");
                renderAlerts(btn.dataset.alertFilter);
            });
        });

        // Close modals on backdrop click
        document.getElementById("loginModal")?.addEventListener("click", (e) => {
            if (e.target.id === "loginModal") window.closeLogin();
        });
        document.getElementById("sosModal")?.addEventListener("click", (e) => {
            if (e.target.id === "sosModal") window.closeSosModal();
        });
    }

    // ==================== DATA FETCHING ====================

    async function refreshAll(initial = false) {
        await Promise.all([refreshRoutes(), refreshBuses(initial), refreshAlerts(initial)]);
    }

    async function refreshRoutes() {
        try {
            const routes = await API.request("/routes");
            state.routes = routes;
            renderRoutesSection();
            populateStopDropdown();
            if (!state.selectedRouteId && routes.length > 0) {
                const selectedBus = state.buses.find((b) => b.id === state.selectedBusId);
                state.selectedRouteId = selectedBus ? selectedBus.routeId : routes[0].id;
            }
            drawSelectedRouteOnMap();
        } catch (err) {
            console.error("❌ Failed to fetch routes:", err);
        }
    }

    async function refreshBuses(initial = false) {
        try {
            const buses = await API.request("/buses");
            state.buses = buses;

            if (!buses.some((b) => b.id === state.selectedBusId) && buses.length > 0) {
                state.selectedBusId = buses[0].id;
            }

            updateHeroCard();
            renderBusSelectorPills();
            renderBusDetailsPanel();
            renderFleetMiniCards();
            updateBusMarkers(initial);
            updateConnectionBadge(true);
        } catch (err) {
            console.error("❌ Backend connection error:", err);
            updateConnectionBadge(false);
        }
    }

    async function refreshAlerts(initial = false) {
        try {
            const alerts = await API.request("/alerts");
            if (!initial && alerts.length > 0 && state.lastSeenAlertId && alerts[0].id !== state.lastSeenAlertId) {
                // Check new alerts since last poll
                for (const item of alerts) {
                    if (item.id === state.lastSeenAlertId) break;
                    state.unreadCount += 1;
                    if (
                        item.type === "geofence" &&
                        state.watchedStop &&
                        item.stopName &&
                        item.stopName.toLowerCase() === state.watchedStop.toLowerCase()
                    ) {
                        showToast(`📍 ${item.title}! Get ready at ${item.stopName}.`, "success");
                        triggerBrowserNotification(item.title, item.message);
                    } else if (item.type === "sos") {
                        showToast(`🚨 ${item.title}`, "danger");
                    } else if (item.type === "update") {
                        showToast(`📢 ${item.title}`, "info");
                    }
                }
            }

            if (alerts.length > 0) {
                state.lastSeenAlertId = alerts[0].id;
            }
            state.alerts = alerts;
            updateNotificationBadge();

            const activeFilter =
                document.querySelector("[data-alert-filter].active")?.dataset.alertFilter || "all";
            renderAlerts(activeFilter);
        } catch (err) {
            console.error("❌ Failed to fetch alerts:", err);
        }
    }

    // ==================== MAP RENDERING ====================

    function getStatusColor(status) {
        if (status === "Active") return "#4c9a5c";
        if (status === "Inactive") return "#d99b26";
        return "#7d7787";
    }

    function createBusIcon(bus, isSelected) {
        const color = getStatusColor(bus.status);
        const ring = isSelected ? "box-shadow: 0 0 0 4px rgba(139, 104, 189, 0.4);" : "";
        return L.divIcon({
            className: "tora-bus-marker",
            html: `<div class="bus-pin ${isSelected ? "selected" : ""}" style="border-color:${color}; ${ring}">
                <span class="bus-pin-emoji">🚌</span>
                <span class="bus-pin-label">${bus.busNumber}</span>
                <span class="bus-pin-dot" style="background:${color};"></span>
            </div>`,
            iconSize: [96, 36],
            iconAnchor: [48, 18]
        });
    }

    function updateBusMarkers(initial = false) {
        if (!state.map) return;

        const seenIds = new Set();
        state.buses.forEach((bus) => {
            if (typeof bus.lat !== "number" || typeof bus.lng !== "number") return;
            seenIds.add(bus.id);
            const isSelected = bus.id === state.selectedBusId;
            const popupHtml = `
                <div class="tora-popup">
                    <strong>🚌 ${esc(bus.busNumber)}</strong>
                    <span class="popup-status ${esc(bus.status.toLowerCase())}">${esc(bus.status)}</span>
                    <div><b>Route:</b> ${esc(bus.route)}</div>
                    <div><b>Current Stop:</b> ${esc(bus.currentStop || "N/A")}</div>
                    <div><b>Next Stop:</b> ${esc(bus.nextStop || "N/A")}</div>
                    <div><b>ETA:</b> ${bus.etaMinutes ? esc(bus.etaMinutes) + " min" : "Not running"}</div>
                    <div><b>Speed:</b> ${esc(bus.speedKmh || 0)} km/h</div>
                    <div><b>Driver:</b> ${esc(bus.driverName || "Unassigned")}</div>
                </div>
            `;

            if (state.busMarkers[bus.id]) {
                state.busMarkers[bus.id].setLatLng([bus.lat, bus.lng]);
                state.busMarkers[bus.id].setIcon(createBusIcon(bus, isSelected));
                state.busMarkers[bus.id].setPopupContent(popupHtml);
            } else {
                const marker = L.marker([bus.lat, bus.lng], {
                    icon: createBusIcon(bus, isSelected)
                })
                    .addTo(state.map)
                    .bindPopup(popupHtml);

                marker.on("click", () => {
                    selectBus(bus.id, false);
                });
                state.busMarkers[bus.id] = marker;
            }
        });

        // Clean up removed buses
        Object.keys(state.busMarkers).forEach((id) => {
            if (!seenIds.has(id)) {
                state.map.removeLayer(state.busMarkers[id]);
                delete state.busMarkers[id];
            }
        });

        if (initial && !state.hasCenteredOnce && state.buses.length > 0) {
            state.hasCenteredOnce = true;
            const active = state.buses.find((b) => b.id === state.selectedBusId) || state.buses[0];
            if (active && active.lat && active.lng) {
                state.map.setView([active.lat, active.lng], 13);
            }
        }
    }

    function drawSelectedRouteOnMap() {
        if (!state.map || !state.routeLayerGroup) return;
        state.routeLayerGroup.clearLayers();

        const route = state.routes.find((r) => r.id === state.selectedRouteId);
        if (!route || !route.stops || route.stops.length === 0) return;

        const latLngs = route.stops.map((s) => [s.lat, s.lng]);

        // Draw route line
        L.polyline(latLngs, {
            color: route.color || "#8b68bd",
            weight: 4,
            opacity: 0.78,
            dashArray: "8, 8"
        }).addTo(state.routeLayerGroup);

        // Draw stop markers and geofence rings
        route.stops.forEach((stop, idx) => {
            L.circle([stop.lat, stop.lng], {
                radius: stop.geofenceRadiusM || 250,
                color: route.color || "#8b68bd",
                fillColor: route.color || "#8b68bd",
                fillOpacity: 0.08,
                weight: 1
            }).addTo(state.routeLayerGroup);

            L.circleMarker([stop.lat, stop.lng], {
                radius: 6,
                color: "#ffffff",
                weight: 2,
                fillColor: route.color || "#8b68bd",
                fillOpacity: 1
            })
                .bindPopup(
                    `<strong>📍 ${stop.name}</strong><br>${stop.label || "Stop " + (idx + 1)}<br>Geofence: ${stop.geofenceRadiusM || 250}m`
                )
                .addTo(state.routeLayerGroup);
        });
    }

    // ==================== UI RENDERERS ====================

    function updateConnectionBadge(connected) {
        const el = document.getElementById("telemetrySyncBadge");
        if (!el) return;
        if (connected) {
            el.textContent = "● Live GPS Sync";
            el.className = "sync-badge online";
        } else {
            el.textContent = "● Backend Offline";
            el.className = "sync-badge offline";
        }
    }

    function updateHeroCard() {
        const activeCount = state.buses.filter((b) => b.status === "Active").length;
        const primary = state.buses.find((b) => b.id === state.selectedBusId) || state.buses[0];
        if (!primary) return;

        const numEl = document.getElementById("heroBusLabel");
        const titleEl = document.getElementById("heroBusTitle");
        const statusEl = document.getElementById("heroBusStatus");

        if (numEl) numEl.textContent = primary.busNumber;
        if (titleEl) {
            titleEl.textContent =
                primary.status === "Active" ? "Currently Running" : `Status: ${primary.status}`;
        }
        if (statusEl) {
            statusEl.textContent = `● ${primary.status} (${activeCount}/${state.buses.length} Active)`;
            statusEl.className = `status status-${primary.status.toLowerCase()}`;
        }
    }

    function renderBusSelectorPills() {
        const container = document.getElementById("busSelectorPills");
        if (!container) return;

        container.innerHTML = state.buses
            .map((bus) => {
                const isSelected = bus.id === state.selectedBusId;
                const statusCls = bus.status.toLowerCase();
                return `
                    <button class="bus-pill ${isSelected ? "active" : ""}" onclick="window.selectToraBus('${bus.id}', true)">
                        <span class="dot ${statusCls}"></span>
                        <span>${bus.busNumber}</span>
                        <small>${bus.status}</small>
                    </button>
                `;
            })
            .join("");
    }

    function renderBusDetailsPanel() {
        const bus = state.buses.find((b) => b.id === state.selectedBusId) || state.buses[0];
        if (!bus) return;

        const badge = document.getElementById("busStatus");
        if (badge) {
            badge.textContent = `● ${bus.status.toUpperCase()}`;
            badge.className = `live-badge badge-${bus.status.toLowerCase()}`;
        }

        document.getElementById("busNumber").textContent = bus.busNumber;
        document.getElementById("busRoute").textContent = `${bus.route} (${bus.plateNumber || ""})`;
        document.getElementById("busCurrentStop").textContent = bus.currentStop || "Campus Gate";
        document.getElementById("busNextStop").textContent = bus.nextStop || "N/A";
        document.getElementById("busEta").textContent =
            bus.status === "Active" && bus.etaMinutes
                ? `${bus.etaMinutes} min${bus.delayMinutes ? ` (+${bus.delayMinutes}m delay)` : ""}`
                : bus.status === "Offline"
                ? "Signal Lost"
                : "Not Running";
        document.getElementById("busSpeed").textContent =
            bus.status === "Active" ? `${bus.speedKmh || 0} km/h` : "0 km/h";
        document.getElementById("busDriver").textContent = bus.driverName || "Unassigned";
        document.getElementById("busSeats").textContent = `${bus.occupancy || 0} / ${bus.capacity || 45} seats`;
        document.getElementById("busLastUpdated").textContent = API.formatRelativeTime(bus.lastUpdated);
    }

    function renderFleetMiniCards() {
        const container = document.getElementById("fleetCardsList");
        if (!container) return;

        container.innerHTML = state.buses
            .map((bus) => {
                const isSelected = bus.id === state.selectedBusId;
                const statusCls = bus.status.toLowerCase();
                return `
                    <div class="bus-mini-card ${isSelected ? "selected" : ""}" onclick="window.selectToraBus('${bus.id}', true)">
                        <div class="mini-top">
                            <strong>🚌 ${bus.busNumber}</strong>
                            <span class="mini-status ${statusCls}">● ${bus.status}</span>
                        </div>
                        <p class="mini-route">${bus.route}</p>
                        <div class="mini-meta">
                            <span>📌 Next: ${bus.nextStop || "—"}</span>
                            <span>⏱️ ${bus.etaMinutes ? bus.etaMinutes + " min" : bus.status}</span>
                        </div>
                    </div>
                `;
            })
            .join("");
    }

    function renderRoutesSection() {
        const container = document.getElementById("routesContainer");
        if (!container) return;

        container.innerHTML = state.routes
            .map((route) => {
                const busBadges =
                    route.assignedBuses && route.assignedBuses.length > 0
                        ? route.assignedBuses.map((b) => `🚌 ${b.busNumber} (${b.status})`).join(" • ")
                        : "No bus assigned";

                const stopsHtml = (route.stops || [])
                    .map(
                        (stop, idx) => `
                            ${idx > 0 ? '<div class="stop-line"></div>' : ""}
                            <div class="stop">
                                <span class="stop-dot"></span>
                                <div class="stop-row-text">
                                    <strong>${stop.name}</strong>
                                    <p>${stop.label || "Stop " + (idx + 1)} • +${stop.scheduledOffsetMin || 0} min</p>
                                </div>
                            </div>
                        `
                    )
                    .join("");

                return `
                    <div class="route-card">
                        <div class="route-top">
                            <div>
                                <span class="route-number">${esc(route.code)}</span>
                                <h3>${esc(route.name)}</h3>
                            </div>
                            <span class="route-status">● ${esc(route.status)}</span>
                        </div>

                        <div class="route-stops">${stopsHtml}</div>

                        <div class="route-bottom">
                            <span>${esc(busBadges)}</span>
                            <span>⏱️ ~${esc(route.estimatedDurationMin)} min (${esc(route.distanceKm)} km)</span>
                        </div>

                        <button class="route-view-btn" onclick="window.focusRouteOnMap('${esc(route.id)}')">
                            🗺️ View Route & Stops on Map
                        </button>
                    </div>
                `;
            })
            .join("");
    }

    function populateStopDropdown() {
        const select = document.getElementById("watchedStopSelect");
        if (!select) return;

        const stopNames = new Set();
        state.routes.forEach((r) => (r.stops || []).forEach((s) => stopNames.add(s.name)));

        const currentVal = state.watchedStop;
        select.innerHTML = Array.from(stopNames)
            .map((name) => `<option value="${name}" ${name === currentVal ? "selected" : ""}>${name}</option>`)
            .join("");
    }

    function renderAlerts(filter = "all") {
        const list = document.getElementById("alertsFeedList");
        const drawerList = document.getElementById("notifDrawerList");

        const filtered =
            filter === "all" ? state.alerts : state.alerts.filter((a) => a.type === filter);

        const buildHtml = (items) => {
            if (!items || items.length === 0) {
                return `<div class="empty-alerts">No notifications in this category yet.</div>`;
            }
            return items
                .slice(0, 12)
                .map((alert) => {
                    const icon =
                        alert.type === "sos"
                            ? "🚨"
                            : alert.type === "geofence"
                            ? "📍"
                            : alert.type === "offline"
                            ? "📡"
                            : "📢";
                    return `
                        <div class="alert-item severity-${esc(alert.severity || "info")}">
                            <div class="alert-icon">${icon}</div>
                            <div class="alert-body">
                                <div class="alert-head">
                                    <strong>${esc(alert.title)}</strong>
                                    <span class="alert-time">${esc(API.formatRelativeTime(alert.createdAt))}</span>
                                </div>
                                <p>${esc(alert.message)}</p>
                                <small>By ${esc(alert.reportedBy || "TORA")} • Status: ${esc(alert.status)}</small>
                            </div>
                        </div>
                    `;
                })
                .join("");
        };

        if (list) list.innerHTML = buildHtml(filtered);
        if (drawerList) drawerList.innerHTML = buildHtml(state.alerts);
    }

    function updateNotificationBadge() {
        const badge = document.getElementById("notifUnreadBadge");
        if (!badge) return;
        if (state.unreadCount > 0) {
            badge.style.display = "inline-flex";
            badge.textContent = state.unreadCount > 9 ? "9+" : String(state.unreadCount);
        } else {
            badge.style.display = "none";
        }
    }

    // ==================== GLOBAL INTERACTIONS ====================

    function selectBus(busId, panToBus = true) {
        state.selectedBusId = busId;
        const bus = state.buses.find((b) => b.id === busId);
        if (bus && bus.routeId) {
            state.selectedRouteId = bus.routeId;
        }
        renderBusSelectorPills();
        renderBusDetailsPanel();
        renderFleetMiniCards();
        drawSelectedRouteOnMap();
        updateBusMarkers(false);

        if (panToBus && bus && state.map && bus.lat && bus.lng) {
            state.map.setView([bus.lat, bus.lng], 14, { animate: true });
            state.busMarkers[bus.id]?.openPopup();
        }
    }

    window.selectToraBus = selectBus;

    window.trackBus = function () {
        const bus = state.buses.find((b) => b.id === state.selectedBusId) || state.buses[0];
        if (!bus) return;
        if (state.map && bus.lat && bus.lng) {
            state.map.setView([bus.lat, bus.lng], 15, { animate: true });
            state.busMarkers[bus.id]?.openPopup();
        }
        const statusMsg =
            bus.status === "Active"
                ? `🚌 ${bus.busNumber} is near ${bus.currentStop}. Next stop: ${bus.nextStop} (~${bus.etaMinutes} min).`
                : `🚌 ${bus.busNumber} is currently ${bus.status} at ${bus.currentStop}.`;
        showToast(statusMsg, bus.status === "Active" ? "success" : "warning");
    };

    window.focusRouteOnMap = function (routeId) {
        state.selectedRouteId = routeId;
        const assignedBus = state.buses.find((b) => b.routeId === routeId);
        if (assignedBus) {
            state.selectedBusId = assignedBus.id;
            renderBusSelectorPills();
            renderBusDetailsPanel();
            renderFleetMiniCards();
        }
        drawSelectedRouteOnMap();
        updateBusMarkers(false);

        const route = state.routes.find((r) => r.id === routeId);
        if (route && route.stops && route.stops.length > 0 && state.map) {
            const bounds = L.latLngBounds(route.stops.map((s) => [s.lat, s.lng]));
            state.map.fitBounds(bounds, { padding: [35, 35] });
        }
        document.getElementById("tracking")?.scrollIntoView({ behavior: "smooth" });
    };

    window.toggleNotifDrawer = function () {
        const drawer = document.getElementById("notifDrawer");
        if (!drawer) return;
        const isOpen = drawer.classList.toggle("open");
        if (isOpen) {
            state.unreadCount = 0;
            updateNotificationBadge();
        }
    };

    window.toggleMobileMenu = function () {
        document.getElementById("navLinks")?.classList.toggle("mobile-open");
    };

    window.closeMobileMenu = function () {
        document.getElementById("navLinks")?.classList.remove("mobile-open");
    };

    // ==================== AUTHENTICATION & ACCOUNT ====================

    async function initAuthUI(verifyServer = true) {
        let user = API.getUser();
        const token = API.getToken();

        if (verifyServer && token) {
            try {
                const res = await API.request("/auth/me");
                user = res.user;
                API.setSession(null, user);
            } catch (err) {
                if (err.status === 401 || err.status === 403 || err.status === 404) {
                    API.clearSession();
                    user = null;
                }
            }
        }

        const navActions = document.getElementById("navUserArea");
        if (!navActions) return;

        if (user) {
            const adminBtn =
                user.role === "admin"
                    ? `<a href="admin.html" class="admin-nav-btn">⚙️ Admin Console</a>`
                    : "";
            const firstName = esc((user.name || "User").split(" ")[0]);
            navActions.innerHTML = `
                ${adminBtn}
                <div class="user-chip">
                    <span>👤 ${firstName}</span>
                    <small>${esc(user.role)}</small>
                </div>
                <button class="logout-btn" onclick="window.logoutUser()">Logout</button>
            `;

            if (user.boardingStop) {
                state.watchedStop = user.boardingStop;
                localStorage.setItem("tora_watched_stop", user.boardingStop);
            }
        } else {
            navActions.innerHTML = `<button class="login-btn" onclick="openLogin()">Login</button>`;
        }
    }

    window.openLogin = function () {
        document.getElementById("loginModal").style.display = "flex";
    };

    window.closeLogin = function () {
        document.getElementById("loginModal").style.display = "none";
    };

    window.switchAuthTab = function (tab) {
        const loginTab = document.getElementById("loginFormPane");
        const regTab = document.getElementById("registerFormPane");
        document.getElementById("tabLoginBtn").classList.toggle("active", tab === "login");
        document.getElementById("tabRegisterBtn").classList.toggle("active", tab === "register");
        loginTab.style.display = tab === "login" ? "block" : "none";
        regTab.style.display = tab === "register" ? "block" : "none";
    };

    window.fillDemoCredentials = function (role) {
        if (role === "admin") {
            document.getElementById("loginUserId").value = "ADMIN01";
            document.getElementById("loginPassword").value = "admin123";
        } else {
            document.getElementById("loginUserId").value = "STU101";
            document.getElementById("loginPassword").value = "student123";
        }
    };

    window.loginUser = async function () {
        const userId = document.getElementById("loginUserId").value.trim();
        const password = document.getElementById("loginPassword").value;
        const errorBox = document.getElementById("loginErrorMsg");
        errorBox.textContent = "";

        if (!userId || !password) {
            errorBox.textContent = "Please enter both your ID/Email and password.";
            return;
        }

        try {
            const res = await API.request("/auth/login", {
                method: "POST",
                body: JSON.stringify({ userId, password })
            });
            API.setSession(res.token, res.user);
            initAuthUI(false);
            window.closeLogin();
            showToast(`🚌 Welcome back, ${res.user.name}!`, "success");

            if (res.user.role === "admin") {
                setTimeout(() => {
                    window.location.href = "admin.html";
                }, 650);
            }
        } catch (err) {
            errorBox.textContent = err.message;
        }
    };

    window.registerStudent = async function () {
        const userId = document.getElementById("regUserId").value.trim();
        const name = document.getElementById("regName").value.trim();
        const email = document.getElementById("regEmail").value.trim();
        const department = document.getElementById("regDept").value.trim();
        const password = document.getElementById("regPassword").value;
        const errorBox = document.getElementById("regErrorMsg");
        errorBox.textContent = "";

        if (!userId || !name || !password) {
            errorBox.textContent = "Student ID, full name, and password are required.";
            return;
        }
        if (password.length < 6) {
            errorBox.textContent = "Password must be at least 6 characters.";
            return;
        }

        try {
            const res = await API.request("/auth/register", {
                method: "POST",
                body: JSON.stringify({
                    userId,
                    name,
                    email,
                    department,
                    boardingStop: state.watchedStop,
                    password
                })
            });
            API.setSession(res.token, res.user);
            initAuthUI(false);
            window.closeLogin();
            showToast(`🎉 Account created! Welcome to TORA, ${res.user.name}.`, "success");
        } catch (err) {
            errorBox.textContent = err.message;
        }
    };

    window.logoutUser = function () {
        API.clearSession();
        initAuthUI(false);
        showToast("Logged out of TORA.", "info");
    };

    // ==================== EMERGENCY SOS ====================

    window.openSosModal = function () {
        const busSelect = document.getElementById("sosBusSelect");
        if (busSelect) {
            busSelect.innerHTML =
                `<option value="">Not inside a bus / General Campus</option>` +
                state.buses.map((b) => `<option value="${b.id}">${b.busNumber} (${b.route})</option>`).join("");
            if (state.selectedBusId) busSelect.value = state.selectedBusId;
        }
        document.getElementById("sosModal").style.display = "flex";
    };

    window.closeSosModal = function () {
        document.getElementById("sosModal").style.display = "none";
    };

    window.submitSosAlert = async function (quickCategory) {
        if (state.sosSending) return;
        state.sosSending = true;

        const category =
            quickCategory || document.getElementById("sosCategory")?.value || "General Emergency";
        const busId = document.getElementById("sosBusSelect")?.value || state.selectedBusId;
        const contactName = document.getElementById("sosContactName")?.value.trim() || "";
        const contactPhone = document.getElementById("sosContactPhone")?.value.trim() || "";
        const message =
            document.getElementById("sosMessage")?.value.trim() ||
            `Student requested urgent ${category} assistance.`;

        const payload = { category, busId, contactName, contactPhone, message };

        // Attempt optional browser geolocation without blocking if unavailable
        if (navigator.geolocation) {
            navigator.geolocation.getCurrentPosition(
                async (pos) => {
                    payload.lat = pos.coords.latitude;
                    payload.lng = pos.coords.longitude;
                    await sendSosRequest(payload);
                },
                async () => {
                    await sendSosRequest(payload);
                },
                { timeout: 2500 }
            );
        } else {
            await sendSosRequest(payload);
        }
    };

    async function sendSosRequest(payload) {
        try {
            await API.request("/alerts/sos", {
                method: "POST",
                body: JSON.stringify(payload)
            });
            window.closeSosModal();
            showToast("🚨 SOS Alert dispatched to Transport Control & Campus Security!", "danger");
            refreshAlerts();
        } catch (err) {
            showToast(`❌ Could not send SOS: ${err.message}`, "danger");
        } finally {
            state.sosSending = false;
        }
    }

    // ==================== TOASTS & NOTIFICATIONS ====================

    function showToast(message, variant = "info") {
        const stack = document.getElementById("toastStack");
        if (!stack) return;

        const toast = document.createElement("div");
        toast.className = `tora-toast toast-${variant}`;
        toast.textContent = message;
        stack.appendChild(toast);

        setTimeout(() => {
            toast.classList.add("fade-out");
            setTimeout(() => toast.remove(), 300);
        }, 4500);
    }

    function triggerBrowserNotification(title, body) {
        if ("Notification" in window && Notification.permission === "granted") {
            new Notification(title, { body });
        }
    }

    window.enableStopPushNotifications = function () {
        if (!("Notification" in window)) {
            showToast("In-app stop alerts are active (browser notifications unsupported).", "info");
            return;
        }
        Notification.requestPermission().then((perm) => {
            if (perm === "granted") {
                showToast(`🔔 Browser & in-app alerts enabled for ${state.watchedStop}!`, "success");
            } else {
                showToast(`🔔 In-app alerts active for ${state.watchedStop}.`, "info");
            }
        });
    };
})();
