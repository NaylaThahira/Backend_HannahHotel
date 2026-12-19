const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const sharp = require('sharp');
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

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) =>
    isAllowedRasterImageFile(file) ? cb(null, true) : cb(new Error('Only image files are allowed!')),
});

// GET all gallery images (supports optional ?location=padang|painan and ?limit=1..100)
router.get('/', async (req, res) => {
  try {
    const location = req.query.location;
    if (location && !['padang', 'painan'].includes(location)) {
      return res.status(400).json({ error: 'Lokasi tidak valid' });
    }
    let limit;
    if (req.query.limit !== undefined && req.query.limit !== '') {
      if (!isPositiveIntId(req.query.limit)) {
        return res.status(400).json({ error: 'Parameter limit harus berupa bilangan bulat positif' });
      }
      limit = Math.min(Number(req.query.limit), 100);
    }
    const images = await db.Gallery.findAll({
      where: location ? { location } : {},
      attributes: ['id', 'title', 'imageUrl', 'location', 'createdAt'],
      order: [['createdAt', 'DESC']],
      ...(limit ? { limit } : {}),
    });
    res.json(images);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch gallery images' });
  }
});

router.get('/manage', authenticateJWT, async (req, res) => {
  try {
    const images = await db.Gallery.findAll({
      where: { location: req.user.location },
      attributes: ['id', 'title', 'imageUrl', 'location', 'createdAt'],
      order: [['createdAt', 'DESC']],
    });
    res.json(images);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Gagal mengambil data galeri cabang' });
  }
});

const processImage = async (buffer, location) => {
  const uploadPath = path.join(__dirname, '../../public/uploads/galleries');
  if (!fs.existsSync(uploadPath)) {
    fs.mkdirSync(uploadPath, { recursive: true });
  }

  const filename = generateUploadFilename(`gallery-${location}`, 'webp');
  const filePath = path.join(uploadPath, filename);

  await sharp(buffer, { limitInputPixels: SHARP_MAX_INPUT_PIXELS })
    .rotate()
    .resize(1920, null, { withoutEnlargement: true })
    .webp({ quality: 80 })
    .toFile(filePath);

  return '/uploads/galleries/' + filename;
};

router.post('/', authenticateJWT, upload.single('image'), async (req, res) => {
  let imageUrl = '';
  try {
    if (req.body.location && req.body.location !== req.user.location) {
      return res.status(403).json({ error: 'Anda hanya dapat mengelola cabang sendiri' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'Image file is required' });
    }

    const { title } = req.body;
    if (title !== undefined && (typeof title !== 'string' || title.length > 200)) {
      return res.status(400).json({ error: 'Judul foto maksimal 200 karakter' });
    }

    try {
      imageUrl = await processImage(req.file.buffer, req.user.location);
    } catch {
      return res.status(400).json({ error: 'File gambar rusak atau format tidak didukung.' });
    }

    const newImage = await db.Gallery.create({
      location: req.user.location,
      title: typeof title === 'string' ? title.trim() : '',
      imageUrl,
    });

    revalidateFrontend(['galleries', `galleries-${req.user.location}`]);
    res.status(201).json(newImage);
  } catch (error) {
    if (imageUrl) safeDeleteUpload(imageUrl, 'galleries');
    console.error(error);
    res.status(500).json({ error: 'Failed to upload gallery image' });
  }
});

router.delete('/:id', authenticateJWT, async (req, res) => {
  try {
    if (!isPositiveIntId(req.params.id)) {
      return res.status(400).json({ error: 'ID galeri tidak valid' });
    }
    const image = await db.Gallery.findByPk(req.params.id);
    if (!image || image.location !== req.user.location) {
      return res.status(404).json({ error: 'Image not found' });
    }

    const previousImageUrl = image.imageUrl;
    await image.destroy();
    if (previousImageUrl) safeDeleteUpload(previousImageUrl, 'galleries');
    revalidateFrontend(['galleries', `galleries-${req.user.location}`]);
    res.json({ message: 'Image deleted successfully' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to delete gallery image' });
  }
});

module.exports = router;
