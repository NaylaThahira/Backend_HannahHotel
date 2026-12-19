const express = require('express');
const router = express.Router();
const db = require('../models');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const sharp = require('sharp');
const { authenticateJWT } = require('../middlewares/auth');
const { revalidateFrontend } = require('../services/revalidate');
const { fetchMapsPreview } = require('../services/maps-preview');
const {
  SHARP_MAX_INPUT_PIXELS,
  safeDeleteUpload,
  isSafeHttpUrl,
  isSafeUploadUrl,
  isAllowedRasterImageFile,
  generateUploadFilename,
  sanitizeSvg,
} = require('../utils/security');

// Hero image & brand logo keys are intentionally excluded from PUT /api/settings
// so they can only be modified via dedicated upload/delete endpoints (prevents cross-branch IDOR deletion)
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
  'contact_padang_hotel_name',
  'contact_padang_address',
  'contact_padang_phone',
  'contact_padang_email',
  'contact_padang_map_latitude',
  'contact_padang_map_longitude',
  'contact_padang_map_url',
  'contact_padang_map_label',
  'package_category_copy_padang_json',
  'news_subtitle_padang',
]);

const PAINAN_SETTINGS_KEYS = new Set([
  'rooms_subtitle',
  'facilities_subtitle',
  'galleries_subtitle',
  'tourist_attractions_json',
  'history_subtitle',
  'history_quote',
  'history_content',
  'vision_subtitle',
  'vision_text',
  'missions_json',
  'footer_about',
  'footer_address',
  'footer_phone',
  'footer_email',
  'footer_links',
  'home_hero_title',
  'home_hero_subtitle',
  'home_whatsapp_number',
  'home_review_url',
  'home_sections_order',
  'contact_title',
  'contact_description',
  'contact_hotel_name',
  'contact_address',
  'contact_phone',
  'contact_email',
  'contact_map_latitude',
  'contact_map_longitude',
  'contact_map_url',
  'contact_map_label',
  'contact_fields_json',
  'package_category_copy_json',
  'news_subtitle',
]);

// Per-branch rate limiter for external Maps preview fetch (max 15 requests / 5 minutes)
const mapsPreviewAttempts = new Map();
const MAPS_WINDOW_MS = 5 * 60 * 1000;
const mapsCleanup = setInterval(() => {
  const now = Date.now();
  for (const [k, entry] of mapsPreviewAttempts.entries()) {
    if (entry.expires <= now) mapsPreviewAttempts.delete(k);
  }
}, MAPS_WINDOW_MS);
if (typeof mapsCleanup.unref === 'function') mapsCleanup.unref();

const storage = multer.memoryStorage();
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (isAllowedRasterImageFile(file)) return cb(null, true);
    cb(new Error('Only image files are allowed!'));
  },
});

const uploadLogo = multer({
  storage,
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const allowedMime = ['image/svg+xml', 'image/png', 'image/jpeg', 'image/webp'];
    const allowedExt = ['.svg', '.png', '.jpg', '.jpeg', '.webp'];
    if (allowedMime.includes(file.mimetype.toLowerCase()) && allowedExt.includes(ext)) {
      return cb(null, true);
    }
    cb(new Error('Format logo tidak valid'));
  },
});

function isOwnBranchUpload(imageUrl, subdir, prefix, location) {
  if (!isSafeUploadUrl(imageUrl, subdir)) return false;
  return imageUrl.startsWith(`/uploads/${subdir}/${prefix}-${location}-`);
}

router.get('/', async (req, res) => {
  try {
    const where = {};
    if (typeof req.query.keys === 'string' && req.query.keys.trim()) {
      const requestedKeys = req.query.keys
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean)
        .slice(0, 50);
      if (requestedKeys.length > 0) {
        where.key = requestedKeys;
      }
    }
    const settings = await db.Setting.findAll({
      where,
      attributes: ['key', 'value'],
    });
    const settingsObj = {};
    settings.forEach((s) => {
      settingsObj[s.key] = s.value;
    });
    res.json(settingsObj);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch settings' });
  }
});

