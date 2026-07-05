const express = require("express");
const QRCode = require("qrcode");
const { v4: uuid } = require("uuid");
const { pool } = require("../db");
const { requireAuth, requireAttendant } = require("../middleware/auth");

const router = express.Router();

function toReservationJSON(row) {
  return {
    reservationID: row.reservation_id,
    userID: row.user_id,
    slotID: row.slot_id,
    spaceID: row.space_id,
    startTime: row.start_time,
    endTime: row.end_time,
    status: row.status,
    qrCode: row.qr_code,
    qrPayload: row.qr_payload,
    entryTime: row.entry_time,
    exitTime: row.exit_time,
    createdAt: row.created_at,
  };
}

// POST /api/reservations
// Body: { spaceID, startTime, endTime }
// Auto-assigns a vacant slot inside a transaction (SELECT ... FOR UPDATE
// SKIP LOCKED) so two simultaneous requests can never grab the same slot.
router.post("/", requireAuth, async (req, res) => {
  const { spaceID, startTime, endTime } = req.body;
  if (!spaceID || !startTime || !endTime) {
    return res.status(400).json({ error: "spaceID, startTime and endTime are required" });
  }
  if (new Date(startTime) >= new Date(endTime)) {
    return res.status(400).json({ error: "endTime must be after startTime" });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const slotResult = await client.query(
      `SELECT slot_id FROM parking_slots
       WHERE space_id = $1 AND status = 'vacant'
       ORDER BY slot_id
       LIMIT 1
       FOR UPDATE SKIP LOCKED`,
      [spaceID]
    );

    if (slotResult.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(409).json({ error: "No vacant slots available in this parking space right now" });
    }

    const slotID = slotResult.rows[0].slot_id;
    const reservationID = uuid();
    const qrPayload = JSON.stringify({ reservationID, slotID, userID: req.user.userID });
    const qrCodeDataUrl = await QRCode.toDataURL(qrPayload);

    await client.query("UPDATE parking_slots SET status = 'reserved' WHERE slot_id = $1", [slotID]);

    const insertResult = await client.query(
      `INSERT INTO reservations
         (reservation_id, user_id, slot_id, space_id, start_time, end_time, status, qr_code, qr_payload)
       VALUES ($1, $2, $3, $4, $5, $6, 'confirmed', $7, $8)
       RETURNING *`,
      [reservationID, req.user.userID, slotID, spaceID, startTime, endTime, qrCodeDataUrl, qrPayload]
    );

    await client.query("COMMIT");
    res.status(201).json(toReservationJSON(insertResult.rows[0]));
  } catch (err) {
    await client.query("ROLLBACK");
    console.error(err);
    res.status(500).json({ error: "Could not create reservation" });
  } finally {
    client.release();
  }
});

// GET /api/reservations/mine
router.get("/mine", requireAuth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      "SELECT * FROM reservations WHERE user_id = $1 ORDER BY created_at DESC",
      [req.user.userID]
    );
    res.json(rows.map(toReservationJSON));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Could not load reservations" });
  }
});

// GET /api/reservations/:id  — Check Reservation Status use case
router.get("/:id", requireAuth, async (req, res) => {
  try {
    const { rows } = await pool.query("SELECT * FROM reservations WHERE reservation_id = $1", [req.params.id]);
    const reservation = rows[0];
    if (!reservation) return res.status(404).json({ error: "Reservation not found" });
    if (reservation.user_id !== req.user.userID && req.user.role !== "attendant") {
      return res.status(403).json({ error: "Not authorized to view this reservation" });
    }
    res.json(toReservationJSON(reservation));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Could not load reservation" });
  }
});

// PATCH /api/reservations/:id/cancel  — Cancel Reservation use case
router.patch("/:id/cancel", requireAuth, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query("SELECT * FROM reservations WHERE reservation_id = $1 FOR UPDATE", [
      req.params.id,
    ]);
    const reservation = rows[0];
    if (!reservation) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Reservation not found" });
    }
    if (reservation.user_id !== req.user.userID) {
      await client.query("ROLLBACK");
      return res.status(403).json({ error: "Not authorized to cancel this reservation" });
    }
    if (reservation.status !== "confirmed" && reservation.status !== "pending") {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: `Reservation already ${reservation.status}` });
    }

    const updated = await client.query(
      "UPDATE reservations SET status = 'canceled' WHERE reservation_id = $1 RETURNING *",
      [req.params.id]
    );
    await client.query(
      "UPDATE parking_slots SET status = 'vacant' WHERE slot_id = $1 AND status = 'reserved'",
      [reservation.slot_id]
    );
    await client.query("COMMIT");
    res.json(toReservationJSON(updated.rows[0]));
  } catch (err) {
    await client.query("ROLLBACK");
    console.error(err);
    res.status(500).json({ error: "Could not cancel reservation" });
  } finally {
    client.release();
  }
});

// POST /api/reservations/checkin  — Enter Parking Lot use case
// Body: { qrPayload }
router.post("/checkin", requireAuth, requireAttendant, async (req, res) => {
  const { qrPayload } = req.body;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query("SELECT * FROM reservations WHERE qr_payload = $1 FOR UPDATE", [qrPayload]);
    const reservation = rows[0];
    if (!reservation) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "QR code does not match any reservation" });
    }
    if (reservation.status !== "confirmed") {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: `Access denied — reservation is ${reservation.status}` });
    }

    const updated = await client.query(
      "UPDATE reservations SET entry_time = now() WHERE reservation_id = $1 RETURNING *",
      [reservation.reservation_id]
    );
    await client.query("UPDATE parking_slots SET status = 'occupied' WHERE slot_id = $1", [reservation.slot_id]);
    await client.query("COMMIT");

    res.json({ message: "Gate opened — welcome", reservation: toReservationJSON(updated.rows[0]) });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error(err);
    res.status(500).json({ error: "Check-in failed" });
  } finally {
    client.release();
  }
});

// POST /api/reservations/checkout  — Exit Parking Lot use case
router.post("/checkout", requireAuth, requireAttendant, async (req, res) => {
  const { qrPayload } = req.body;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query("SELECT * FROM reservations WHERE qr_payload = $1 FOR UPDATE", [qrPayload]);
    const reservation = rows[0];
    if (!reservation) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "QR code does not match any reservation" });
    }

    const updated = await client.query(
      "UPDATE reservations SET exit_time = now(), status = 'completed' WHERE reservation_id = $1 RETURNING *",
      [reservation.reservation_id]
    );
    await client.query("UPDATE parking_slots SET status = 'vacant' WHERE slot_id = $1", [reservation.slot_id]);
    await client.query("COMMIT");

    res.json({ message: "Gate opened — see you next time", reservation: toReservationJSON(updated.rows[0]) });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error(err);
    res.status(500).json({ error: "Check-out failed" });
  } finally {
    client.release();
  }
});

module.exports = router;
