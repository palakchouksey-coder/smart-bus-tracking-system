# 🚌 TORA — Transit Operations & Route Analytics

**Smart College Bus Tracking and Management System**

TORA is a full-stack smart campus transportation platform designed to make daily college commutes transparent, safer, and easier to manage for both **students** and **transport administrators**.

---

## ✨ Key Features

### 🎓 Student Portal (`index.html`)
- **Live Interactive Map (Leaflet + OpenStreetMap):** Real-time bus positions, speed, direction, route polylines, and geofenced stops across Bhopal.
- **Bus Status Awareness:** Clear live indicators for **Active**, **Inactive**, and **Offline** buses, plus current stop, next stop, driver details, seat occupancy, and Smart ETA.
- **Routes & Stops Explorer:** View all campus routes, stop sequences, scheduled offsets, and highlight any route directly on the map.
- **Geofencing & Stop Notifications:** Subscribe to your boarding stop to receive automatic alerts when your bus enters the stop's geofence radius.
- **Emergency Assistance (SOS):** One-tap SOS dispatch (Medical, Breakdown, Safety, Stranded) with optional phone callback and GPS location sent straight to Transport Control.
- **Student Login & Registration:** Secure login or instant new student account signup.

### ⚙️ Admin Command Console (`admin.html`)
- **Live Fleet Operations:** Monitor all buses, active alerts, SOS emergencies, and on-time rate on a unified command map.
- **Fleet, Driver, Route & Student CRUD:** Add, edit, assign, or delete buses, drivers, routes/stops, and student accounts.
- **Live Bus Status Controls:** Switch any bus between `Active`, `Inactive`, and `Offline` (automatically logs trip start/completion).
- **Journey Broadcasts:** Send instant advisories or delay notices to students.
- **Trip History & Analytics:** View route performance metrics, passenger totals, delay stats, and export trip history as CSV.
- **IoT GPS Ready (`POST /api/iot/gps`):** Built-in hardware telemetry endpoint for ESP32 / NEO-6M GPS trackers plus an interactive **IoT GPS Simulator** inside the Admin console.

---

## 🚀 How to Run TORA

1. **Start the backend server:**
   ```bash
   npm start
   ```
   *(Or `npm run dev` to auto-restart when editing backend files.)*

2. **Open TORA in your browser:**
   - **Student Portal:** `http://localhost:5000/`
   - **Admin Console:** `http://localhost:5000/admin.html`

---

## 🔑 Demo Accounts

| Role | ID | Password |
| :--- | :--- | :--- |
| **Student** | `STU101` | `student123` |
| **Administrator** | `ADMIN01` | `admin123` |

*(You can also click **Quick Demo Fill** inside the Login modal.)*

---

## 📁 Project Structure

```text
smart-bus-tracking-system/
├── index.html             # Student-facing portal
├── admin.html             # Administrator operations & analytics console
├── style.css              # TORA pastel lavender design system
├── css/admin.css          # Admin dashboard styles
├── js/api.js              # Shared API & session helper
├── js/student.js          # Student map, tracking, alerts & SOS logic
├── js/admin.js            # Admin CRUD, analytics & IoT tester logic
├── server.js              # Express.js entry point (port 5000)
├── routes/
│   ├── publicRoutes.js    # Auth, buses, routes, alerts, SOS & IoT GPS APIs
│   └── adminRoutes.js     # Protected admin fleet, driver, student & analytics APIs
├── services/
│   └── tracker.js         # Real-time bus simulation, geofencing & heartbeat engine
├── db/
│   ├── seed.js            # Initial Bhopal / LNCT Campus routes, buses & demo users
│   └── store.js           # Persistent JSON database (data/tora-db.json)
└── utils/
    ├── auth.js            # Password hashing (scrypt) & signed bearer tokens
    └── geo.js             # Haversine distance & Smart ETA calculations
```
