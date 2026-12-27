const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const multer = require('multer');
const sharp = require('sharp');
const rateLimit = require('express-rate-limit');
const db = require('../db');
const { getPassPng, publicBaseUrl } = require('../pass');
const { cleanText, validateName, validateCity, normalizeMobile } = require('../validators');

const router = express.Router();
const TOKEN_RE = /^[A-Za-z0-9_-]{20,64}$/;
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter(req, file, cb) {
    if (!ALLOWED_TYPES.includes(file.mimetype)) {
      return cb(Object.assign(new Error('Photo must be a JPG, PNG or WEBP image.'), { status: 400 }));
    }
    cb(null, true);
  },
});

const registerLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many registration attempts. Please wait a few minutes and try again.' },
});

const verifyLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down.' },
});

async function processPhoto(buffer) {
  const img = sharp(buffer, { limitInputPixels: 40_000_000 });
  const meta = await img.metadata().catch(() => {
    throw Object.assign(new Error('Could not read that image. Please upload a clear JPG or PNG.'), { status: 400 });
  });
  if (!meta.width || !meta.height || Math.min(meta.width, meta.height) < 300) {
    throw Object.assign(new Error('Photo must be at least 300 x 300 pixels.'), { status: 400 });
  }
  // Output is re-encoded as a fresh JPEG, which also strips EXIF/GPS metadata.
  return img
    .rotate()
    .resize(600, 720, { fit: 'cover', position: 'attention' })
    .jpeg({ quality: 88, mozjpeg: true })
    .toBuffer();
}

router.post('/register', registerLimiter, upload.single('photo'), async (req, res, next) => {
  try {
    const body = req.body || {};
    const full_name = cleanText(body.full_name);
    const city = cleanText(body.city);
    const mobile = normalizeMobile(body.mobile);

    if (!validateName(full_name)) return res.status(400).json({ error: 'Enter your full name using letters only (3 to 80 characters).' });
    if (!validateCity(city)) return res.status(400).json({ error: 'Enter your city or village.' });
    if (!mobile) return res.status(400).json({ error: 'Enter a valid mobile number, for example 03001234567.' });
    if (body.consent !== 'true') return res.status(400).json({ error: 'Please accept the terms to continue.' });
    if (!req.file) return res.status(400).json({ error: 'Please upload your photograph.' });

    if (db.findByMobile(mobile)) {
      return res.status(409).json({ error: 'This mobile number is already registered. Please use the pass you already received.' });
    }

    const jpeg = await processPhoto(req.file.buffer);
    const token = crypto.randomBytes(24).toString('base64url');
    const photo_file = `${token}.jpg`;
    await fs.promises.writeFile(path.join(db.PHOTO_DIR, photo_file), jpeg);

    let id;
    try {
      id = db.createRegistration({ token, full_name, mobile, city, photo_file });
    } catch (err) {
      await fs.promises.unlink(path.join(db.PHOTO_DIR, photo_file)).catch(() => {});
      if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
        return res.status(409).json({ error: 'This mobile number is already registered.' });
      }
      throw err;
    }

    const reg = db.findById(id);
    const baseUrl = publicBaseUrl(req);
    await getPassPng(reg, baseUrl);

    res.status(201).json({
      serial: reg.serial,
      pass_url: `/api/passes/${reg.token}.png`,
      verify_url: `${baseUrl}/verify/${reg.token}`,
      message: 'Registration successful.',
    });
  } catch (err) {
    next(err);
  }
});

router.get('/passes/:file', async (req, res, next) => {
  try {
    const m = /^([A-Za-z0-9_-]{20,64})\.(png|jpg)$/.exec(req.params.file);
    const reg = m && db.findByToken(m[1]);
    if (!reg) return res.status(404).json({ error: 'Pass not found.' });
    if (reg.status !== 'active') return res.status(403).json({ error: 'This pass has been revoked.' });

    const png = await getPassPng(reg, publicBaseUrl(req));
    const isJpg = m[2] === 'jpg';
    const body = isJpg ? await sharp(png).jpeg({ quality: 95 }).toBuffer() : png;

    res.type(isJpg ? 'image/jpeg' : 'image/png');
    res.set('Content-Disposition', `inline; filename="${reg.serial}.${m[2]}"`);
    res.set('Cache-Control', 'private, max-age=300');
    res.send(body);
  } catch (err) {
    next(err);
  }
});

// Public verification. Never returns mobile number or city.
router.get('/verify/:token', verifyLimiter, (req, res) => {
  const reg = TOKEN_RE.test(req.params.token) ? db.findByToken(req.params.token) : null;
  res.set('Cache-Control', 'no-store');
  if (!reg) return res.status(404).json({ valid: false, error: 'Registration not found.' });
  res.json({
    valid: reg.status === 'active',
    status: reg.status,
    serial: reg.serial,
    full_name: reg.full_name,
    registered_on: reg.created_at.slice(0, 10),
    photo_url: `/api/verify/${reg.token}/photo`,
  });
});

router.get('/verify/:token/photo', verifyLimiter, (req, res) => {
  const reg = TOKEN_RE.test(req.params.token) ? db.findByToken(req.params.token) : null;
  if (!reg) return res.status(404).json({ error: 'Not found.' });
  res.set('Cache-Control', 'private, max-age=3600');
  res.type('jpeg');
  res.sendFile(path.join(db.PHOTO_DIR, reg.photo_file));
});

module.exports = router;
