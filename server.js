const express = require("express");

const cors = require("cors");

const app = express();

app.use(cors());

const PORT = 5000;

app.get("/", (req, res) => {
    res.send("🐝 BusBee Backend is Working!");
});

app.get("/api/buses", (req, res) => {
    res.json([
        {
            id: 1,
            busNumber: "BUS 01",
            route: "LNCT Campus → City",
            status: "Active"
        },
        {
            id: 2,
            busNumber: "BUS 02",
            route: "LNCT Campus → Airport",
            status: "Active"
        }
    ]);
});

app.listen(PORT, () => {
    console.log(`🚌 BusBee server running on http://localhost:${PORT}`);
});