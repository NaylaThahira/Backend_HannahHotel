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
  isSafeUploadUrl,
  isAllowedRasterImageFile,
  generateUploadFilename,
  safeDeleteUpload,
} = require('../utils/security');

const storage = multer.memoryStorage();

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (isAllowedRasterImageFile(file)) return cb(null, true);
    cb(new Error('Only image files are allowed!'));
  },
});

// GET all rooms (listing attributes only)
router.get('/', async (req, res) => {
  try {
    const location = req.query.location || (req.adminLocation === 'padang' ? 'padang' : undefined);
    if (location && !['padang', 'painan'].includes(location)) return res.status(400).json({ error: 'Lokasi tidak valid' });
    if (req.adminLocation === 'padang' && location !== 'padang') return res.status(403).json({ error: 'Akses lokasi ditolak' });
    const rooms = await db.Room.findAll({
      where: location ? { location } : {},
      attributes: ['id', 'name', 'location', 'price', 'description', 'imageUrl', 'facilities', 'isFeatured'],
      order: [['id', 'ASC']],
    });
    res.json(rooms);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch rooms' });
  }
});

// GET room count
router.get('/count', async (req, res) => {
  try {
    const location = req.query.location || (req.adminLocation === 'padang' ? 'padang' : undefined);
    if (location && !['padang', 'painan'].includes(location)) return res.status(400).json({ error: 'Lokasi tidak valid' });
    if (req.adminLocation === 'padang' && location !== 'padang') return res.status(403).json({ error: 'Akses lokasi ditolak' });
    const count = await db.Room.count({
      where: location ? { location } : {},
    });
    res.json({ count });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to count rooms' });
  }
});

router.get('/manage', authenticateJWT, async (req, res) => {
  try {
    res.json(await db.Room.findAll({ where: { location: req.user.location }, order: [['id', 'ASC']] }));
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Gagal mengambil kamar' });
  }
});

// GET single room
router.get('/:id', async (req, res) => {
  try {
    if (!isPositiveIntId(req.params.id)) return res.status(400).json({ error: 'ID kamar tidak valid' });
    const room = await db.Room.findByPk(req.params.id);
    if (!room || (req.user && room.location !== req.user.location) || (req.adminLocation === 'padang' && room.location !== 'padang')) {
      return res.status(404).json({ error: 'Room not found' });
    }
    res.json(room);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch room' });
  }
});

const processImage = async (buffer, location) => {
  const uploadPath = path.join(__dirname, '../../public/uploads/rooms');
  if (!fs.existsSync(uploadPath)) {
    fs.mkdirSync(uploadPath, { recursive: true });
  }

  const filename = generateUploadFilename(`room-${location}`, 'webp');
  const filePath = path.join(uploadPath, filename);

  await sharp(buffer, { limitInputPixels: SHARP_MAX_INPUT_PIXELS })
    .rotate()
    .resize(1920, null, { withoutEnlargement: true })
    .webp({ quality: 80 })
    .toFile(filePath);

  return '/uploads/rooms/' + filename;
};

const parseFacilitiesArray = (raw, fallback = []) => {
  if (raw === undefined) return fallback;
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!Array.isArray(parsed)) return fallback;
    return parsed
      .filter((item) => typeof item === 'string' && item.trim())
      .map((item) => item.trim().slice(0, 120))
      .slice(0, 50);
  } catch {
    return fallback;
  }
};

const normalizeDetailImageUrls = (input, allowedExistingUrls = []) => {
  const allowedSet = new Set(
    (Array.isArray(allowedExistingUrls) ? allowedExistingUrls : []).filter((u) => isSafeUploadUrl(u, 'rooms'))
  );
  let candidates = [];
  if (Array.isArray(input)) {
    candidates = input;
  } else if (typeof input === 'string') {
    try {
      const parsed = JSON.parse(input);
      if (Array.isArray(parsed)) candidates = parsed;
    } catch {
      return [];
    }
  }
  return candidates
    .filter((u) => typeof u === 'string' && isSafeUploadUrl(u, 'rooms') && allowedSet.has(u))
    .slice(0, 4);
};