// PUT update multiple settings
router.put('/', authenticateJWT, async (req, res) => {
  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ error: 'Payload pengaturan tidak valid' });
    }
    const keys = Object.keys(req.body);
    if (keys.some((key) => key.startsWith('branch_info_'))) {
      return res.status(403).json({ error: 'Gunakan pengaturan informasi cabang untuk mengubah kartu cabang' });
    }

    const allowedKeys = req.user.location === 'padang' ? PADANG_SETTINGS_KEYS : PAINAN_SETTINGS_KEYS;
    for (const key of keys) {
      if (!allowedKeys.has(key)) {
        return res.status(403).json({ error: 'Anda hanya dapat mengelola pengaturan cabang sendiri yang diizinkan' });
      }
    }

    for (const key of keys.filter((k) => k.startsWith('contact_') && k !== 'contact_fields_json')) {
      const value = req.body[key];
      if (typeof value !== 'string') return res.status(400).json({ error: 'Informasi kontak harus berupa teks' });
      if (/contact_(padang_)?map_(latitude|longitude)$/.test(key)) {
        const limit = key.endsWith('latitude') ? 90 : 180;
        if (!value.trim() || !Number.isFinite(Number(value)) || Math.abs(Number(value)) > limit) {
          return res.status(400).json({ error: 'Koordinat peta tidak valid' });
        }
      }
      if (/contact_(padang_)?map_url$/.test(key)) {
        if (!isSafeHttpUrl(value)) {
          return res.status(400).json({ error: 'Link peta harus berupa URL http atau https yang valid' });
        }
      }
      if (/contact_(padang_)?email$/.test(key) && value && (value.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))) {
        return res.status(400).json({ error: 'Alamat email tidak valid' });
      }
    }

    for (const key of keys.filter((k) => k === 'home_review_url' || k === 'home_review_url_padang')) {
      const value = req.body[key];
      if (typeof value !== 'string' || !isSafeHttpUrl(value, { allowEmpty: true })) {
        return res.status(400).json({ error: 'URL ulasan harus berupa tautan http atau https yang valid' });
      }
    }

    for (const key of keys.filter((k) => k === 'footer_links' || k === 'footer_links_padang')) {
      let parsedLinks;
      try {
        parsedLinks = JSON.parse(req.body[key]);
      } catch {
        return res.status(400).json({ error: 'Format tautan footer tidak valid' });
      }
      if (
        !Array.isArray(parsedLinks) ||
        parsedLinks.length > 12 ||
        !parsedLinks.every(
          (item) =>
            item &&
            typeof item.label === 'string' &&
            item.label.trim().length > 0 &&
            item.label.length <= 80 &&
            typeof item.url === 'string' &&
            isSafeHttpUrl(item.url, { allowRelative: true })
        )
      ) {
        return res.status(400).json({ error: 'Tautan footer harus berupa URL http/https atau path internal yang valid (maksimal 12 tautan)' });
      }
    }

    const ownAttractionsKey = req.user.location === 'padang' ? 'tourist_attractions_padang_json' : 'tourist_attractions_json';
    const otherAttractionsKey = req.user.location === 'padang' ? 'tourist_attractions_json' : 'tourist_attractions_padang_json';
    const removedAttractionImages = [];

    for (const key of keys.filter((k) => k.startsWith('tourist_attractions'))) {
      if (key !== ownAttractionsKey) return res.status(403).json({ error: 'Anda hanya dapat mengubah area akomodasi cabang sendiri' });
      let attractions;
      try {
        attractions = JSON.parse(req.body[key]);
      } catch {
        return res.status(400).json({ error: 'Area akomodasi tidak valid' });
      }
      if (!Array.isArray(attractions) || attractions.length > 50) {
        return res.status(400).json({ error: 'Maksimal 50 area akomodasi unik dengan nama sepanjang 200 karakter' });
      }

      const normalized = [];
      const seenNames = new Set();
      let allPlainStrings = true;

      for (const rawItem of attractions) {
        if (typeof rawItem === 'string') {
          const name = rawItem.trim();
          if (!name || name.length > 200 || seenNames.has(name.toLowerCase())) {
            return res.status(400).json({ error: 'Maksimal 50 area akomodasi unik dengan nama sepanjang 200 karakter' });
          }
          seenNames.add(name.toLowerCase());
          normalized.push(name);
        } else if (rawItem && typeof rawItem === 'object' && !Array.isArray(rawItem)) {
          allPlainStrings = false;
          const name = typeof rawItem.name === 'string' ? rawItem.name.trim() : '';
          const imageUrl = typeof rawItem.imageUrl === 'string' ? rawItem.imageUrl.trim() : '';
          const mapsUrl = typeof rawItem.mapsUrl === 'string' ? rawItem.mapsUrl.trim() : '';
          if (!name || name.length > 200 || seenNames.has(name.toLowerCase())) {
            return res.status(400).json({ error: 'Nama destinasi wajib diisi, unik, dan maksimal 200 karakter' });
          }
          if (mapsUrl && !isSafeHttpUrl(mapsUrl, { allowEmpty: true })) {
            return res.status(400).json({ error: 'Link Google Maps harus berupa URL http atau https yang valid' });
          }
          if (imageUrl) {
            const isOwnUpload = isOwnBranchUpload(imageUrl, 'attractions', 'attraction', req.user.location);
            const isExternalHttp = isSafeHttpUrl(imageUrl);
            if (!isOwnUpload && !isExternalHttp) {
              return res.status(400).json({ error: 'URL foto destinasi harus berasal dari unggahan cabang sendiri atau URL http/https yang valid' });
            }
          }
          seenNames.add(name.toLowerCase());
          normalized.push({
            name,
            ...(imageUrl ? { imageUrl } : {}),
            ...(mapsUrl ? { mapsUrl } : {}),
          });
        } else {
          return res.status(400).json({ error: 'Format item area akomodasi tidak valid' });
        }
      }

      // Collect images still referenced by the other branch to guarantee zero cross-branch deletion
      const otherReferencedImages = new Set();
      const otherSetting = await db.Setting.findOne({ where: { key: otherAttractionsKey }, attributes: ['value'] });
      if (otherSetting && otherSetting.value) {
        try {
          const otherItems = JSON.parse(otherSetting.value);
          if (Array.isArray(otherItems)) {
            for (const oi of otherItems) {
              if (oi && typeof oi === 'object' && typeof oi.imageUrl === 'string') {
                otherReferencedImages.add(oi.imageUrl);
              }
            }
          }
        } catch {}
      }

      const existingSetting = await db.Setting.findOne({ where: { key }, attributes: ['value'] });
      if (existingSetting && existingSetting.value) {
        try {
          const oldItems = JSON.parse(existingSetting.value);
          if (Array.isArray(oldItems)) {
            const nextImages = new Set(
              normalized
                .filter((it) => typeof it === 'object' && it.imageUrl)
                .map((it) => it.imageUrl)
            );
            for (const oldItem of oldItems) {
              if (
                oldItem &&
                typeof oldItem === 'object' &&
                typeof oldItem.imageUrl === 'string' &&
                isOwnBranchUpload(oldItem.imageUrl, 'attractions', 'attraction', req.user.location) &&
                !nextImages.has(oldItem.imageUrl) &&
                !otherReferencedImages.has(oldItem.imageUrl)
              ) {
                removedAttractionImages.push(oldItem.imageUrl);
              }
            }
          }
        } catch {}
      }

      req.body[key] = JSON.stringify(allPlainStrings ? normalized : normalized.map((item) => (typeof item === 'string' ? { name: item } : item)));
    }

    const updates = req.body;
    if (Object.prototype.hasOwnProperty.call(updates, 'contact_fields_json')) {
      let fields;
      try {
        fields = JSON.parse(updates.contact_fields_json);
      } catch {
        return res.status(400).json({ error: 'Data field formulir tidak valid' });
      }
      const types = ['text', 'email', 'tel', 'textarea', 'number', 'date'];
      if (
        !Array.isArray(fields) ||
        fields.length > 5 ||
        !fields.some((field) => field && field.type === 'email') ||
        !fields.every(
          (field) =>
            field &&
            typeof field.id === 'string' &&
            field.id.trim() &&
            typeof field.label === 'string' &&
            field.label.trim() &&
            types.includes(field.type) &&
            typeof field.placeholder === 'string' &&
            typeof field.required === 'boolean'
        ) ||
        new Set(fields.map((field) => field.id)).size !== fields.length
      ) {
        return res.status(400).json({ error: 'Maksimal 5 field dengan nama, jenis, dan ID unik yang valid' });
      }
    }

    for (const key of keys.filter((k) => k === 'package_category_copy_json' || k === 'package_category_copy_padang_json')) {
      let parsedCopy;
      try {
        parsedCopy = JSON.parse(req.body[key]);
      } catch {
        return res.status(400).json({ error: 'Format konten kategori paket tidak valid' });
      }
      if (!parsedCopy || typeof parsedCopy !== 'object' || Array.isArray(parsedCopy)) {
        return res.status(400).json({ error: 'Data konten kategori paket harus berupa objek JSON' });
      }
    }

    const rows = Object.entries(updates).map(([key, value]) => ({
      key,
      value: value === null || value === undefined ? '' : String(value),
    }));

    if (rows.length > 0) {
      await db.sequelize.transaction(async (transaction) => {
        await db.Setting.bulkCreate(rows, {
          updateOnDuplicate: ['value', 'updatedAt'],
          conflictAttributes: ['key'],
          transaction,
        });
      });
    }

    for (const oldImg of removedAttractionImages) {
      safeDeleteUpload(oldImg, 'attractions');
    }

    revalidateFrontend(['settings', 'packages']);
    res.json({ message: 'Settings updated successfully' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to update settings' });
  }
});

