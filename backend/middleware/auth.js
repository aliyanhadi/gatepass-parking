const jwt = require("jsonwebtoken");
const JWT_SECRET = process.env.JWT_SECRET || "dev-secret-change-me";

function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: "Missing bearer token" });

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = payload; // { userID, role }
    next();
  } catch {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
}

function requireAttendant(req, res, next) {
  if (req.user?.role !== "attendant") {
    return res.status(403).json({ error: "Parking attendant access required" });
  }
  next();
}

module.exports = { requireAuth, requireAttendant, JWT_SECRET };
