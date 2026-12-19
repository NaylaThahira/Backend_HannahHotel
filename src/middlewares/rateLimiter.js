const loginAttempts = new Map();

const CLEANUP_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes
const IDLE_ENTRY_TTL_MS = 30 * 60 * 1000; // 30 minutes
const MAX_TRACKED_KEYS = 10000;

// Use Express req.ip (never read spoofable x-forwarded-for directly)
const getClientIp = (req) => {
  return req.ip || req.socket?.remoteAddress || 'unknown';
};

// Scope rate limits by IP and IP+username so external attackers cannot globally lock out legitimate admins
const getRateKeys = (req) => {
  const ip = getClientIp(req);
  const keys = [`ip:${ip}`];
  const rawUsername = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
  if (rawUsername && rawUsername.length <= 100) {
    keys.push(`ip_user:${ip}:${rawUsername}`);
  }
  return keys;
};

const loginRateLimiter = (req, res, next) => {
  const now = Date.now();

  for (const key of getRateKeys(req)) {
    const record = loginAttempts.get(key);
    if (record && record.penaltyUntil > now) {
      const remainingSeconds = Math.ceil((record.penaltyUntil - now) / 1000);
      const minutes = Math.floor(remainingSeconds / 60);
      const seconds = remainingSeconds % 60;
      const timeStr = minutes > 0 ? `${minutes} menit ${seconds} detik` : `${seconds} detik`;
      return res.status(429).json({
        success: false,
        message: `Terlalu banyak percobaan gagal. Silakan coba lagi dalam ${timeStr}.`
      });
    }
  }

  next();
};

const recordFailedLogin = (req) => {
  const now = Date.now();

  for (const key of getRateKeys(req)) {
    let record = loginAttempts.get(key);
    if (!record) {
      if (loginAttempts.size >= MAX_TRACKED_KEYS) {
        const oldestKey = loginAttempts.keys().next().value;
        if (oldestKey) loginAttempts.delete(oldestKey);
      }
      record = { attempts: 0, penaltyUntil: 0, penaltyLevel: 0, lastAttemptAt: now };
      loginAttempts.set(key, record);
    }

    if (record.penaltyUntil > 0 && record.penaltyUntil <= now) {
      record.attempts = 0;
      record.penaltyUntil = 0;
    }

    record.attempts += 1;
    record.lastAttemptAt = now;

    if (record.attempts >= 5) {
      if (record.penaltyLevel === 0) {
        record.penaltyLevel = 1;
        record.penaltyUntil = now + 5 * 60 * 1000;
      } else {
        record.penaltyLevel = 2;
        record.penaltyUntil = now + 15 * 60 * 1000;
      }
    }
  }
};

const recordSuccessfulLogin = (req) => {
  for (const key of getRateKeys(req)) {
    loginAttempts.delete(key);
  }
};

// No-op kept for backwards compatibility; unauthenticated logout must not DoS IP logins
const recordLogout = () => {};

// Periodic cleanup evicting both expired penalties and idle partial-failure entries
const cleanupInterval = setInterval(() => {
  const now = Date.now();
  for (const [key, record] of loginAttempts.entries()) {
    const penaltyExpired = record.penaltyUntil > 0 && record.penaltyUntil <= now;
    const idleExpired = record.penaltyUntil === 0 && now - record.lastAttemptAt >= IDLE_ENTRY_TTL_MS;
    if (penaltyExpired || idleExpired) {
      loginAttempts.delete(key);
    }
  }
}, CLEANUP_INTERVAL_MS);
if (typeof cleanupInterval.unref === 'function') {
  cleanupInterval.unref();
}

module.exports = {
  loginRateLimiter,
  recordFailedLogin,
  recordSuccessfulLogin,
  recordLogout
};
