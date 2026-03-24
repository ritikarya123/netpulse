'use strict';

const express    = require('express');
const cors       = require('cors');
const helmet     = require('helmet');
const compress   = require('compression');
const rateLimit  = require('express-rate-limit');
const path       = require('path');
const crypto     = require('crypto');
const os         = require('os');

// ─── Config ──────────────────────────────────────────────────────────────────
const PORT        = process.env.PORT        || 3000;
const HOST        = process.env.HOST        || '0.0.0.0';
const TRUST_PROXY = process.env.TRUST_PROXY || false;   // set "1" behind nginx/CF

// Download limits
const MAX_DL_BYTES  = 100 * 1024 * 1024;   // 100 MB per single download request
const MAX_UL_BYTES  = 100 * 1024 * 1024;   // 100 MB per single upload request
const CHUNK_SIZE    = 64 * 1024;            // 64 KB streaming chunk

// ─── App ─────────────────────────────────────────────────────────────────────
const app = express();

if (TRUST_PROXY) app.set('trust proxy', Number(TRUST_PROXY) || true);

// Security headers (relax CSP just enough for the frontend)
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc:  ["'self'", "'unsafe-inline'", "fonts.googleapis.com"],
      styleSrc:   ["'self'", "'unsafe-inline'", "fonts.googleapis.com"],
      fontSrc:    ["'self'", "fonts.gstatic.com"],
      connectSrc: ["'self'"],
      imgSrc:     ["'self'", "data:"],
    }
  }
}));

app.use(compress());

// CORS — allow same-origin + optional custom origins
const allowedOrigins = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(',')
  : [];

app.use(cors({
  origin: (origin, cb) => {
    if (!origin) return cb(null, true);           // same-origin / Postman
    if (allowedOrigins.length === 0) return cb(null, true); // open
    cb(null, allowedOrigins.includes(origin));
  }
}));

// Rate limiting — prevent abuse
const apiLimiter = rateLimit({
  windowMs: 60 * 1000,   // 1 min
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Try again in a minute.' }
});

// Heavier limit on download endpoint
const dlLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many download requests. Slow down.' }
});

// ─── Static frontend ─────────────────────────────────────────────────────────
app.use(express.static(path.join(__dirname, '..', 'public'), {
  maxAge: '1h',
  etag: true,
}));

// ─── API: Ping / Latency ─────────────────────────────────────────────────────
// The client sends a request and measures round-trip time.
// We also accept a 'seq' param so the client can detect reordering.
app.get('/api/ping', apiLimiter, (req, res) => {
  res.set({
    'Cache-Control': 'no-store, no-cache',
    'X-Netpulse-Time': Date.now().toString(),
    'X-Netpulse-Seq': req.query.seq || '0',
  });
  res.json({
    ok: true,
    serverTime: Date.now(),
    seq: parseInt(req.query.seq, 10) || 0,
  });
});

// ─── API: Download Speed ──────────────────────────────────────────────────────
// Streams `bytes` worth of pseudo-random data.
// We use a seeded 64KB buffer repeated to avoid crypto overhead at high speed.
app.get('/api/download', dlLimiter, (req, res) => {
  const requested = parseInt(req.query.bytes, 10) || 5 * 1024 * 1024; // default 5 MB
  const bytes     = Math.min(Math.max(requested, 1024), MAX_DL_BYTES);

  res.set({
    'Content-Type':        'application/octet-stream',
    'Content-Length':      bytes,
    'Cache-Control':       'no-store, no-cache',
    'X-Content-Type-Options': 'nosniff',
    'X-Netpulse-Bytes':   bytes,
    'X-Netpulse-Time':    Date.now(),
  });

  // Pre-generate one random chunk, reuse it
  const chunk = crypto.randomBytes(CHUNK_SIZE);
  let sent = 0;

  function writeNext() {
    let ok = true;
    while (sent < bytes && ok) {
      const remaining = bytes - sent;
      const slice = remaining >= CHUNK_SIZE
        ? chunk
        : chunk.slice(0, remaining);
      ok = res.write(slice);
      sent += slice.length;
    }
    if (sent >= bytes) {
      res.end();
    } else {
      res.once('drain', writeNext);
    }
  }

  res.on('close', () => { /* client disconnected early — fine */ });
  writeNext();
});

// ─── API: Upload Speed ────────────────────────────────────────────────────────
// Receives raw binary from the client, counts bytes, discards.
// We do NOT parse a body with express.json() here — we want raw stream.
app.post('/api/upload', apiLimiter, (req, res) => {
  let received = 0;
  const start  = process.hrtime.bigint();

  req.on('data', chunk => {
    received += chunk.length;
    if (received > MAX_UL_BYTES) req.destroy(); // safety valve
  });

  req.on('end', () => {
    const elapsed = Number(process.hrtime.bigint() - start) / 1e6; // ms
    res.set('Cache-Control', 'no-store');
    res.json({
      ok:           true,
      receivedBytes: received,
      elapsedMs:    Math.round(elapsed),
      serverTime:   Date.now(),
    });
  });

  req.on('error', () => res.status(400).json({ error: 'Upload aborted.' }));
});

// ─── API: Client IP ───────────────────────────────────────────────────────────
app.get('/api/ip', apiLimiter, (req, res) => {
  const ip =
    req.headers['cf-connecting-ip'] ||
    req.headers['x-forwarded-for']?.split(',')[0].trim() ||
    req.socket.remoteAddress ||
    'unknown';

  res.json({ ip: ip.replace(/^::ffff:/, '') });
});

// ─── API: Server Info ─────────────────────────────────────────────────────────
app.get('/api/info', apiLimiter, (req, res) => {
  res.json({
    version:  '2.1.0',
    nodeVersion: process.version,
    platform: os.platform(),
    uptime:   Math.round(process.uptime()),
    serverTime: Date.now(),
  });
});

// ─── Health check ─────────────────────────────────────────────────────────────
app.get('/health', (req, res) => {
  res.json({ status: 'ok', uptime: Math.round(process.uptime()) });
});

// ─── 404 fallback → SPA index ────────────────────────────────────────────────
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

// ─── Error handler ────────────────────────────────────────────────────────────
app.use((err, req, res, _next) => {
  console.error('[error]', err.message);
  res.status(500).json({ error: 'Internal server error.' });
});

// ─── Start ────────────────────────────────────────────────────────────────────
app.listen(PORT, HOST, () => {
  console.log(`
  ╔══════════════════════════════════════╗
  ║        NETPULSE v2.1.0              ║
  ║  Speed Test Server — Self-Hosted    ║
  ╠══════════════════════════════════════╣
  ║  http://${HOST}:${PORT}            
  ║  Health  →  /health                 ║
  ║  API     →  /api/ping               ║
  ║            /api/download            ║
  ║            /api/upload              ║
  ║            /api/ip                  ║
  ╚══════════════════════════════════════╝
  `);
});

module.exports = app;