// POST new room
router.post('/', authenticateJWT, upload.fields([
  { name: 'image', maxCount: 1 },
  { name: 'detailImages', maxCount: 4 },
]), async (req, res) => {
  const newlyUploaded = [];
  try {
    const { name, price, description, isFeatured, facilities } = req.body;
    if (typeof name !== 'string' || !name.trim() || name.length > 200 || typeof description !== 'string' || !description.trim() || description.length > 5000) {
      return res.status(400).json({ error: 'Nama (maks 200 karakter) dan deskripsi (maks 5000 karakter) wajib diisi.' });
    }
    if (price !== undefined && (typeof price !== 'string' || price.length > 100)) {
      return res.status(400).json({ error: 'Format harga tidak valid.' });
    }

    const wantFeatured = isFeatured === 'true' || isFeatured === true;
    let imageUrl = '';
    let parsedDetailImageUrls = [];

    try {
      if (req.files?.image?.[0]) {
        imageUrl = await processImage(req.files.image[0].buffer, req.user.location);
        newlyUploaded.push(imageUrl);
      }
      if (req.files?.detailImages?.length) {
        for (const file of req.files.detailImages.slice(0, 4)) {
          const url = await processImage(file.buffer, req.user.location);
          newlyUploaded.push(url);
          parsedDetailImageUrls.push(url);
        }
      }
    } catch {
      for (const u of newlyUploaded) safeDeleteUpload(u, 'rooms');
      return res.status(400).json({ error: 'File gambar rusak atau format tidak didukung.' });
    }

    const parsedFacilities = parseFacilitiesArray(facilities, []);

    const newRoom = await db.sequelize.transaction(async (transaction) => {
      if (wantFeatured) {
        // Lock existing branch featured rows to prevent TOCTOU race condition exceeding cap of 2
        const featuredRows = await db.Room.findAll({
          where: { location: req.user.location, isFeatured: true },
          attributes: ['id'],
          lock: transaction.LOCK.UPDATE,
          transaction,
        });
        if (featuredRows.length >= 2) {
          const err = new Error('Maksimal 2 kamar pilihan per lokasi.');
          err.statusCode = 400;
          throw err;
        }
      }

      const roomPayload = {
        location: req.user.location,
        createdByAdminId: req.user.id,
        name: name.trim(),
        price: typeof price === 'string' ? price.trim() : '',
        description: description.trim(),
        imageUrl,
        isFeatured: wantFeatured,
        facilities: parsedFacilities,
      };
      if (db.Room.rawAttributes && db.Room.rawAttributes.detailImageUrls) {
        roomPayload.detailImageUrls = parsedDetailImageUrls;
      }
      return db.Room.create(roomPayload, { transaction });
    });

    revalidateFrontend(['rooms', 'branches']);
    res.status(201).json(newRoom);
  } catch (error) {
    for (const u of newlyUploaded) safeDeleteUpload(u, 'rooms');
    if (error.statusCode === 400) {
      return res.status(400).json({ error: error.message });
    }
    console.error(error);
    res.status(500).json({ error: 'Failed to create room' });
  }
});

