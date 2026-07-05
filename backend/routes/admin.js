const express = require("express");
const { pool } = require("../db");
const { requireAuth, requireAttendant } = require("../middleware/auth");

const router = express.Router();

// GET /api/admin/overview — Manage Parking Lot use case
router.get("/overview", requireAuth, requireAttendant, async (req, res) => {
  try {
    const { rows: spaces } = await pool.query(`
      SELECT
        s.space_id AS "spaceID",
        s.location,
        s.capacity,
        COALESCE(SUM(CASE WHEN sl.status = 'vacant' THEN 1 ELSE 0 END), 0)::int AS vacant,
        COALESCE(SUM(CASE WHEN sl.status = 'reserved' THEN 1 ELSE 0 END), 0)::int AS reserved,
        COALESCE(SUM(CASE WHEN sl.status = 'occupied' THEN 1 ELSE 0 END), 0)::int AS occupied
      FROM parking_spaces s
      LEFT JOIN parking_slots sl ON sl.space_id = s.space_id
      GROUP BY s.space_id, s.location, s.capacity
      ORDER BY s.space_id
    `);
    const { rows: activeRows } = await pool.query(
      "SELECT COUNT(*)::int AS count FROM reservations WHERE status = 'confirmed'"
    );
    const { rows: userRows } = await pool.query("SELECT COUNT(*)::int AS count FROM users");

    res.json({
      spaces,
      activeReservations: activeRows[0].count,
      totalUsers: userRows[0].count,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Could not load overview" });
  }
});

// GET /api/admin/reservations
router.get("/reservations", requireAuth, requireAttendant, async (req, res) => {
  try {
    const { rows } = await pool.query("SELECT * FROM reservations ORDER BY created_at DESC");
    res.json(
      rows.map((r) => ({
        reservationID: r.reservation_id,
        userID: r.user_id,
        slotID: r.slot_id,
        spaceID: r.space_id,
        startTime: r.start_time,
        endTime: r.end_time,
        status: r.status,
        qrCode: r.qr_code,
        qrPayload: r.qr_payload,
        entryTime: r.entry_time,
        exitTime: r.exit_time,
        createdAt: r.created_at,
      }))
    );
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Could not load reservations" });
  }
});

module.exports = router;
