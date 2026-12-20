const express = require("express");
const cors = require("cors");
const morgan = require("morgan");
const path = require("path");
require("./environment").loadEnvironment();

// Fail fast in production if required secrets are missing or too weak
const { getJwtSecret, getRevalidateSecret } = require("../utils/security");
if (process.env.NODE_ENV === "production") {
  getJwtSecret();
  getRevalidateSecret();
}

// Require models to trigger DB connection test from models/index.js
const db = require("../models");
const authRoutes = require("../routes/auth");
const cookieParser = require("cookie-parser");

const app = express();
const ALLOWED_ORIGIN = process.env.FRONTEND_ORIGIN || "http://localhost:3000";

app.disable("x-powered-by");
if (process.env.TRUST_PROXY === "true") {
  app.set("trust proxy", 1);
}

app.use(morgan(process.env.NODE_ENV === "production" ? "combined" : "dev"));

// Reject HTTP TRACE globally
app.use((req, res, next) => {
  if (req.method === "TRACE") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }
  next();
});

app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  if (process.env.NODE_ENV === "production") {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  next();
});

app.use(cors({
  origin: ALLOWED_ORIGIN,
  credentials: true,
  maxAge: 86400
}));
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());

const { authenticateJWT } = require('../middlewares/auth');
app.use((req, res, next) => {
  const match = req.url.match(/^\/(padang|painan)(\/api(?:\/.*|\?.*|$))/);
  if (match) {
    req.adminLocation = match[1];
    req.url = match[2];
  } else if (['padang', 'painan'].includes(req.headers['x-admin-location'])) {
    req.adminLocation = req.headers['x-admin-location'];
  }
  next();
});

// CSRF defense-in-depth: reject cross-origin state-changing API requests when Origin is present
app.use('/api', (req, res, next) => {
  res.setHeader("Cross-Origin-Resource-Policy", "same-site");
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const origin = req.headers.origin;
    if (origin && origin !== ALLOWED_ORIGIN) {
      return res.status(403).json({ error: 'Origin permintaan tidak diizinkan.' });
    }
  }
  next();
});

const PADANG_SETTINGS_KEYS = new Set([
  'rooms_subtitle_padang',
  'facilities_subtitle_padang',
  'galleries_subtitle_padang',
  'tourist_attractions_padang_json',
  'history_subtitle_padang',
  'history_quote_padang',
  'history_content_padang',
  'vision_subtitle_padang',
  'vision_text_padang',
  'missions_padang_json',
  'footer_about_padang',
  'footer_address_padang',
  'footer_phone_padang',
  'footer_email_padang',
  'footer_links_padang',
  'home_hero_title_padang',
  'home_hero_subtitle_padang',
  'home_whatsapp_number_padang',
  'home_review_url_padang',
  'home_sections_order_padang',
  'package_category_copy_padang_json',
  'news_subtitle_padang',
]);

function isPadangSettingKey(key) {
  return PADANG_SETTINGS_KEYS.has(key) || /^contact_padang_(hotel_name|address|phone|email|map_latitude|map_longitude|map_url|map_label)$/.test(key);
}

app.use('/api', (req, res, next) => {
  const isPublicNewsView = req.method === 'POST' && /^\/news\/[^/]+\/view$/.test(req.path);
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || req.path.startsWith('/auth/') || req.path === '/contact' || isPublicNewsView) return next();
  authenticateJWT(req, res, () => {
    if (
      req.user.location === 'padang' &&
      !req.path.startsWith('/rooms') &&
      !req.path.startsWith('/branches/') &&
      !/^\/(facilities|packages|galleries|news)(\/|$)/.test(req.path) &&
      req.path !== '/settings/upload-hero' &&
      req.path !== '/settings/upload-logo' &&
      req.path !== '/settings/logo' &&
      req.path !== '/settings/upload-attraction-image' &&
      req.path !== '/settings/fetch-maps-preview' &&
      !(req.path === '/settings' && req.method === 'PUT' && Object.keys(req.body || {}).every(isPadangSettingKey))
    ) {
      return res.status(403).json({ error: 'Admin Padang hanya dapat mengelola data cabang Padang.' });
    }
    next();
  });
});

// Register API Routes
app.use("/api/auth", authRoutes);
app.use("/api/rooms", require("../routes/rooms"));
app.use("/api/branches", require("../routes/branches"));
app.use("/api/settings", require("../routes/settings"));
app.use("/api/contact", require("../routes/contact"));
app.use("/api/galleries", require("../routes/galleries"));
app.use("/api/facilities", require("../routes/facilities"));
app.use("/api/packages", require("../routes/packages"));
app.use("/api/news", require("../routes/news"));

app.get("/api/health", async (req, res) => {
  try {
    await db.sequelize.authenticate();
    res.json({
      message: "Backend dan database berhasil terhubung via Sequelize",
      time: new Date().toISOString(),
    });
  } catch (error) {
    console.error("Health check DB error:", error.code || "DB_ERROR");
    res.status(500).json({
      message: "Gagal koneksi database",
    });
  }
});

// Consistent JSON 404 for unknown API routes
app.use("/api", (req, res) => {
  res.status(404).json({ error: "Endpoint API tidak ditemukan." });
});

// Serve static files for image uploads ONLY with long-term cache headers & SVG sandbox CSP
app.use('/uploads', (req, res, next) => {
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  if (/\.svg$/i.test(req.path)) {
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  }
  next();
}, express.static(path.join(__dirname, '../../public/uploads'), {
  maxAge: '30d',
  immutable: true,
  dotfiles: 'deny'
}));

app.get("/", (req, res) => {
  res.send("Backend Express berjalan dengan Sequelize");
});

// Global JSON error handler (handles Multer errors, invalid JSON, sharp errors without leaking stack traces)
app.use((err, req, res, next) => {
  if (!err) return next();
  if (err.name === "MulterError") {
    const message = err.code === "LIMIT_FILE_SIZE"
      ? "Ukuran file melebihi batas yang diizinkan."
      : "Format unggahan tidak valid.";
    return res.status(400).json({ error: message });
  }
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Format JSON tidak valid." });
  }
  if (err.message === "Only image files are allowed!" || err.message === "Format gambar tidak valid") {
    return res.status(400).json({ error: "Hanya file gambar JPG, PNG, atau WEBP yang diperbolehkan." });
  }
  if (err.message === "Format logo tidak valid") {
    return res.status(400).json({ error: "Format logo harus SVG, PNG, JPG, JPEG, atau WEBP (maksimal 2 MB)." });
  }
  console.error("Unhandled Express error:", err.message || err);
  return res.status(500).json({ error: "Terjadi kesalahan pada server." });
});

const PORT = process.env.PORT || 5000;

const server = app.listen(PORT, async () => {
  console.log(`Server berjalan di http://localhost:${PORT}`);
  try {
    await db.sequelize.authenticate();
    console.log('Connection to database has been established successfully.');
  } catch (error) {
    console.error('Unable to connect to the database:', error);
  }
});

function shutdown(signal) {
  console.log(`Menerima ${signal}, menutup server dengan aman...`);
  server.close(async () => {
    try {
      await db.sequelize.close();
    } catch {}
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