// PUT update room
router.put('/:id', authenticateJWT, upload.fields([
  { name: 'image', maxCount: 1 },
  { name: 'detailImages', maxCount: 4 },
]), async (req, res) => {
  const newlyUploaded = [];
  try {
    if (!isPositiveIntId(req.params.id)) return res.status(400).json({ error: 'ID kamar tidak valid' });

    const { name, price, description, isFeatured, facilities, detailImageUrls } = req.body;
    if (name !== undefined && (typeof name !== 'string' || !name.trim() || name.length > 200)) {
      return res.status(400).json({ error: 'Nama kamar tidak valid (maks 200 karakter).' });
    }
    if (description !== undefined && (typeof description !== 'string' || !description.trim() || description.length > 5000)) {
      return res.status(400).json({ error: 'Deskripsi kamar tidak valid (maks 5000 karakter).' });
    }
    if (price !== undefined && (typeof price !== 'string' || price.length > 100)) {
      return res.status(400).json({ error: 'Format harga tidak valid.' });
    }

    const existingCheck = await db.Room.findByPk(req.params.id);
    if (!existingCheck || existingCheck.location !== req.user.location) {
      return res.status(404).json({ error: 'Room not found' });
    }

    let uploadedMainUrl = null;
    let uploadedDetailImages = [];
    try {
      if (req.files?.image?.[0]) {
        uploadedMainUrl = await processImage(req.files.image[0].buffer, req.user.location);
        newlyUploaded.push(uploadedMainUrl);
      }
      if (req.files?.detailImages?.length) {
        for (const file of req.files.detailImages.slice(0, 4)) {
          const url = await processImage(file.buffer, req.user.location);
          newlyUploaded.push(url);
          uploadedDetailImages.push(url);
        }
      }
    } catch {
      for (const u of newlyUploaded) safeDeleteUpload(u, 'rooms');
      return res.status(400).json({ error: 'File gambar rusak atau format tidak didukung.' });
    }

    const filesToDeleteAfterCommit = [];
    const updatedRoom = await db.sequelize.transaction(async (transaction) => {
      const room = await db.Room.findByPk(req.params.id, { lock: transaction.LOCK.UPDATE, transaction });
      if (!room || room.location !== req.user.location) {
        const err = new Error('Room not found');
        err.statusCode = 404;
        throw err;
      }

      const tryingToFeature = isFeatured === 'true' || isFeatured === true;
      if (tryingToFeature && !room.isFeatured) {
        const featuredRows = await db.Room.findAll({
          where: { isFeatured: true, location: req.user.location },
          attributes: ['id'],
          lock: transaction.LOCK.UPDATE,
          transaction,
        });
        if (featuredRows.length >= 2) {
          const err = new Error('Maximum 2 featured rooms allowed.');
          err.statusCode = 400;
          throw err;
        }
      }

      const imageUrl = uploadedMainUrl || room.imageUrl;
      if (uploadedMainUrl && room.imageUrl && room.imageUrl !== uploadedMainUrl) {
        filesToDeleteAfterCommit.push(room.imageUrl);
      }

      const existingDetailUrls = Array.isArray(room.detailImageUrls) ? room.detailImageUrls : [];
      let parsedDetailImageUrls = existingDetailUrls;
      if (uploadedDetailImages.length > 0) {
        const retainedUrls = detailImageUrls !== undefined
          ? normalizeDetailImageUrls(detailImageUrls, existingDetailUrls)
          : [];
        parsedDetailImageUrls = [...retainedUrls, ...uploadedDetailImages].slice(0, 4);
      } else if (detailImageUrls !== undefined) {
        parsedDetailImageUrls = normalizeDetailImageUrls(detailImageUrls, existingDetailUrls);
      }

      const nextDetailSet = new Set(parsedDetailImageUrls);
      for (const oldUrl of existingDetailUrls) {
        if (!nextDetailSet.has(oldUrl)) {
          filesToDeleteAfterCommit.push(oldUrl);
        }
      }

      const roomPayload = {
        name: name !== undefined ? name.trim() : room.name,
        price: price !== undefined ? price.trim() : room.price,
        description: description !== undefined ? description.trim() : room.description,
        imageUrl,
        isFeatured: isFeatured === undefined ? room.isFeatured : tryingToFeature,
        facilities: parseFacilitiesArray(facilities, room.facilities || []),
      };
      if (db.Room.rawAttributes && db.Room.rawAttributes.detailImageUrls) {
        roomPayload.detailImageUrls = parsedDetailImageUrls;
      }

      await room.update(roomPayload, { transaction });
      return room;
    });

    for (const oldFile of filesToDeleteAfterCommit) {
      safeDeleteUpload(oldFile, 'rooms');
    }

    revalidateFrontend(['rooms', 'branches']);
    res.json(updatedRoom);
  } catch (error) {
    for (const u of newlyUploaded) safeDeleteUpload(u, 'rooms');
    if (error.statusCode === 400 || error.statusCode === 404) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    console.error(error);
    res.status(500).json({ error: 'Failed to update room' });
  }
});

// DELETE room
router.delete('/:id', authenticateJWT, async (req, res) => {
  try {
    if (!isPositiveIntId(req.params.id)) return res.status(400).json({ error: 'ID kamar tidak valid' });
    const room = await db.Room.findByPk(req.params.id);
    if (!room || room.location !== req.user.location) return res.status(404).json({ error: 'Room not found' });

    const imagesToDelete = [
      room.imageUrl,
      ...(Array.isArray(room.detailImageUrls) ? room.detailImageUrls : []),
    ];

    await room.destroy();
    for (const imgUrl of imagesToDelete) {
      safeDeleteUpload(imgUrl, 'rooms');
    }

    revalidateFrontend(['rooms', 'branches']);
    res.json({ message: 'Room deleted successfully' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to delete room' });
  }
});

module.exports = router;
