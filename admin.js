const path = require('path');
const express = require('express');
const bcrypt = require('bcryptjs');
const ExcelJS = require('exceljs');
const sharp = require('sharp');
const rateLimit = require('express-rate-limit');
const db = require('../db');
const { getPassPng, publicBaseUrl } = require('../pass');

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Try again in 15 minutes.' },
});

const requireAdmin = (req, res, next) => {
  if (req.session && req.session.admin) return next();
  return res.status(401).json({ error: 'Please log in to continue.' });
};

const safeCell = (v) => (typeof v === 'string' && /^[=@\-]/.test(v) ? `'${v}` : v);

router.get('/me', (req, res) => {
  res.json({ authenticated: Boolean(req.session && req.session.admin) });
});

router.post('/login', loginLimiter, (req, res) => {
  const hash = process.env.ADMIN_PASSWORD_HASH;
  if (!hash) return res.status(503).json({ error: 'Admin login is not configured on the server.' });

  const username = String(req.body.username ?? '').trim();
  const password = String(req.body.password ?? '');
  const expectedUser = process.env.ADMIN_USERNAME || 'admin';

  const passwordOk = bcrypt.compareSync(password, hash);
  if (!passwordOk || username !== expectedUser) {
    return res.status(401).json({ error: 'Incorrect username or password.' });
  }

  // Regenerate the session ID on login to prevent session fixation.
  req.session.regenerate((err) => {
    if (err) return res.status(500).json({ error: 'Login failed. Please try again.' });
    req.session.admin = { username, at: Date.now() };
    console.log(`[audit] admin login: ${username} at ${new Date().toISOString()}`);
    res.json({ ok: true, username });
  });
});

router.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('pw.sid');
    res.json({ ok: true });
  });
});

router.get('/stats', requireAdmin, (req, res) => {
  res.json(db.stats());
});

router.get('/registrations', requireAdmin, (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
  const q = String(req.query.q ?? '').slice(0, 80);
  const { rows, total } = db.searchRegistrations({ q, limit, offset: (page - 1) * limit });
  res.json({ rows, total, page, pages: Math.max(1, Math.ceil(total / limit)) });
});

// Lookup by serial (?serial=PW-0001) or by token from a QR code (?token=...).
router.get('/lookup', requireAdmin, (req, res) => {
  let reg = null;
  if (req.query.token) reg = db.findByToken(String(req.query.token));
  else if (req.query.serial) reg = db.findBySerial(String(req.query.serial).trim().toUpperCase());
  if (!reg) return res.status(404).json({ error: 'No registration matches this code.' });
  res.json(reg);
});

router.get('/registrations/:id', requireAdmin, (req, res) => {
  const reg = db.findById(Number(req.params.id));
  if (!reg) return res.status(404).json({ error: 'Registration not found.' });
  res.json(reg);
});

router.patch('/registrations/:id/status', requireAdmin, (req, res) => {
  const status = req.body.status;
  if (!['active', 'revoked'].includes(status)) return res.status(400).json({ error: 'Invalid status.' });
  const reg = db.findById(Number(req.params.id));
  if (!reg) return res.status(404).json({ error: 'Registration not found.' });
  db.setStatus(reg.id, status);
  console.log(`[audit] ${req.session.admin.username} set ${reg.serial} to ${status} at ${new Date().toISOString()}`);
  res.json({ ...db.findById(reg.id) });
});

router.get('/registrations/:id/photo', requireAdmin, (req, res) => {
  const reg = db.findById(Number(req.params.id));
  if (!reg) return res.status(404).json({ error: 'Registration not found.' });
  res.set('Cache-Control', 'private, no-store');
  res.type('jpeg');
  res.sendFile(path.join(db.PHOTO_DIR, reg.photo_file));
});

// Serves the pass for viewing or reprinting. Add ?download=1 to force a file download,
// and ?format=jpg for a JPEG version.
router.get('/registrations/:id/pass', requireAdmin, async (req, res, next) => {
  try {
    const reg = db.findById(Number(req.params.id));
    if (!reg) return res.status(404).json({ error: 'Registration not found.' });

    const png = await getPassPng(reg, publicBaseUrl(req));
    const isJpg = req.query.format === 'jpg';
    const body = isJpg ? await sharp(png).jpeg({ quality: 95 }).toBuffer() : png;
    const ext = isJpg ? 'jpg' : 'png';

    res.type(isJpg ? 'image/jpeg' : 'image/png');
    const disposition = req.query.download ? 'attachment' : 'inline';
    res.set('Content-Disposition', `${disposition}; filename="${reg.serial}.${ext}"`);
    res.set('Cache-Control', 'private, no-store');
    res.send(body);
  } catch (err) {
    next(err);
  }
});

router.get('/export.xlsx', requireAdmin, async (req, res, next) => {
  try {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'PUNJAB WASAIB Registration';
    wb.created = new Date();
    const ws = wb.addWorksheet('Registrations', { views: [{ state: 'frozen', ySplit: 1 }] });

    ws.columns = [
      { header: 'Serial', key: 'serial', width: 12 },
      { header: 'Full name', key: 'full_name', width: 28 },
      { header: 'Mobile', key: 'mobile', width: 18 },
      { header: 'City / Village', key: 'city', width: 22 },
      { header: 'Status', key: 'status', width: 12 },
      { header: 'Registered (UTC)', key: 'created_at', width: 22 },
    ];
    const header = ws.getRow(1);
    header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B5D3B' } };

    for (const r of db.exportAll()) {
      ws.addRow(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, safeCell(v)])));
    }

    const stamp = new Date().toISOString().slice(0, 10);
    res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.set('Content-Disposition', `attachment; filename="punjab-wasaib-registrations-${stamp}.xlsx"`);
    await wb.xlsx.write(res);
    res.end();
  } catch (err) {
    next(err);
  }
});

module.exports = router;
