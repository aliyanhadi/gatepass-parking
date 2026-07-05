const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { v4: uuid } = require("uuid");
const { pool } = require("../db");

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || "dev-secret-change-me";

// POST /api/auth/register
// Body: { name, email, phone, password }
router.post("/register", async (req, res) => {
  const { name, email, phone, password } = req.body;
  if (!name || !email || !password) {
    return res.status(400).json({ error: "name, email and password are required" });
  }

  try {
    const existing = await pool.query("SELECT 1 FROM users WHERE lower(email) = lower($1)", [email]);
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: "An account with this email already exists" });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const userID = uuid();
    await pool.query(
      `INSERT INTO users (user_id, name, email, phone, password_hash, role)
       VALUES ($1, $2, $3, $4, $5, 'user')`,
      [userID, name, email, phone || null, passwordHash]
    );

    const token = jwt.sign({ userID, role: "user" }, JWT_SECRET, { expiresIn: "7d" });
    res.status(201).json({
      token,
      user: { userID, name, email, phone: phone || null, role: "user" },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Could not create account" });
  }
});

// POST /api/auth/login
// Body: { email, password }
router.post("/login", async (req, res) => {
  const { email, password } = req.body;
  try {
    const { rows } = await pool.query("SELECT * FROM users WHERE lower(email) = lower($1)", [email || ""]);
    const user = rows[0];
    if (!user) return res.status(401).json({ error: "Invalid email or password" });

    const valid = await bcrypt.compare(password || "", user.password_hash);
    if (!valid) return res.status(401).json({ error: "Invalid email or password" });

    const token = jwt.sign({ userID: user.user_id, role: user.role }, JWT_SECRET, { expiresIn: "7d" });
    res.json({
      token,
      user: { userID: user.user_id, name: user.name, email: user.email, phone: user.phone, role: user.role },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Login failed" });
  }
});

module.exports = router;

// POST /api/auth/promote
// Body: { email }
// Header: X-Admin-Secret: must match ADMIN_SECRET env var
// Quality-of-life endpoint for testing the attendant flow without
// needing to open Neon's SQL console every time. Not used by the SRS
// use cases themselves — just a dev convenience, gated behind a secret.
router.post("/promote", async (req, res) => {
  const adminSecret = process.env.ADMIN_SECRET;
  if (!adminSecret) {
    return res.status(503).json({ error: "ADMIN_SECRET is not configured on this server" });
  }
  if (req.headers["x-admin-secret"] !== adminSecret) {
    return res.status(403).json({ error: "Invalid admin secret" });
  }
  const { email } = req.body;
  if (!email) return res.status(400).json({ error: "email is required" });

  try {
    const result = await pool.query(
      "UPDATE users SET role = 'attendant' WHERE lower(email) = lower($1) RETURNING user_id, name, email, role",
      [email]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: "No user with that email" });
    res.json({ message: "Promoted to attendant", user: result.rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Could not promote user" });
  }
});