// POST upload hero image
router.post('/upload-hero', authenticateJWT, upload.single('image'), async (req, res) => {
  let uploadedUrl = null;
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No image uploaded' });
    }

    const uploadDir = path.join(__dirname, '../../public/uploads/hero');
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }

    const filename = generateUploadFilename(`hero-${req.user.location}`, 'webp');
    const filepath = path.join(uploadDir, filename);

    try {
      await sharp(req.file.buffer, { limitInputPixels: SHARP_MAX_INPUT_PIXELS })
        .rotate()
        .resize(1920, 1080, { fit: 'cover', withoutEnlargement: true })
        .webp({ quality: 80 })
        .toFile(filepath);
    } catch {
      return res.status(400).json({ error: 'File gambar rusak atau format tidak didukung.' });
    }

    uploadedUrl = `/uploads/hero/${filename}`;
    const heroSettingKey = req.user.location === 'padang' ? 'home_hero_image_padang' : 'home_hero_image';
    const otherHeroKey = req.user.location === 'padang' ? 'home_hero_image' : 'home_hero_image_padang';

    let previousHeroUrl = '';
    const otherHeroSetting = await db.Setting.findOne({ where: { key: otherHeroKey }, attributes: ['value'] });

    await db.sequelize.transaction(async (transaction) => {
      const [setting, created] = await db.Setting.findOrCreate({
        where: { key: heroSettingKey },
        defaults: { value: uploadedUrl },
        transaction,
      });
      if (!created) {
        previousHeroUrl = setting.value || '';
        await setting.update({ value: uploadedUrl }, { transaction });
      }
    });

    // Only delete previous file AFTER DB commit and ONLY if not referenced by the other branch
    if (previousHeroUrl && previousHeroUrl !== uploadedUrl && previousHeroUrl !== otherHeroSetting?.value) {
      safeDeleteUpload(previousHeroUrl, 'hero');
    }

    revalidateFrontend(['settings']);
    res.status(201).json({ message: 'Hero image uploaded', imageUrl: uploadedUrl });
  } catch (error) {
    if (uploadedUrl) safeDeleteUpload(uploadedUrl, 'hero');
    console.error(error);
    res.status(500).json({ error: 'Failed to upload hero image' });
  }
});

