const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sanitizeHtml = require('sanitize-html');

const PUBLIC_ROOT = path.resolve(__dirname, '../../public');
const UPLOADS_ROOT = path.resolve(PUBLIC_ROOT, 'uploads');

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const SHARP_MAX_INPUT_PIXELS = 25_000_000;

const COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax',
  path: '/',
};

function isAllowedRasterImageFile(file) {
  if (!file || typeof file.mimetype !== 'string' || typeof file.originalname !== 'string') {
    return false;
  }
  const ext = path.extname(file.originalname).toLowerCase();
  return ALLOWED_IMAGE_MIMES.has(file.mimetype.toLowerCase()) && ALLOWED_IMAGE_EXTS.has(ext);
}

function generateUploadFilename(prefix, ext = 'webp') {
  const safePrefix = String(prefix || 'file').replace(/[^a-zA-Z0-9_-]/g, '');
  return `${safePrefix}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${ext}`;
}

function isDangerousKey(key) {
  return key === '__proto__' || key === 'constructor' || key === 'prototype';
}

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (process.env.NODE_ENV === 'production') {
    if (!secret || secret.length < 32) {
      throw new Error('FATAL: JWT_SECRET must be set (>= 32 characters) in production.');
    }
    return secret;
  }
  return secret || 'fallback-jwt-secret-for-dev';
}

function getRevalidateSecret() {
  const secret = process.env.REVALIDATE_SECRET;
  if (process.env.NODE_ENV === 'production') {
    if (!secret || secret.length < 32) {
      throw new Error('FATAL: REVALIDATE_SECRET must be set (>= 32 characters) in production.');
    }
    return secret;
  }
  return secret || 'hannah-hotel-revalidate-secret';
}

function isPositiveIntId(value) {
  if (value === undefined || value === null) return false;
  const str = String(value).trim();
  if (!/^\d+$/.test(str)) return false;
  const num = Number(str);
  return Number.isSafeInteger(num) && num > 0;
}

function isSafeUploadUrl(url, expectedSubdir) {
  if (typeof url !== 'string' || !expectedSubdir) return false;
  if (url.includes('..') || url.includes('\\') || url.includes('\0')) return false;
  const pattern = new RegExp(`^/uploads/${expectedSubdir}/[a-zA-Z0-9._-]+$`);
  return pattern.test(url);
}

function safeDeleteUpload(imageUrl, expectedSubdir) {
  if (!isSafeUploadUrl(imageUrl, expectedSubdir)) return false;
  const allowedDir = path.resolve(UPLOADS_ROOT, expectedSubdir);
  const resolved = path.resolve(PUBLIC_ROOT, imageUrl.replace(/^\/+/, ''));
  if (!resolved.startsWith(allowedDir + path.sep)) return false;
  try {
    if (fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
      return true;
    }
  } catch (err) {
    console.error('Failed to delete upload:', err.code || 'UNLINK_ERROR');
  }
  return false;
}

function isSafeHttpUrl(value, { allowRelative = false, allowEmpty = false } = {}) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return allowEmpty;
  if (allowRelative && trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return !/[\r\n\0]/.test(trimmed);
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const SVG_ALLOWED_TAGS = [
  'svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon',
  'defs', 'linearGradient', 'radialGradient', 'stop', 'clipPath', 'mask',
  'title', 'desc', 'text', 'tspan',
];

const SVG_COMMON_ATTRS = [
  'id', 'class', 'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width',
  'stroke-opacity', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray',
  'stroke-dashoffset', 'stroke-miterlimit', 'opacity', 'transform', 'clip-path',
  'clip-rule', 'mask', 'vector-effect',
];

function sanitizeSvg(rawInput) {
  if (typeof rawInput !== 'string') return null;
  if (!rawInput.trim() || rawInput.length > 2 * 1024 * 1024) return null;

  const cleaned = sanitizeHtml(rawInput, {
    parser: {
      xmlMode: true,
      lowerCaseTags: false,
      lowerCaseAttributeNames: false,
    },
    allowedTags: SVG_ALLOWED_TAGS,
    allowedAttributes: {
      svg: [...SVG_COMMON_ATTRS, 'xmlns', 'viewBox', 'width', 'height', 'preserveAspectRatio', 'role', 'aria-label', 'aria-hidden'],
      g: SVG_COMMON_ATTRS,
      path: [...SVG_COMMON_ATTRS, 'd'],
      circle: [...SVG_COMMON_ATTRS, 'cx', 'cy', 'r'],
      ellipse: [...SVG_COMMON_ATTRS, 'cx', 'cy', 'rx', 'ry'],
      rect: [...SVG_COMMON_ATTRS, 'x', 'y', 'width', 'height', 'rx', 'ry'],
      line: [...SVG_COMMON_ATTRS, 'x1', 'y1', 'x2', 'y2'],
      polyline: [...SVG_COMMON_ATTRS, 'points'],
      polygon: [...SVG_COMMON_ATTRS, 'points'],
      defs: ['id'],
      linearGradient: ['id', 'x1', 'y1', 'x2', 'y2', 'gradientUnits', 'gradientTransform'],
      radialGradient: ['id', 'cx', 'cy', 'r', 'fx', 'fy', 'gradientUnits', 'gradientTransform'],
      stop: ['offset', 'stop-color', 'stop-opacity'],
      clipPath: ['id', 'clipPathUnits'],
      mask: ['id', 'x', 'y', 'width', 'height', 'maskUnits'],
      title: [],
      desc: [],
      text: [...SVG_COMMON_ATTRS, 'x', 'y', 'dx', 'dy', 'text-anchor', 'font-family', 'font-size', 'font-weight', 'letter-spacing'],
      tspan: [...SVG_COMMON_ATTRS, 'x', 'y', 'dx', 'dy'],
    },
    allowedSchemes: [],
    disallowedTagsMode: 'discard',
    transformTags: {
      '*': (tagName, attribs) => {
        const safeAttribs = {};
        for (const [k, v] of Object.entries(attribs || {})) {
          if (/^on/i.test(k)) continue;
          const strVal = String(v || '');
          if (/(?:javascript|vbscript|data)\s*:/i.test(strVal)) continue;
          if (/url\s*\(\s*["']?\s*(?!#)/i.test(strVal)) continue;
          safeAttribs[k] = strVal;
        }
        return { tagName, attribs: safeAttribs };
      },
    },
  }).trim();

  if (!/^<svg[\s>]/i.test(cleaned) || !/<\/svg>$/i.test(cleaned)) {
    return null;
  }
  return cleaned;
}

module.exports = {
  COOKIE_OPTIONS,
  SHARP_MAX_INPUT_PIXELS,
  getJwtSecret,
  getRevalidateSecret,
  isPositiveIntId,
  isSafeUploadUrl,
  safeDeleteUpload,
  isSafeHttpUrl,
  isAllowedRasterImageFile,
  generateUploadFilename,
  isDangerousKey,
  sanitizeSvg,
};
