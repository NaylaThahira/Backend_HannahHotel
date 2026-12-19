const express = require('express');
const router = express.Router();
const db = require('../models');
const { authenticateJWT } = require('../middlewares/auth');
const { revalidateFrontend } = require('../services/revalidate');
const {
  SHARP_MAX_INPUT_PIXELS,
  isPositiveIntId,
  isAllowedRasterImageFile,
  generateUploadFilename,
  isDangerousKey,
  safeDeleteUpload,
} = require('../utils/security');
const { Op } = require('sequelize');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const sharp = require('sharp');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) =>
    isAllowedRasterImageFile(file) ? cb(null, true) : cb(new Error('Only image files are allowed!')),
});

async function processImage(buffer, location) {
  const uploadPath = path.join(__dirname, '../../public/uploads/packages');
  if (!fs.existsSync(uploadPath)) fs.mkdirSync(uploadPath, { recursive: true });
  const filename = generateUploadFilename(`package-${location}`, 'webp');
  await sharp(buffer, { limitInputPixels: SHARP_MAX_INPUT_PIXELS })
    .rotate()
    .resize(1920, null, { withoutEnlargement: true })
    .webp({ quality: 80 })
    .toFile(path.join(uploadPath, filename));
  return `/uploads/packages/${filename}`;
}

function parseIncluded(value, fallback = []) {
  if (value === undefined) return fallback;
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value;
    return Array.isArray(parsed)
      ? parsed.filter((item) => typeof item === 'string' && item.trim()).map((s) => s.trim().slice(0, 200)).slice(0, 50)
      : fallback;
  } catch {
    return fallback;
  }
}

router.get('/', async (req, res) => {
  try {
    const location = req.query.location;
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    if (location && !['padang', 'painan'].includes(location)) return res.status(400).json({ error: 'Lokasi tidak valid' });
    const where = {};
    if (location) where.location = location;
    if (category) where.category = category;
    res.json(
      await db.Package.findAll({
        where,
        attributes: ['id', 'name', 'category', 'location', 'price', 'description', 'included', 'imageUrl'],
        order: [['category', 'ASC'], ['id', 'ASC']],
      })
    );
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch packages' });
  }
});

router.get('/manage', authenticateJWT, async (req, res) => {
  try {
    res.json(await db.Package.findAll({ where: { location: req.user.location }, order: [['id', 'ASC']] }));
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Gagal mengambil data cabang' });
  }
});

router.get('/:id', async (req, res) => {
  try {
    if (!isPositiveIntId(req.params.id)) return res.status(400).json({ error: 'ID paket tidak valid' });
    const item = await db.Package.findByPk(req.params.id);
    if (!item) return res.status(404).json({ error: 'Package not found' });
    res.json(item);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch package' });
  }
});

router.post('/', authenticateJWT, upload.single('image'), async (req, res) => {
  let uploadedUrl = '';
  try {
    if (req.body.location && req.body.location !== req.user.location) return res.status(403).json({ error: 'Anda hanya dapat mengelola cabang sendiri' });
    if (
      typeof req.body.name !== 'string' || !req.body.name.trim() || req.body.name.length > 200 ||
      typeof req.body.description !== 'string' || !req.body.description.trim() || req.body.description.length > 5000
    ) {
      return res.status(400).json({ error: 'Nama (maks 200 karakter) dan deskripsi (maks 5000 karakter) wajib diisi.' });
    }
    if (req.body.price !== undefined && (typeof req.body.price !== 'string' || req.body.price.length > 100)) {
      return res.status(400).json({ error: 'Format harga paket tidak valid (maks 100 karakter).' });
    }
    if (req.body.category !== undefined && (typeof req.body.category !== 'string' || req.body.category.trim().length > 80)) {
      return res.status(400).json({ error: 'Kategori paket tidak valid (maks 80 karakter).' });
    }
    const categoryValue =
      typeof req.body.category === 'string' && req.body.category.trim() ? req.body.category.trim() : 'Paket Lainnya';

    if (req.file) {
      try {
        uploadedUrl = await processImage(req.file.buffer, req.user.location);
      } catch {
        return res.status(400).json({ error: 'File gambar rusak atau format tidak didukung.' });
      }
    }

    const item = await db.Package.create({
      location: req.user.location,
      name: req.body.name.trim(),
      category: categoryValue,
      price: typeof req.body.price === 'string' ? req.body.price.trim() : '',
      description: req.body.description.trim(),
      included: parseIncluded(req.body.included),
      imageUrl: uploadedUrl,
    });
    revalidateFrontend(['packages']);
    res.status(201).json(item);
  } catch (error) {
    if (uploadedUrl) safeDeleteUpload(uploadedUrl, 'packages');
    console.error(error);
    res.status(500).json({ error: 'Failed to create package' });
  }
});