// POST upload tourist attraction preview photo
router.post('/upload-attraction-image', authenticateJWT, upload.single('image'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'File gambar destinasi wajib dipilih' });
    }

    const uploadDir = path.join(__dirname, '../../public/uploads/attractions');
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }

    const filename = generateUploadFilename(`attraction-${req.user.location}`, 'webp');
    const filepath = path.join(uploadDir, filename);

    try {
      await sharp(req.file.buffer, { limitInputPixels: SHARP_MAX_INPUT_PIXELS })
        .rotate()
        .resize(600, 600, { fit: 'cover', position: 'centre', withoutEnlargement: false })
        .webp({ quality: 82 })
        .toFile(filepath);
    } catch {
      return res.status(400).json({ error: 'File gambar destinasi rusak atau tidak didukung.' });
    }

    const imageUrl = `/uploads/attractions/${filename}`;
    res.status(201).json({ message: 'Foto destinasi berhasil diunggah', imageUrl });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Gagal mengunggah foto destinasi' });
  }
});

// POST auto-fetch preview photo from a Google Maps link (rate-limited per branch)
router.post('/fetch-maps-preview', authenticateJWT, async (req, res) => {
  const rateKey = `maps:${req.user.location}:${req.user.id}`;
  const now = Date.now();
  const prev = mapsPreviewAttempts.get(rateKey);
  const current = prev && prev.expires > now ? prev : { count: 0, expires: now + MAPS_WINDOW_MS };
  if (current.count >= 15) {
    res.set('Retry-After', String(Math.ceil((current.expires - now) / 1000)));
    return res.status(429).json({ error: 'Terlalu banyak permintaan pratinjau peta. Silakan coba lagi beberapa menit lagi.' });
  }
  current.count += 1;
  mapsPreviewAttempts.set(rateKey, current);

  try {
    const mapsUrl = typeof req.body?.mapsUrl === 'string' ? req.body.mapsUrl.trim() : '';
    const fallbackName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!mapsUrl || mapsUrl.length > 2048) {
      return res.status(400).json({ error: 'Link Google Maps wajib diisi (maks 2048 karakter).' });
    }

    const preview = await fetchMapsPreview({
      mapsUrl,
      fallbackName,
      location: req.user.location,
    });
    res.json(preview);
  } catch (error) {
    const msg = error instanceof Error ? error.message : '';
    const isClientErr = /tidak valid|harus berasal dari google maps/i.test(msg);
    if (!isClientErr) {
      console.error('Maps preview error:', msg || error);
    }
    res.status(isClientErr ? 400 : 500).json({
      error: isClientErr ? msg : 'Gagal mengambil pratinjau dari Google Maps.',
    });
  }
});

