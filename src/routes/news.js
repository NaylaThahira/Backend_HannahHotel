const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const sharp = require('sharp');
const sanitizeHtml = require('sanitize-html');
const { Op } = require('sequelize');
const db = require('../models');
const { authenticateJWT } = require('../middlewares/auth');
const { revalidateFrontend } = require('../services/revalidate');
const {
  SHARP_MAX_INPUT_PIXELS,
  isPositiveIntId,
  isAllowedRasterImageFile,
  generateUploadFilename,
  safeDeleteUpload,
} = require('../utils/security');

const VALID_LOCATIONS = ['padang', 'painan'];

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (isAllowedRasterImageFile(file)) {
      return cb(null, true);
    }
    cb(new Error('Only image files are allowed!'));
  },
});

function slugifyTitle(title) {
  const base = String(title || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 160);
  return base || `berita-${Date.now()}`;
}

async function generateUniqueSlug(location, title, excludeId = null) {
  const base = slugifyTitle(title);
  let candidate = base;
  let counter = 1;
  while (counter < 100) {
    const where = { location, slug: candidate };
    if (excludeId) where.id = { [Op.ne]: excludeId };
    const exists = await db.News.findOne({ where, attributes: ['id'] });
    if (!exists) return candidate;
    counter += 1;
    candidate = `${base}-${counter}`;
  }
  return `${base}-${crypto.randomBytes(3).toString('hex')}`;
}

async function processNewsImage(buffer, location) {
  const uploadDir = path.join(__dirname, '../../public/uploads/news');
  if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
  }
  const filename = generateUploadFilename(`news-${location}`, 'webp');
  const filepath = path.join(uploadDir, filename);

  await sharp(buffer, { limitInputPixels: SHARP_MAX_INPUT_PIXELS })
    .rotate()
    .resize(1600, 1000, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 82 })
    .toFile(filepath);

  return `/uploads/news/${filename}`;
}

function sanitizeNewsHtml(rawContent) {
  if (typeof rawContent !== 'string') return '';
  return sanitizeHtml(rawContent, {
    allowedTags: [
      'p',
      'br',
      'strong',
      'b',
      'em',
      'i',
      'u',
      's',
      'h2',
      'h3',
      'ul',
      'ol',
      'li',
      'blockquote',
      'hr',
      'a',
    ],
    allowedAttributes: {
      a: ['href', 'target', 'rel'],
      p: ['style'],
      h2: ['style'],
      h3: ['style'],
    },
    allowedStyles: {
      p: { 'text-align': [/^(left|center|right|justify)$/] },
      h2: { 'text-align': [/^(left|center|right|justify)$/] },
      h3: { 'text-align': [/^(left|center|right|justify)$/] },
    },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowedSchemesByTag: {
      a: ['http', 'https', 'mailto'],
    },
    transformTags: {
      a: (tagName, attribs) => {
        const href = typeof attribs.href === 'string' ? attribs.href.trim() : '';
        if (!href) return { tagName: 'span', attribs: {} };
        const isMail = href.toLowerCase().startsWith('mailto:');
        return {
          tagName: 'a',
          attribs: isMail
            ? { href }
            : { href, target: '_blank', rel: 'noopener noreferrer' },
        };
      },
    },
  }).trim();
}

