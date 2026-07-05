// db.js
// Postgres-backed data layer. Reads the connection string from
// DATABASE_URL (set this in Render's environment variables, or in a
// local .env file for development). Creates the schema and seeds two
// parking lots on first boot if the tables are empty.

const { Pool } = require("pg");

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.warn(
    "WARNING: DATABASE_URL is not set. Set it to your Postgres connection " +
      "string (e.g. from Neon) before starting the server."
  );
}

const pool = new Pool({
  connectionString,
  // Most managed Postgres providers (Neon, Render, Supabase) require SSL.
  ssl: connectionString && !connectionString.includes("localhost")
    ? { rejectUnauthorized: false }
    : false,
});

const SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS users (
    user_id UUID PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    phone TEXT,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );

  CREATE TABLE IF NOT EXISTS parking_spaces (
    space_id TEXT PRIMARY KEY,
    location TEXT NOT NULL,
    capacity INT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS parking_slots (
    slot_id TEXT PRIMARY KEY,
    space_id TEXT NOT NULL REFERENCES parking_spaces(space_id),
    status TEXT NOT NULL DEFAULT 'vacant'
  );

  CREATE TABLE IF NOT EXISTS reservations (
    reservation_id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(user_id),
    slot_id TEXT NOT NULL REFERENCES parking_slots(slot_id),
    space_id TEXT NOT NULL,
    start_time TIMESTAMPTZ NOT NULL,
    end_time TIMESTAMPTZ NOT NULL,
    status TEXT NOT NULL DEFAULT 'confirmed',
    qr_code TEXT NOT NULL,
    qr_payload TEXT NOT NULL,
    entry_time TIMESTAMPTZ,
    exit_time TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
`;

const DEFAULT_SPACES = [
  { spaceID: "SP-A", location: "Main Campus Lot A", capacity: 20 },
  { spaceID: "SP-B", location: "Main Campus Lot B", capacity: 12 },
];

async function init() {
  await pool.query(SCHEMA_SQL);

  const { rows } = await pool.query("SELECT COUNT(*)::int AS count FROM parking_spaces");
  if (rows[0].count > 0) return; // already seeded

  for (const space of DEFAULT_SPACES) {
    await pool.query(
      "INSERT INTO parking_spaces (space_id, location, capacity) VALUES ($1, $2, $3)",
      [space.spaceID, space.location, space.capacity]
    );
    for (let i = 1; i <= space.capacity; i++) {
      const slotID = `${space.spaceID}-${String(i).padStart(2, "0")}`;
      await pool.query(
        "INSERT INTO parking_slots (slot_id, space_id, status) VALUES ($1, $2, 'vacant')",
        [slotID, space.spaceID]
      );
    }
  }
  console.log("Seeded default parking spaces and slots.");
}

module.exports = { pool, init };