// POST upload custom branch logo (parser-sanitized SVG or WebP raster)
router.post('/upload-logo', authenticateJWT, uploadLogo.single('logo'), async (req, res) => {
  let logoUrl = null;
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'File logo wajib dipilih' });
    }

    const uploadDir = path.join(__dirname, '../../public/uploads/logos');
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }

    const location = req.user.location;
    const isSvg =
      req.file.mimetype === 'image/svg+xml' ||
      path.extname(req.file.originalname).toLowerCase() === '.svg';

    if (isSvg) {
      const sanitized = sanitizeSvg(req.file.buffer.toString('utf8'));
      if (!sanitized) {
        return res.status(400).json({ error: 'File SVG tidak valid atau mengandung elemen yang tidak diizinkan' });
      }
      const filename = generateUploadFilename(`logo-${location}`, 'svg');
      fs.writeFileSync(path.join(uploadDir, filename), sanitized, 'utf8');
      logoUrl = `/uploads/logos/${filename}`;
    } else {
      const filename = generateUploadFilename(`logo-${location}`, 'webp');
      try {
        await sharp(req.file.buffer, { limitInputPixels: SHARP_MAX_INPUT_PIXELS })
          .rotate()
          .resize(800, 400, { fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 90, alphaQuality: 100 })
          .toFile(path.join(uploadDir, filename));
      } catch {
        return res.status(400).json({ error: 'File gambar logo rusak atau tidak didukung.' });
      }
      logoUrl = `/uploads/logos/${filename}`;
    }

    const logoSettingKey = location === 'padang' ? 'brand_logo_padang' : 'brand_logo_painan';
    const otherLogoKey = location === 'padang' ? 'brand_logo_painan' : 'brand_logo_padang';
    const otherLogoSetting = await db.Setting.findOne({ where: { key: otherLogoKey }, attributes: ['value'] });

    let previousLogoUrl = '';
    await db.sequelize.transaction(async (transaction) => {
      const [setting, created] = await db.Setting.findOrCreate({
        where: { key: logoSettingKey },
        defaults: { value: logoUrl },
        transaction,
      });
      if (!created) {
        previousLogoUrl = setting.value || '';
        await setting.update({ value: logoUrl }, { transaction });
      }
    });

    if (
      previousLogoUrl &&
      previousLogoUrl !== logoUrl &&
      previousLogoUrl !== otherLogoSetting?.value &&
      isOwnBranchUpload(previousLogoUrl, 'logos', 'logo', location)
    ) {
      safeDeleteUpload(previousLogoUrl, 'logos');
    }

    revalidateFrontend(['settings']);
    res.status(201).json({ message: 'Logo cabang berhasil diperbarui', logoUrl });
  } catch (error) {
    if (logoUrl) safeDeleteUpload(logoUrl, 'logos');
    console.error(error);
    res.status(500).json({ error: 'Gagal mengunggah logo cabang' });
  }
});

// DELETE reset custom branch logo back to built-in SVG vector
router.delete('/logo', authenticateJWT, async (req, res) => {
  try {
    const location = req.user.location;
    const logoSettingKey = location === 'padang' ? 'brand_logo_padang' : 'brand_logo_painan';
    const otherLogoKey = location === 'padang' ? 'brand_logo_painan' : 'brand_logo_padang';
    const otherLogoSetting = await db.Setting.findOne({ where: { key: otherLogoKey }, attributes: ['value'] });

    const setting = await db.Setting.findOne({ where: { key: logoSettingKey } });
    if (setting) {
      const previousLogoUrl = setting.value || '';
      await setting.update({ value: '' });
      if (
        previousLogoUrl &&
        previousLogoUrl !== otherLogoSetting?.value &&
        isOwnBranchUpload(previousLogoUrl, 'logos', 'logo', location)
      ) {
        safeDeleteUpload(previousLogoUrl, 'logos');
      }
    }

    revalidateFrontend(['settings']);
    res.json({ message: 'Logo cabang dikembalikan ke bawaan', logoUrl: '' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Gagal mereset logo cabang' });
  }
});

module.exports = router;