function stripHtmlToText(html) {
  const plain = sanitizeHtml(String(html || ''), {
    allowedTags: [],
    allowedAttributes: {},
  });
  return plain
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function buildAutoExcerpt(content, providedExcerpt) {
  if (typeof providedExcerpt === 'string' && providedExcerpt.trim()) {
    return stripHtmlToText(providedExcerpt).slice(0, 500);
  }
  const plain = stripHtmlToText(content);
  if (plain.length <= 180) return plain;
  return `${plain.slice(0, 177).trimEnd()}...`;
}

// GET published news list (supports ?location=padang|painan&limit=N)
router.get('/', async (req, res) => {
  try {
    const { location } = req.query;
    if (location && !VALID_LOCATIONS.includes(location)) {
      return res.status(400).json({ error: 'Lokasi tidak valid' });
    }
    let limit;
    if (req.query.limit !== undefined && req.query.limit !== '') {
      if (!isPositiveIntId(req.query.limit)) {
        return res.status(400).json({ error: 'Parameter limit harus berupa bilangan bulat positif' });
      }
      limit = Math.min(Number(req.query.limit), 100);
    }

    const where = { isPublished: true };
    if (location) where.location = location;

    const items = await db.News.findAll({
      where,
      attributes: [
        'id',
        'location',
        'title',
        'slug',
        'excerpt',
        'imageUrl',
        'author',
        'views',
        'publishedAt',
        'createdAt',
        'updatedAt',
      ],
      order: [
        ['publishedAt', 'DESC'],
        ['createdAt', 'DESC'],
      ],
      ...(limit ? { limit } : {}),
    });

    res.json(items);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Gagal memuat daftar berita' });
  }
});

// GET all news for logged-in admin branch (includes drafts)
router.get('/manage', authenticateJWT, async (req, res) => {
  try {
    const items = await db.News.findAll({
      where: { location: req.user.location },
      order: [
        ['publishedAt', 'DESC'],
        ['createdAt', 'DESC'],
      ],
    });
    res.json(items);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Gagal memuat data berita cabang' });
  }
});

// GET single news article by ID for admin editor (includes drafts)
router.get('/manage/:id', authenticateJWT, async (req, res) => {
  try {
    if (!isPositiveIntId(req.params.id)) {
      return res.status(400).json({ error: 'ID berita tidak valid' });
    }
    const article = await db.News.findByPk(req.params.id);
    if (!article || article.location !== req.user.location) {
      return res.status(404).json({ error: 'Berita tidak ditemukan' });
    }
    res.json(article);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Gagal memuat detail berita untuk diedit' });
  }
});

// GET single published news article by slug + related articles from same branch
router.get('/:slug', async (req, res) => {
  try {
    const { slug } = req.params;
    const { location } = req.query;
    if (!location || !VALID_LOCATIONS.includes(location)) {
      return res.status(400).json({ error: 'Parameter location (padang atau painan) wajib diisi' });
    }

    const article = await db.News.findOne({
      where: { location, slug, isPublished: true },
    });

    if (!article) {
      return res.status(404).json({ error: 'Berita tidak ditemukan' });
    }

    const related = await db.News.findAll({
      where: {
        location,
        isPublished: true,
        id: { [Op.ne]: article.id },
      },
      attributes: ['id', 'location', 'title', 'slug', 'excerpt', 'imageUrl', 'author', 'views', 'publishedAt', 'updatedAt'],
      order: [
        ['publishedAt', 'DESC'],
        ['createdAt', 'DESC'],
      ],
      limit: 3,
    });

    res.json({ article, related });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Gagal memuat detail berita' });
  }
});

// Simple per-IP throttle map for public news view counter
const viewThrottleMap = new Map();
const VIEW_THROTTLE_WINDOW_MS = 60 * 1000;
const VIEW_THROTTLE_MAX = 60;

// POST increment view count for a published news article
router.post('/:slug/view', async (req, res) => {
  try {
    const { slug } = req.params;
    const location = req.query.location || req.body?.location;
    if (!location || !VALID_LOCATIONS.includes(location)) {
      return res.status(400).json({ error: 'Parameter location (padang atau painan) wajib diisi' });
    }

    const now = Date.now();
    const clientIp = req.ip || 'unknown';
    const entry = viewThrottleMap.get(clientIp);
    if (!entry || now > entry.resetAt) {
      if (viewThrottleMap.size > 5000) {
        for (const [k, v] of viewThrottleMap.entries()) {
          if (now > v.resetAt) viewThrottleMap.delete(k);
        }
      }
      viewThrottleMap.set(clientIp, { count: 1, resetAt: now + VIEW_THROTTLE_WINDOW_MS });
    } else if (entry.count >= VIEW_THROTTLE_MAX) {
      return res.status(429).json({ error: 'Terlalu banyak permintaan' });
    } else {
      entry.count += 1;
    }

    const article = await db.News.findOne({
      where: { location, slug, isPublished: true },
      attributes: ['id', 'views'],
    });
    if (!article) {
      return res.status(404).json({ error: 'Berita tidak ditemukan' });
    }

    await db.News.increment('views', {
      by: 1,
      where: { id: article.id },
      silent: true,
    });

    const refreshed = await db.News.findByPk(article.id, { attributes: ['views'] });
    res.json({ views: refreshed ? refreshed.views : (article.views || 0) + 1 });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Gagal mencatat kunjungan berita' });
  }
});

// POST create news article
router.post('/', authenticateJWT, upload.single('image'), async (req, res) => {
  let uploadedImageUrl = null;
  try {
    if (req.body.location && req.body.location !== req.user.location) {
      return res.status(403).json({ error: 'Anda hanya dapat mengelola berita cabang sendiri' });
    }

    const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
    const rawContent = typeof req.body.content === 'string' ? req.body.content.trim() : '';
    const content = sanitizeNewsHtml(rawContent);
    const plainContent = stripHtmlToText(content);
    const author =
      typeof req.body.author === 'string' && req.body.author.trim()
        ? req.body.author.trim().slice(0, 100)
        : req.user.location === 'padang'
          ? 'Tim Hannah Guest House'
          : 'Tim Hannah Hotel Painan';

    if (!title || title.length > 200) {
      return res.status(400).json({ error: 'Judul berita wajib diisi (maksimal 200 karakter)' });
    }
    if (!plainContent || content.length > 60000) {
      return res.status(400).json({ error: 'Isi berita wajib diisi (maksimal 60.000 karakter)' });
    }

    const isPublished =
      req.body.isPublished === undefined
        ? true
        : req.body.isPublished === true || req.body.isPublished === 'true';

    let publishedAt = new Date();
    if (req.body.publishedAt) {
      const parsedDate = new Date(req.body.publishedAt);
      if (!Number.isNaN(parsedDate.getTime())) {
        publishedAt = parsedDate;
      }
    }

    if (req.file) {
      try {
        uploadedImageUrl = await processNewsImage(req.file.buffer, req.user.location);
      } catch {
        return res.status(400).json({ error: 'File gambar berita rusak atau format tidak didukung.' });
      }
    }

    const excerpt = buildAutoExcerpt(content, req.body.excerpt);
    let slug = await generateUniqueSlug(req.user.location, title);
    let created;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        created = await db.News.create({
          location: req.user.location,
          title,
          slug,
          category: '',
          excerpt,
          content,
          imageUrl: uploadedImageUrl,
          author,
          isPublished,
          publishedAt,
        });
        break;
      } catch (err) {
        if (err.name === 'SequelizeUniqueConstraintError' && attempt < 2) {
          slug = `${slugifyTitle(title)}-${crypto.randomBytes(3).toString('hex')}`;
          continue;
        }
        throw err;
      }
    }

    revalidateFrontend(['news', `news-${req.user.location}`]);
    res.status(201).json(created);
  } catch (error) {
    if (uploadedImageUrl) safeDeleteUpload(uploadedImageUrl, 'news');
    console.error(error);
    res.status(500).json({ error: 'Gagal menambahkan berita' });
  }
});