// PUT rename a package category across all branch packages + migrate editorial copy key (with row lock)
router.put('/categories/rename', authenticateJWT, async (req, res) => {
  try {
    const oldCategory = typeof req.body?.oldCategory === 'string' ? req.body.oldCategory.trim() : '';
    const newCategory = typeof req.body?.newCategory === 'string' ? req.body.newCategory.trim() : '';

    if (!oldCategory || !newCategory || oldCategory.length > 80 || newCategory.length > 80 || isDangerousKey(oldCategory) || isDangerousKey(newCategory)) {
      return res.status(400).json({ error: 'Nama kategori lama dan baru wajib diisi (maksimal 80 karakter).' });
    }
    if (oldCategory === newCategory) {
      return res.status(400).json({ error: 'Nama kategori baru harus berbeda dari nama sebelumnya.' });
    }

    const location = req.user.location;
    const copyKey = location === 'padang' ? 'package_category_copy_padang_json' : 'package_category_copy_json';
    let updatedCount = 0;
    let nextOverrides = {};

    await db.sequelize.transaction(async (transaction) => {
      const categoryMatcher =
        oldCategory === 'Paket Lainnya' ? { [Op.or]: ['Paket Lainnya', 'Umum', '', null] } : oldCategory;

      const [count] = await db.Package.update(
        { category: newCategory },
        { where: { location, category: categoryMatcher }, transaction }
      );
      updatedCount = count;

      const setting = await db.Setting.findOne({
        where: { key: copyKey },
        lock: transaction.LOCK.UPDATE,
        transaction,
      });
      if (setting && setting.value) {
        try {
          const parsed = JSON.parse(setting.value);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            nextOverrides = Object.assign(Object.create(null), parsed);
            if (Object.prototype.hasOwnProperty.call(nextOverrides, oldCategory)) {
              if (!Object.prototype.hasOwnProperty.call(nextOverrides, newCategory)) {
                nextOverrides[newCategory] = nextOverrides[oldCategory];
              }
              delete nextOverrides[oldCategory];
              await setting.update({ value: JSON.stringify(nextOverrides) }, { transaction });
            }
          }
        } catch {}
      }
    });

    revalidateFrontend(['packages', 'settings']);
    res.json({
      message: `Kategori "${oldCategory}" berhasil diubah menjadi "${newCategory}".`,
      updatedCount,
      oldCategory,
      newCategory,
      categoryOverrides: { ...nextOverrides },
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Gagal mengubah nama kategori paket.' });
  }
});

// DELETE remove a category by safely reassigning its packages to fallbackCategory (with row lock)
router.delete('/categories', authenticateJWT, async (req, res) => {
  try {
    const category = typeof req.body?.category === 'string' ? req.body.category.trim() : '';
    const fallbackCategory =
      typeof req.body?.fallbackCategory === 'string' && req.body.fallbackCategory.trim()
        ? req.body.fallbackCategory.trim().slice(0, 80)
        : 'Paket Lainnya';

    if (!category || category.length > 80 || isDangerousKey(category) || isDangerousKey(fallbackCategory)) {
      return res.status(400).json({ error: 'Nama kategori wajib diisi.' });
    }
    if (category === fallbackCategory) {
      return res.status(400).json({ error: `Kategori default "${fallbackCategory}" tidak dapat dihapus.` });
    }

    const location = req.user.location;
    const copyKey = location === 'padang' ? 'package_category_copy_padang_json' : 'package_category_copy_json';
    let movedCount = 0;
    let nextOverrides = {};

    await db.sequelize.transaction(async (transaction) => {
      const [count] = await db.Package.update(
        { category: fallbackCategory },
        { where: { location, category }, transaction }
      );
      movedCount = count;

      const setting = await db.Setting.findOne({
        where: { key: copyKey },
        lock: transaction.LOCK.UPDATE,
        transaction,
      });
      if (setting && setting.value) {
        try {
          const parsed = JSON.parse(setting.value);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            nextOverrides = Object.assign(Object.create(null), parsed);
            if (Object.prototype.hasOwnProperty.call(nextOverrides, category)) {
              delete nextOverrides[category];
              await setting.update({ value: JSON.stringify(nextOverrides) }, { transaction });
            }
          }
        } catch {}
      }
    });

    revalidateFrontend(['packages', 'settings']);
    res.json({
      message: `Kategori "${category}" dihapus. ${movedCount} paket dipindahkan ke "${fallbackCategory}".`,
      movedCount,
      category,
      fallbackCategory,
      categoryOverrides: { ...nextOverrides },
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Gagal menghapus kategori paket.' });
  }
});

router.put('/:id', authenticateJWT, upload.single('image'), async (req, res) => {
  let uploadedUrl = '';
  try {
    if (!isPositiveIntId(req.params.id)) return res.status(400).json({ error: 'ID paket tidak valid' });
    if (req.body.location && req.body.location !== req.user.location) return res.status(403).json({ error: 'Anda hanya dapat mengelola cabang sendiri' });
    const item = await db.Package.findByPk(req.params.id);
    if (!item || item.location !== req.user.location) return res.status(404).json({ error: 'Package not found' });
    if (req.body.name !== undefined && (typeof req.body.name !== 'string' || !req.body.name.trim() || req.body.name.length > 200)) {
      return res.status(400).json({ error: 'Nama paket tidak valid (maks 200 karakter).' });
    }
    if (req.body.description !== undefined && (typeof req.body.description !== 'string' || !req.body.description.trim() || req.body.description.length > 5000)) {
      return res.status(400).json({ error: 'Deskripsi paket tidak valid (maks 5000 karakter).' });
    }
    if (req.body.price !== undefined && (typeof req.body.price !== 'string' || req.body.price.length > 100)) {
      return res.status(400).json({ error: 'Format harga paket tidak valid (maks 100 karakter).' });
    }
    if (req.body.category !== undefined && (typeof req.body.category !== 'string' || req.body.category.trim().length > 80)) {
      return res.status(400).json({ error: 'Kategori paket tidak valid (maks 80 karakter).' });
    }

    const previousImageUrl = item.imageUrl;
    if (req.file) {
      try {
        uploadedUrl = await processImage(req.file.buffer, req.user.location);
      } catch {
        return res.status(400).json({ error: 'File gambar rusak atau format tidak didukung.' });
      }
    }

    const nextCategory =
      req.body.category !== undefined ? req.body.category.trim() || 'Paket Lainnya' : item.category || 'Paket Lainnya';

    await item.update({
      name: req.body.name !== undefined ? req.body.name.trim() : item.name,
      category: nextCategory,
      price: req.body.price !== undefined ? req.body.price.trim() : item.price,
      description: req.body.description !== undefined ? req.body.description.trim() : item.description,
      included: parseIncluded(req.body.included, item.included || []),
      imageUrl: uploadedUrl || previousImageUrl,
    });

    if (uploadedUrl && previousImageUrl && previousImageUrl !== uploadedUrl) {
      safeDeleteUpload(previousImageUrl, 'packages');
    }

    revalidateFrontend(['packages']);
    res.json(item);
  } catch (error) {
    if (uploadedUrl) safeDeleteUpload(uploadedUrl, 'packages');
    console.error(error);
    res.status(500).json({ error: 'Failed to update package' });
  }
});

router.delete('/:id', authenticateJWT, async (req, res) => {
  try {
    if (!isPositiveIntId(req.params.id)) return res.status(400).json({ error: 'ID paket tidak valid' });
    const item = await db.Package.findByPk(req.params.id);
    if (!item || item.location !== req.user.location) return res.status(404).json({ error: 'Package not found' });
    const previousImageUrl = item.imageUrl;
    await item.destroy();
    if (previousImageUrl) safeDeleteUpload(previousImageUrl, 'packages');
    revalidateFrontend(['packages']);
    res.json({ message: 'Package deleted successfully' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to delete package' });
  }
});

module.exports = router;
