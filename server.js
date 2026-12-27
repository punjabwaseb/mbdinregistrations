require('dotenv').config();
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const compression = require('compression');
const session = require('express-session');
const { SqliteSessionStore } = require('./src/db');
const publicRoutes = require('./src/routes/public');
const adminRoutes = require('./src/routes/admin');

const isProd = process.env.NODE_ENV === 'production';
const secret = process.env.SESSION_SECRET || '';
if (secret.length < 32) {
  if (isProd) throw new Error('SESSION_SECRET must be set to at least 32 random characters in production.');
  console.warn('[warn] SESSION_SECRET is missing or short. Using an insecure development secret.');
}
if (!process.env.ADMIN_PASSWORD_HASH) {
  console.warn('[warn] ADMIN_PASSWORD_HASH is not set. Admin login is disabled until it is.');
}

const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      imgSrc: ["'self'", 'data:', 'blob:'],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'"],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
    },
  },
}));
app.use(compression());
app.use(express.json({ limit: '100kb' }));

app.use(session({
  name: 'pw.sid',
  secret: secret || 'dev-only-insecure-secret',
  store: new SqliteSessionStore(),
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: {
    httpOnly: true,
    sameSite: 'strict',
    secure: isProd,
    maxAge: 8 * 60 * 60 * 1000,
  },
}));

app.use('/api', publicRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

const PUBLIC_DIR = path.join(__dirname, 'public');
app.use(express.static(PUBLIC_DIR, { maxAge: isProd ? '1d' : 0, index: 'index.html' }));
app.get('/verify/:token', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'verify.html')));
app.get('/admin', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'admin.html')));

app.use((err, req, res, next) => {
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Photo must be 5 MB or smaller.' });
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Something went wrong. Please try again.' : err.message });
});

const PORT = Number(process.env.PORT) || 3000;
app.listen(PORT, () => {
  console.log(`PUNJAB WASEB pass system running at http://localhost:${PORT}`);
});
