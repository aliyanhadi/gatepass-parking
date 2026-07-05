require("dotenv").config();

const express = require("express");
const cors = require("cors");
const path = require("path");

const { init } = require("./db");
const authRoutes = require("./routes/auth");
const parkingRoutes = require("./routes/parking");
const reservationRoutes = require("./routes/reservations");
const adminRoutes = require("./routes/admin");

const app = express();
const PORT = process.env.PORT || 4000;

app.use(cors());
app.use(express.json());

app.get("/api/health", (req, res) => res.json({ status: "ok", service: "qr-parking-backend" }));

app.use("/api/auth", authRoutes);
app.use("/api/parking", parkingRoutes);
app.use("/api/reservations", reservationRoutes);
app.use("/api/admin", adminRoutes);

// Serve the frontend as static files so the whole thing runs from one process.
app.use(express.static(path.join(__dirname, "..", "frontend")));

app.use((req, res) => res.status(404).json({ error: "Not found" }));

init()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`QR Parking API listening on http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error("Failed to initialize database:", err);
    process.exit(1);
  });
