# Gatepass — QR Code-Based Reservation Vehicle Parking System

A working reference implementation of the SRS you uploaded: reserve a
parking slot, get a unique QR code, scan in at the gate, scan out when
you leave. Built as three pieces — landing page, backend API, and a
functional dashboard — backed by a real Postgres database so it can be
deployed and stay up permanently.

## What's in here

```
qr-parking/
├── frontend/
│   ├── index.html        ← Landing page (marketing/intro)
│   └── dashboard.html    ← Functional app (reserve, QR codes, attendant panel)
├── backend/
│   ├── server.js         ← Express entrypoint
│   ├── db.js             ← Postgres connection + schema init/seed
│   ├── routes/
│   │   ├── auth.js           (register/login, JWT)
│   │   ├── parking.js        (spaces & slots)
│   │   ├── reservations.js   (reserve, cancel, check-in/out, status)
│   │   └── admin.js          (attendant overview panel)
│   ├── middleware/auth.js
│   ├── .env.example      ← Copy to .env for local development
│   └── .gitignore
└── README.md
```

## 1. Get a free Postgres database (Neon)

Render's own free Postgres tier gets **deleted after 90 days** — not
useful if you actually want this to stay up. Neon's free tier doesn't
expire, so use that instead (Render will just host the web app).

1. Go to https://neon.tech and sign up (free, no card required).
2. Create a new project.
3. On the project dashboard, copy the **connection string** — it looks
   like:
   ```
   postgres://user:password@ep-something.region.aws.neon.tech/dbname?sslmode=require
   ```
4. Keep that string handy — you'll use the same one both locally and
   on Render.

## 2. Run it locally against Neon

```bash
cd backend
npm install
cp .env.example .env
```

Open `.env` and paste your Neon connection string into `DATABASE_URL`.
Also set `JWT_SECRET` to any long random string.

```bash
npm start
```

First run creates all the tables and seeds two parking lots
automatically — you'll see `Seeded default parking spaces and slots.`
in the console. Open `http://localhost:4000`.

## 3. Deploy the web app to Render

1. Push this project to a GitHub repo (Render deploys from GitHub).
2. Go to https://render.com, sign up, click **New → Web Service**.
3. Connect your repo, then set:
   - **Root directory:** `backend`
   - **Build command:** `npm install`
   - **Start command:** `npm start`
   - **Instance type:** Free
4. Under **Environment**, add:
   - `DATABASE_URL` → your Neon connection string
   - `JWT_SECRET` → the same long random string you used locally
5. Click **Create Web Service**. Render builds and deploys — you'll
   get a permanent URL like `https://gatepass.onrender.com`.

That URL works from anywhere, not just your WiFi, and stays up even
when your PC is off. It shares the same Neon database as your local
setup, so anything you reserve locally shows up there too.

**Free-tier note:** Render's free web services spin down after 15
minutes of no traffic and take a few seconds to wake back up on the
next request — that's normal, not a bug. The database itself (Neon)
stays up and keeps your data regardless.

## Try the flow

1. Open your deployed URL (or `localhost:4000` locally), **Create
   account** as a normal user.
2. Reserve a slot in a lot — you'll instantly get a QR code.
3. To test the attendant side: register a second account, then promote
   it to attendant. Easiest way — call the promote endpoint (set
   `ADMIN_SECRET` in your `.env` / Render environment first):
   ```bash
   curl -X POST http://localhost:4000/api/auth/promote \
     -H "Content-Type: application/json" \
     -H "X-Admin-Secret: your-admin-secret" \
     -d '{"email":"bob@example.com"}'
   ```
   Or, if you'd rather not expose that endpoint at all, just run the
   same update via Neon's built-in SQL editor:
   ```sql
   UPDATE users SET role = 'attendant' WHERE email = 'bob@example.com';
   ```
   Either way, log back in with that account afterward — you'll land
   on the lot-overview / scan panel instead of the reservation form.
4. Copy the `qrPayload` value from a reservation (visible via
   `GET /api/reservations/mine`, or by scanning the QR image itself)
   into the attendant's **Scan a QR code** box and hit **Check in**,
   then **Check out**. Slot status and the occupancy tiles update live.

## How this maps to the SRS

| SRS section | Where it lives |
|---|---|
| User, ParkingSpace, ParkingSlot, Reservation (Data Dictionary) | `backend/db.js` schema, `routes/reservations.js` |
| Reserve Parking Space (use case) | `POST /api/reservations` — locks a vacant slot inside a transaction (`FOR UPDATE SKIP LOCKED`) so two simultaneous requests can never double-book it, then generates the QR |
| Enter / Exit Parking Lot (use cases) | `POST /api/reservations/checkin` / `checkout` — validates the QR, flips slot status, timestamps entry/exit |
| Cancel Reservation | `PATCH /api/reservations/:id/cancel` |
| Check Reservation Status | `GET /api/reservations/:id` and `/mine` |
| Manage Parking Lot (attendant) | `GET /api/admin/overview`, `/api/admin/reservations`, attendant view in `dashboard.html` |
| User Interface Layer (web) | `frontend/index.html` + `frontend/dashboard.html` |
| Application Layer | `backend/server.js` + `routes/*` |
| Data Storage Layer | `backend/db.js` — real Postgres (Neon), with the schema created and seeded automatically on first boot |
| External Systems / QR Scanners | Simulated by the "Scan a QR code" box in the attendant panel; a real scanner just needs to POST the decoded payload to the same endpoint |

## Notes on what's simplified vs. production-ready

- **Auth**: JWT + bcrypt is real, but there's no email verification,
  password reset, or rate limiting yet.
- **Payments**: not implemented — the SRS marks this as optional/future.
- **Hardware scanners**: not wired to real hardware; the payload
  format (`{ reservationID, slotID, userID }`) is what a real scanner
  would decode and forward.
- **Race conditions**: handled — reservation creation, cancellation,
  check-in, and check-out all run inside SQL transactions with row
  locking, so concurrent requests can't corrupt slot state.

## Making it better than the original brief

- **Auto slot assignment** — the SRS describes users "selecting" a
  slot; this implementation checks live availability and assigns the
  first vacant slot automatically inside a locked transaction, closer
  to how real reservation systems avoid double-booking races.
- **Role-based dashboard** — one login screen, two experiences (driver
  vs. attendant), instead of separate apps.
- **QR codes are real, scannable images** — generated server-side with
  the `qrcode` library, not just placeholder text.
- **Real persistence** — Postgres via Neon, not a file that resets on
  every redeploy.

