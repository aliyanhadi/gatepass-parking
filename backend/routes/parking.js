const express = require("express");
const { pool } = require("../db");

const router = express.Router();

// GET /api/parking/spaces
router.get("/spaces", async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT
        s.space_id AS "spaceID",
        s.location,
        s.capacity,
        COALESCE(SUM(CASE WHEN sl.status = 'vacant' THEN 1 ELSE 0 END), 0)::int AS "vacantSlots",
        COUNT(sl.slot_id)::int AS "totalSlots"
      FROM parking_spaces s
      LEFT JOIN parking_slots sl ON sl.space_id = s.space_id
      GROUP BY s.space_id, s.location, s.capacity
      ORDER BY s.space_id
    `);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Could not load parking spaces" });
  }
});

// GET /api/parking/spaces/:spaceID/slots
router.get("/spaces/:spaceID/slots", async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT slot_id AS "slotID", space_id AS "spaceID", status FROM parking_slots WHERE space_id = $1 ORDER BY slot_id`,
      [req.params.spaceID]
    );
    if (rows.length === 0) return res.status(404).json({ error: "Parking space not found" });
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Could not load slots" });
  }
});

// GET /api/parking/slots  (all slots, for the live map widget)
router.get("/slots", async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT slot_id AS "slotID", space_id AS "spaceID", status FROM parking_slots ORDER BY slot_id`
    );
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Could not load slots" });
  }
});

module.exports = router;
