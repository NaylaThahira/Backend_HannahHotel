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
  safeDeleteUpload,
} = require('../utils/security');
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
  const uploadPath = path.join(__dirname, '../../public/uploads/facilities');
  if (!fs.existsSync(uploadPath)) fs.mkdirSync(uploadPath, { recursive: true });
  const filename = generateUploadFilename(`facility-${location}`, 'webp');
  await sharp(buffer, { limitInputPixels: SHARP_MAX_INPUT_PIXELS })
    .rotate()
    .resize(1920, null, { withoutEnlargement: true })
    .webp({ quality: 80 })
    .toFile(path.join(uploadPath, filename));
  return `/uploads/facilities/${filename}`;
}

function parseFacilities(value, fallback = []) {
  if (value === undefined) return fallback;
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value;
    if (!Array.isArray(parsed)) return fallback;
    return parsed
      .filter((item) => typeof item === 'string' && item.trim())
      .map((s) => s.trim().slice(0, 150))
      .slice(0, 50);
  } catch {
    return fallback;
  }
}

router.get('/', async (req, res) => {
  try {
    const location = req.query.location;
    if (location && !['padang', 'painan'].includes(location)) return res.status(400).json({ error: 'Lokasi tidak valid' });
    const facilities = await db.Facility.findAll({
      where: location ? { location } : {},
      attributes: ['id', 'name', 'location', 'description', 'icon', 'imageUrl', 'facilities'],
      order: [['id', 'ASC']],
    });
    res.json(facilities);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch facilities' });
  }
});

router.get('/manage', authenticateJWT, async (req, res) => {
  try {
    res.json(await db.Facility.findAll({ where: { location: req.user.location }, order: [['id', 'ASC']] }));
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Gagal mengambil data cabang' });
  }
});

router.get('/:id', async (req, res) => {
  try {
    if (!isPositiveIntId(req.params.id)) return res.status(400).json({ error: 'ID fasilitas tidak valid' });
    const facility = await db.Facility.findByPk(req.params.id);
    if (!facility) return res.status(404).json({ error: 'Facility not found' });
    res.json(facility);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch facility' });
  }
});

router.post('/', authenticateJWT, upload.single('image'), async (req, res) => {
  let uploadedUrl = '';
  try {
    if (req.body.location && req.body.location !== req.user.location) return res.status(403).json({ error: 'Anda hanya dapat mengelola cabang sendiri' });
    const { name, description, icon } = req.body;
    if (typeof name !== 'string' || !name.trim() || name.length > 200 || typeof description !== 'string' || !description.trim() || description.length > 5000) {
      return res.status(400).json({ error: 'Nama (maks 200 karakter) dan deskripsi (maks 5000 karakter) wajib diisi.' });
    }
    if (icon !== undefined && icon !== null && (typeof icon !== 'string' || icon.length > 60)) {
      return res.status(400).json({ error: 'Format ikon tidak valid.' });
    }

    if (req.file) {
      try {
        uploadedUrl = await processImage(req.file.buffer, req.user.location);
      } catch {
        return res.status(400).json({ error: 'File gambar rusak atau format tidak didukung.' });
      }
    }

    const newFacility = await db.Facility.create({
      location: req.user.location,
      name: name.trim(),
      description: description.trim(),
      icon: typeof icon === 'string' && icon.trim() ? icon.trim() : null,
      imageUrl: uploadedUrl,
      facilities: parseFacilities(req.body.facilities),
    });

    revalidateFrontend(['facilities']);
    res.status(201).json(newFacility);
  } catch (error) {
    if (uploadedUrl) safeDeleteUpload(uploadedUrl, 'facilities');
    console.error(error);
    res.status(500).json({ error: 'Failed to create facility' });
  }
});

router.put('/:id', authenticateJWT, upload.single('image'), async (req, res) => {
  let uploadedUrl = '';
  try {
    if (!isPositiveIntId(req.params.id)) return res.status(400).json({ error: 'ID fasilitas tidak valid' });
    if (req.body.location && req.body.location !== req.user.location) return res.status(403).json({ error: 'Anda hanya dapat mengelola cabang sendiri' });
    const facility = await db.Facility.findByPk(req.params.id);
    if (!facility || facility.location !== req.user.location) return res.status(404).json({ error: 'Facility not found' });

    const { name, description, icon } = req.body;
    if (name !== undefined && (typeof name !== 'string' || !name.trim() || name.length > 200)) {
      return res.status(400).json({ error: 'Nama fasilitas tidak valid (maks 200 karakter).' });
    }
    if (description !== undefined && (typeof description !== 'string' || !description.trim() || description.length > 5000)) {
      return res.status(400).json({ error: 'Deskripsi fasilitas tidak valid (maks 5000 karakter).' });
    }
    if (icon !== undefined && icon !== null && (typeof icon !== 'string' || icon.length > 60)) {
      return res.status(400).json({ error: 'Format ikon tidak valid.' });
    }

    const previousImageUrl = facility.imageUrl;
    if (req.file) {
      try {
        uploadedUrl = await processImage(req.file.buffer, req.user.location);
      } catch {
        return res.status(400).json({ error: 'File gambar rusak atau format tidak didukung.' });
      }
    }

    await facility.update({
      name: name !== undefined ? name.trim() : facility.name,
      description: description !== undefined ? description.trim() : facility.description,
      icon: icon === undefined ? facility.icon : (typeof icon === 'string' && icon.trim() ? icon.trim() : null),
      imageUrl: uploadedUrl || previousImageUrl,
      facilities: parseFacilities(req.body.facilities, facility.facilities || []),
    });

    if (uploadedUrl && previousImageUrl && previousImageUrl !== uploadedUrl) {
      safeDeleteUpload(previousImageUrl, 'facilities');
    }

    revalidateFrontend(['facilities']);
    res.json(facility);
  } catch (error) {
    if (uploadedUrl) safeDeleteUpload(uploadedUrl, 'facilities');
    console.error(error);
    res.status(500).json({ error: 'Failed to update facility' });
  }
});

router.delete('/:id', authenticateJWT, async (req, res) => {
  try {
    if (!isPositiveIntId(req.params.id)) return res.status(400).json({ error: 'ID fasilitas tidak valid' });
    const facility = await db.Facility.findByPk(req.params.id);
    if (!facility || facility.location !== req.user.location) return res.status(404).json({ error: 'Facility not found' });

    const previousImageUrl = facility.imageUrl;
    await facility.destroy();
    if (previousImageUrl) safeDeleteUpload(previousImageUrl, 'facilities');
    revalidateFrontend(['facilities']);
    res.json({ message: 'Facility deleted successfully' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to delete facility' });
  }
});

module.exports = router;