// PUT update news article
router.put('/:id', authenticateJWT, upload.single('image'), async (req, res) => {
  let uploadedImageUrl = null;
  try {
    if (!isPositiveIntId(req.params.id)) {
      return res.status(400).json({ error: 'ID berita tidak valid' });
    }

    const existing = await db.News.findByPk(req.params.id);
    if (!existing || existing.location !== req.user.location) {
      return res.status(404).json({ error: 'Berita tidak ditemukan' });
    }

    const title = typeof req.body.title === 'string' ? req.body.title.trim() : existing.title;
    const content =
      typeof req.body.content === 'string'
        ? sanitizeNewsHtml(req.body.content.trim())
        : existing.content;
    const plainContent = stripHtmlToText(content);
    const author =
      typeof req.body.author === 'string' && req.body.author.trim()
        ? req.body.author.trim().slice(0, 100)
        : existing.author;

    if (!title || title.length > 200) {
      return res.status(400).json({ error: 'Judul berita wajib diisi (maksimal 200 karakter)' });
    }
    if (!plainContent || content.length > 60000) {
      return res.status(400).json({ error: 'Isi berita wajib diisi (maksimal 60.000 karakter)' });
    }

    const isPublished =
      req.body.isPublished === undefined
        ? existing.isPublished
        : req.body.isPublished === true || req.body.isPublished === 'true';

    let publishedAt = existing.publishedAt;
    if (req.body.publishedAt) {
      const parsedDate = new Date(req.body.publishedAt);
      if (!Number.isNaN(parsedDate.getTime())) {
        publishedAt = parsedDate;
      }
    }

    let nextImageUrl = existing.imageUrl;
    const removeImage = req.body.removeImage === 'true' || req.body.removeImage === true;

    if (req.file) {
      try {
        uploadedImageUrl = await processNewsImage(req.file.buffer, req.user.location);
      } catch {
        return res.status(400).json({ error: 'File gambar berita rusak atau format tidak didukung.' });
      }
      nextImageUrl = uploadedImageUrl;
    } else if (removeImage) {
      nextImageUrl = null;
    }

    const slug =
      title !== existing.title
        ? await generateUniqueSlug(req.user.location, title, existing.id)
        : existing.slug;
    const excerpt = buildAutoExcerpt(content, req.body.excerpt);
    const previousImage = existing.imageUrl;

    await existing.update({
      title,
      slug,
      category: '',
      excerpt,
      content,
      imageUrl: nextImageUrl,
      author,
      isPublished,
      publishedAt,
    });

    if (previousImage && previousImage !== nextImageUrl) {
      safeDeleteUpload(previousImage, 'news');
    }

    revalidateFrontend(['news', `news-${req.user.location}`]);
    res.json(existing);
  } catch (error) {
    if (uploadedImageUrl) safeDeleteUpload(uploadedImageUrl, 'news');
    console.error(error);
    res.status(500).json({ error: 'Gagal memperbarui berita' });
  }
});

// DELETE news article
router.delete('/:id', authenticateJWT, async (req, res) => {
  try {
    if (!isPositiveIntId(req.params.id)) {
      return res.status(400).json({ error: 'ID berita tidak valid' });
    }

    const existing = await db.News.findByPk(req.params.id);
    if (!existing || existing.location !== req.user.location) {
      return res.status(404).json({ error: 'Berita tidak ditemukan' });
    }

    const previousImage = existing.imageUrl;
    await existing.destroy();
    if (previousImage) {
      safeDeleteUpload(previousImage, 'news');
    }
    revalidateFrontend(['news', `news-${req.user.location}`]);
    res.json({ message: 'Berita berhasil dihapus' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Gagal menghapus berita' });
  }
});

module.exports = router;
