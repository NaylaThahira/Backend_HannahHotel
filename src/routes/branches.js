const express = require('express');
const multer = require('multer');
const sharp = require('sharp');
const path = require('path');
const fs = require('fs/promises');
const db = require('../models');
const { authenticateJWT } = require('../middlewares/auth');
const { revalidateFrontend } = require('../services/revalidate');
const {
  SHARP_MAX_INPUT_PIXELS,
  isAllowedRasterImageFile,
  generateUploadFilename,
  safeDeleteUpload,
} = require('../utils/security');

const router = express.Router();
const locations = ['padang', 'painan'];
const key = (location) => `branch_info_${location}`;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) =>
    isAllowedRasterImageFile(file) ? cb(null, true) : cb(new Error('Format gambar tidak valid')),
});

async function buildDefaultBranch(location) {
  const isPadang = location === 'padang';
  const label = isPadang ? 'Padang' : 'Painan';
  const brandTitle = isPadang ? "Hannah Guest House Syari'ah" : "Hannah Hotel Syari'ah Painan";
  const room = await db.Room.findOne({
    where: { location },
    order: [['id', 'ASC']],
    attributes: ['imageUrl'],
  });
  return {
    id: location,
    title: brandTitle,
    imageUrl: room?.imageUrl || '',
    description: `Nikmati kenyamanan menginap di ${brandTitle}. Temukan pilihan kamar yang sesuai untuk Anda.`,
    location: label,
  };
}

function safeParseBranch(raw, fallback) {
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { ...fallback, ...parsed, id: fallback.id };
    }
  } catch {}
  return fallback;
}

async function getBranch(location) {
  const fallback = await buildDefaultBranch(location);
  const setting = await db.Setting.findOne({
    where: { key: key(location) },
    attributes: ['key', 'value'],
  });
  if (setting?.value) return safeParseBranch(setting.value, fallback);
  return fallback;
}

async function getAllBranches() {
  const settings = await db.Setting.findAll({
    where: { key: locations.map(key) },
    attributes: ['key', 'value'],
  });
  const byKey = new Map(settings.map((s) => [s.key, s.value]));
  return Promise.all(
    locations.map(async (location) => {
      const fallback = await buildDefaultBranch(location);
      const raw = byKey.get(key(location));
      if (raw) return safeParseBranch(raw, fallback);
      return fallback;
    })
  );
}

router.get('/', async (req, res) => {
  try {
    res.json(await getAllBranches());
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Gagal mengambil informasi cabang' });
  }
});

router.put(
  '/:location',
  authenticateJWT,
  (req, res, next) => {
    if (!locations.includes(req.params.location)) return res.status(404).json({ error: 'Cabang tidak ditemukan' });
    if (req.params.location !== req.user.location) return res.status(403).json({ error: 'Anda hanya dapat mengubah cabang sendiri' });
    upload.single('image')(req, res, (error) => {
      if (error) return res.status(400).json({ error: 'Gambar harus JPG, PNG, atau WEBP maksimal 5 MB' });
      if (req.is('multipart/form-data') && !req.file && req.body.image !== undefined) {
        return res.status(400).json({ error: 'Format gambar tidak valid' });
      }
      next();
    });
  },
  async (req, res) => {
    let uploadedPath;
    try {
      const { title, description, location } = req.body;
      if (
        ![title, description, location].every((value) => typeof value === 'string' && value.trim()) ||
        title.length > 150 ||
        description.length > 3000 ||
        location.length > 500
      ) {
        return res.status(400).json({ error: 'Judul, deskripsi, dan lokasi wajib diisi (maksimal 150, 3000, dan 500 karakter)' });
      }
      const branch = await getBranch(req.user.location);
      const previousImageUrl = branch.imageUrl;

      if (req.file) {
        const filename = generateUploadFilename(`branch-${req.user.location}`, 'webp');
        const directory = path.join(__dirname, '../../public/uploads/branches');
        await fs.mkdir(directory, { recursive: true });
        uploadedPath = path.join(directory, filename);
        try {
          await sharp(req.file.buffer, { limitInputPixels: SHARP_MAX_INPUT_PIXELS })
            .rotate()
            .resize(1600, 1000, { fit: 'cover', withoutEnlargement: true })
            .webp({ quality: 85 })
            .toFile(uploadedPath);
        } catch {
          await fs.unlink(uploadedPath).catch(() => {});
          return res.status(400).json({ error: 'File gambar rusak atau format tidak didukung.' });
        }
        branch.imageUrl = `/uploads/branches/${filename}`;
      }

      Object.assign(branch, { title: title.trim(), description: description.trim(), location: location.trim() });
      await db.sequelize.transaction(async (transaction) => {
        const [setting, created] = await db.Setting.findOrCreate({
          where: { key: key(req.user.location) },
          defaults: { value: JSON.stringify(branch) },
          transaction,
        });
        if (!created) {
          await setting.update({ value: JSON.stringify(branch) }, { transaction });
        }
      });

      // Clean up previous branch upload after DB commit (only own-branch dynamic uploads)
      if (
        req.file &&
        previousImageUrl &&
        previousImageUrl !== branch.imageUrl &&
        previousImageUrl.startsWith(`/uploads/branches/branch-${req.user.location}-`)
      ) {
        safeDeleteUpload(previousImageUrl, 'branches');
      }

      revalidateFrontend(['branches', 'settings']);
      res.json(branch);
    } catch (error) {
      if (uploadedPath) await fs.unlink(uploadedPath).catch(() => {});
      console.error(error);
      res.status(500).json({ error: 'Gagal menyimpan informasi cabang' });
    }
  }
);

module.exports = router;
