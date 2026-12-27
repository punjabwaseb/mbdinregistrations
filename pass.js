const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const QRCode = require('qrcode');
const { PASS_DIR, PHOTO_DIR } = require('./db');

const LOGO_PATH = path.join(__dirname, '..', 'public', 'assets', 'logo.png');
const W = 2100, H = 1200;          // 3.5 x 2 in at 600 dpi
const EMERALD = '#0B5D3B', DEEP = '#063D27', GOLD = '#C9A227', SAFFRON = '#E07B24', LABEL = '#B5651D', INK = '#1F2A24';
const SERIF = "Georgia, 'Times New Roman', serif";
const SANS = "Arial, 'Helvetica Neue', sans-serif";
const EVENT_DATE = '22 January 2027 · Friday · 2:30 PM – 9:00 PM';
const EVENT_VENUE = 'Sufi City, Mandi Bahauddin';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Font size that keeps text inside maxW (ratio = approx average character width / font size).
const fitSize = (text, maxW, start, ratio) => Math.max(28, Math.min(start, Math.floor(maxW / (Array.from(text).length * ratio))));

function watermark() {
  let t = '';
  for (let yy = -H; yy < H; yy += 160) {
    for (let xx = -W; xx < W; xx += 900) t += `<text x="${xx}" y="${yy}">OFFICIAL · PUNJAB WASEB · NOT FOR RESALE</text>`;
  }
  return `<g opacity="0.07" fill="${DEEP}" font-family="${SANS}" font-size="44" font-weight="bold" text-anchor="middle" transform="translate(${W / 2} ${H / 2}) rotate(-25.7)">${t}</g>`;
}

function cardSvg(reg) {
  const name = esc(reg.full_name);
  const mobile = esc(reg.mobile);
  const city = esc(reg.city);
  const serial = esc(reg.serial);
  const nameSize = fitSize(reg.full_name, 1000, 84, 0.55);
  const citySize = fitSize(reg.city, 1000, 60, 0.6);
  const mobileSize = fitSize(reg.mobile, 1000, 64, 0.6);
  const label = (text, x, y) => `<text x="${x}" y="${y}" font-family="${SANS}" font-weight="bold" font-size="32" fill="${LABEL}">${text}</text>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#FFFDF6"/><stop offset="1" stop-color="#F2E9CF"/>
    </linearGradient>
    <pattern id="dia" width="80" height="80" patternUnits="userSpaceOnUse">
      <path d="M40 0 L80 40 L40 80 L0 40 Z" fill="none" stroke="${EMERALD}" stroke-opacity="0.07" stroke-width="3"/>
    </pattern>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#bg)"/>
  <rect width="${W}" height="${H}" fill="url(#dia)"/>
  ${watermark()}
  <rect x="0" y="0" width="${W}" height="44" fill="${DEEP}"/>
  <rect x="0" y="${H - 44}" width="${W}" height="44" fill="${DEEP}"/>
  <rect x="0" y="44" width="${W}" height="12" fill="${SAFFRON}"/>
  <rect x="0" y="${H - 56}" width="${W}" height="12" fill="${SAFFRON}"/>
  <rect x="36" y="88" width="${W - 72}" height="${H - 176}" rx="32" fill="none" stroke="${GOLD}" stroke-width="6"/>
  <rect x="60" y="112" width="${W - 120}" height="${H - 224}" rx="20" fill="none" stroke="${EMERALD}" stroke-opacity="0.35" stroke-width="3"/>

  <text x="1050" y="200" text-anchor="middle" font-family="${SERIF}" font-weight="bold" font-size="104" fill="${DEEP}">PUNJAB WASEB</text>
  <text x="1050" y="280" text-anchor="middle" font-family="${SANS}" font-weight="bold" font-size="58" fill="${SAFFRON}">LOHRI MELA 2027</text>
  <line x1="480" y1="312" x2="1620" y2="312" stroke="${GOLD}" stroke-width="4"/>

  <rect x="556" y="336" width="328" height="408" rx="28" fill="none" stroke="${GOLD}" stroke-width="6"/>

  ${label('NAME', 960, 380)}
  <text x="960" y="462" font-family="${SERIF}" font-weight="bold" font-size="${nameSize}" fill="${DEEP}">${name}</text>
  ${label('MOBILE', 960, 530)}
  <text x="960" y="602" font-family="${SANS}" font-weight="bold" font-size="${mobileSize}" fill="${INK}">${mobile}</text>
  ${label('CITY / VILLAGE', 960, 670)}
  <text x="960" y="742" font-family="${SANS}" font-weight="bold" font-size="${citySize}" fill="${INK}">${city}</text>

  <line x1="110" y1="790" x2="1990" y2="790" stroke="${GOLD}" stroke-width="4"/>
  ${label('DATE &amp; TIME', 110, 826)}
  <text x="110" y="876" font-family="${SANS}" font-weight="bold" font-size="${fitSize(EVENT_DATE, 1460, 50, 0.6)}" fill="${INK}">${esc(EVENT_DATE)}</text>
  ${label('VENUE', 110, 918)}
  <text x="110" y="966" font-family="${SANS}" font-weight="bold" font-size="${fitSize(EVENT_VENUE, 1460, 50, 0.6)}" fill="${INK}">${esc(EVENT_VENUE)}</text>
  ${label('REGISTRATION NO.', 110, 1006)}
  <text x="110" y="1072" font-family="${SERIF}" font-weight="bold" font-size="66" fill="${DEEP}">${serial}</text>

  <rect x="1660" y="800" width="300" height="300" rx="20" fill="#FFFFFF" stroke="${EMERALD}" stroke-width="4"/>
</svg>`;
}

function publicBaseUrl(req) {
  return (process.env.PUBLIC_BASE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
}

async function renderPassPng(reg, verifyUrl) {
  const [logo, photo, qr] = await Promise.all([
    sharp(LOGO_PATH).resize(380, 380, { fit: 'inside' }).png().toBuffer(),
    sharp(path.join(PHOTO_DIR, reg.photo_file))
      .resize(300, 380, { fit: 'cover', position: 'attention' })
      .composite([{
        input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="380"><rect width="300" height="380" rx="20" fill="#fff"/></svg>`),
        blend: 'dest-in',
      }])
      .png()
      .toBuffer(),
    QRCode.toBuffer(verifyUrl, { type: 'png', width: 268, margin: 0, errorCorrectionLevel: 'M', color: { dark: DEEP, light: '#FFFFFF' } }),
  ]);

  return sharp(Buffer.from(cardSvg(reg)))
    .composite([
      { input: logo, left: 110, top: 340 },
      { input: photo, left: 570, top: 350 },
      { input: qr, left: 1676, top: 816 },
    ])
    .withMetadata({ density: 600 })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

// Passes are rendered once and cached. Delete data/passes/ after changing PUBLIC_BASE_URL.
async function getPassPng(reg, baseUrl) {
  const file = path.join(PASS_DIR, `${reg.token}.png`);
  if (fs.existsSync(file)) return fs.promises.readFile(file);
  const png = await renderPassPng(reg, `${baseUrl}/verify/${reg.token}`);
  await fs.promises.writeFile(file, png);
  return png;
}

module.exports = { getPassPng, renderPassPng, publicBaseUrl };
