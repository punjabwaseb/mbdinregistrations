# PUNJAB WASAIB – LOHRI MELA · Registration & Pass System

Public registration, automatic 3.5 × 2 inch pass generation with a unique serial number and QR code,
QR verification pages, and a password-protected admin dashboard.

**Stack:** Node.js 18.17+ (20 LTS recommended), Express, SQLite (better-sqlite3), Sharp (pass rendering), QRCode, ExcelJS.

## Features

- Public form: full name, mobile, city/village, photograph, consent.
- Sequential serial numbers (PW-0001, PW-0002 …), assigned in a database transaction so they never repeat.
- Unique, unguessable verification token per person, encoded in the QR code.
- Pass PNG (2100 × 1200 px, 600 dpi, 3.5 × 2 in) and JPG, with download, share (Web Share API) and WhatsApp share.
- Pass shows only: logo, photo, serial number, QR code.
- Public verify page (`/verify/<token>`): serial, name, photo, status. Mobile and city are never shown publicly.
- Admin dashboard: totals, search by name / phone / serial / city, paginated list, record details,
  Excel export, download and print or reprint of passes, revoke or reactivate a pass,
  QR scanning (camera where supported) and manual verification.
- Security: bcrypt admin password, HTTP-only strict-SameSite sessions stored in SQLite, login and registration
  rate limiting, Helmet security headers, photo validation and re-encoding (strips EXIF/GPS),
  parameterised SQL, Excel formula-injection protection, audit log lines for admin actions.

## Setup

```bash
npm install
cp .env.example .env
```

1. Edit `.env`. Set `SESSION_SECRET` to 48+ random characters:
   `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`
2. Create the admin password hash (12+ characters):
   `npm run hash-password -- "your-strong-password"`
   Paste the output into `ADMIN_PASSWORD_HASH='…'` in `.env`, and set `ADMIN_USERNAME`.
3. Set `PUBLIC_BASE_URL` to your public address, for example `https://wasaib.example.pk`. It is embedded in every QR code.
4. Start the server:
   - Development: `npm run dev`
   - Production: `NODE_ENV=production npm start`

Open `http://localhost:3000` for registration and `http://localhost:3000/admin` for the admin panel.

## Deployment checklist

- Serve over HTTPS (for example an Nginx or Caddy reverse proxy). Secure cookies and camera scanning require HTTPS.
  Set `TRUST_PROXY=1` when running behind a proxy.
- Set `NODE_ENV=production` and a real `PUBLIC_BASE_URL`. Pass PNGs are cached, so if you change the domain
  after people have registered, delete `data/passes/` so they regenerate with the new QR links.
- Back up the `data/` folder regularly. It holds `registrations.db` (records and sessions) and `photos/`.
  Run `sqlite3 data/registrations.db ".backup backup.db"` for a consistent backup while the server runs.
- Keep `.env` out of version control. Use PM2 or systemd to keep the server running.
- Print at 600 dpi. For professional printing, ask the print shop to trim to 3.5 × 2 in.

## Data protection notes

- Photos and personal data are stored on your server only. Nothing is sent to third parties.
- Mobile numbers are visible only in the admin panel and the Excel export.
- Get consent before publishing any list of attendees. The form has a consent checkbox, but check your legal
  obligations under Pakistan's data protection rules or whatever law applies to your event.
- Consider a retention policy and a way for people to request removal of their data.

## Project layout

```
server.js                 App setup, security headers, sessions, routing
src/db.js                 SQLite schema, serial generation, queries, session store
src/validators.js         Name, city and Pakistani/international mobile validation
src/pass.js               Renders the pass card (logo, photo, serial, QR) with Sharp
src/routes/public.js      Registration, pass download, public verification
src/routes/admin.js       Admin login, dashboard API, Excel export, status changes
public/                   Registration, verification and admin pages (HTML/CSS/JS)
public/assets/logo.png    Official logo, used unmodified
scripts/hash-password.js  Generates the admin password hash
data/                     Created at runtime: database, photos, cached passes
```
