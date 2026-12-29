require('dotenv').config();
const express = require('express');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;

// Persistent storage root.
// On Render, set PERSIST_DIR=/data (matches the mounted disk).
// Locally, this falls back to the project folder so nothing changes for development.
const PERSIST_ROOT = process.env.PERSIST_DIR || __dirname;

const DATA_DIR = path.join(PERSIST_ROOT, 'data');
const VAULT_DIR = path.join(PERSIST_ROOT, 'vault');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(VAULT_DIR)) fs.mkdirSync(VAULT_DIR, { recursive: true });

// First-run seed: if the persistent dir is empty, copy bundled fallback files
// from the repo so master codes / demo codes / access codes aren't lost on a
// fresh Render disk. Only copies files that don't already exist on disk.
(function seedPersistentStorage() {
  if (PERSIST_ROOT === __dirname) return; // local dev — nothing to seed
  const bundledData = path.join(__dirname, 'data');
  const bundledVault = path.join(__dirname, 'vault');
  function copyIfMissing(srcDir, dstDir) {
    if (!fs.existsSync(srcDir)) return;
    for (const file of fs.readdirSync(srcDir)) {
      const src = path.join(srcDir, file);
      const dst = path.join(dstDir, file);
      try {
        if (fs.statSync(src).isFile() && !fs.existsSync(dst)) {
          fs.copyFileSync(src, dst);
          console.log('[seed] copied', file, '->', dstDir);
        }
      } catch (e) { console.warn('[seed] skip', file, e.message); }
    }
  }
  copyIfMissing(bundledData, DATA_DIR);
  copyIfMissing(bundledVault, VAULT_DIR);
})();

const DB_PATH = path.join(DATA_DIR, 'vault.json');
const CODES_PATH = path.join(VAULT_DIR, 'access_codes.json');

function load() {
  if (!fs.existsSync(DB_PATH)) return { keys: [], attempts: [] };
  try { return JSON.parse(fs.readFileSync(DB_PATH, 'utf8')); }
  catch (e) { return { keys: [], attempts: [] }; }
}

function save(data) {
  fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2), 'utf8');
}

function loadCodes() {
  if (!fs.existsSync(CODES_PATH)) return { codes: [] };
  try { return JSON.parse(fs.readFileSync(CODES_PATH, 'utf8')); }
  catch (e) { return { codes: [] }; }
}

function saveCodes(data) {
  fs.writeFileSync(CODES_PATH, JSON.stringify(data, null, 2), 'utf8');
}

// Site settings — currently just the pilot WhatsApp alerts switch.
const SETTINGS_PATH = path.join(VAULT_DIR, 'settings.json');
function loadSettings() {
  if (!fs.existsSync(SETTINGS_PATH)) return { notifyEntries: true };
  try { return { notifyEntries: true, ...JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8')) }; }
  catch (e) { return { notifyEntries: true }; }
}
function saveSettings(d) { fs.writeFileSync(SETTINGS_PATH, JSON.stringify(d, null, 2), 'utf8'); }

// Master codes
const MASTER_PATH = path.join(VAULT_DIR, 'master_codes.json');

function loadMaster() {
  if (!fs.existsSync(MASTER_PATH)) return { codes: [] };
  try { return JSON.parse(fs.readFileSync(MASTER_PATH, 'utf8')); }
  catch (e) { return { codes: [] }; }
}

function saveMaster(data) {
  fs.writeFileSync(MASTER_PATH, JSON.stringify(data, null, 2), 'utf8');
}

// Issued passwords registry (to whom + the password)
const PW_PATH = path.join(VAULT_DIR, 'issued_passwords.json');
function loadIssuedPw() {
  if (!fs.existsSync(PW_PATH)) return { items: [] };
  try { return JSON.parse(fs.readFileSync(PW_PATH, 'utf8')); }
  catch (e) { return { items: [] }; }
}
function saveIssuedPw(data) {
  fs.writeFileSync(PW_PATH, JSON.stringify(data, null, 2), 'utf8');
}

// Demo codes
const DEMO_PATH = path.join(VAULT_DIR, 'demo_codes.json');

function loadDemo() {
  if (!fs.existsSync(DEMO_PATH)) return { codes: [] };
  try { return JSON.parse(fs.readFileSync(DEMO_PATH, 'utf8')); }
  catch (e) { return { codes: [] }; }
}

function saveDemo(data) {
  fs.writeFileSync(DEMO_PATH, JSON.stringify(data, null, 2), 'utf8');
}

// Validate code format: letter + 8 digits + letter
function isValidCodeFormat(code) {
  return /^[A-Za-z]\d{8}[A-Za-z]$/.test(code);
}

// Middleware
app.use(express.json());

// Security headers — purely additive, does not change any response body
app.use(function(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  // the orders page scans the post sticker with the phone camera, so only there the camera is allowed (own origin only)
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=' + (req.path.indexOf('/orders') === 0 ? '(self)' : '()'));
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

// Log admin auth failures — passive observer, does not change any response
app.use(function(req, res, next) {
  res.on('finish', function() {
    if (res.statusCode === 401 && req.path.indexOf('/api/admin') === 0) {
      var ip = req.ip || (req.socket && req.socket.remoteAddress) || 'unknown';
      console.warn('[auth-fail]', new Date().toISOString(), ip, req.method, req.path);
    }
  });
  next();
});

// --- papasol.org: a separate site on the same server, routed by hostname ---
var PAPASOL_DIR = path.join(__dirname, 'public-papasol');
var papasolStatic = express.static(PAPASOL_DIR, { maxAge: 0, etag: false });
function isPapasol(req) {
  var h = (req.headers['x-forwarded-host'] || req.headers.host || req.hostname || '');
  h = h.split(',')[0].trim().replace(/^www\./, '').split(':')[0].toLowerCase();
  return h === 'papasol.org';
}
app.use(function(req, res, next) {
  if (isPapasol(req)) return papasolStatic(req, res, next);
  next();
});

// Block "trashed" site files from the public; admin (valid token via query/header/cookie) still sees them
app.use(function(req, res, next) {
  var reqPath;
  try { reqPath = decodeURIComponent(req.path); } catch (e) { reqPath = req.path; }
  var files = [];
  try { files = (loadBlocked().files || []); } catch (e) {}
  var hit = files.find(function(f) {
    return f.blocked && (reqPath === f.path || reqPath.indexOf(f.path + '/') === 0);
  });
  if (!hit) return next();
  var tok = req.query.token || req.headers['x-admin-token'] || null;
  if (!tok && req.headers.cookie) {
    var m = req.headers.cookie.match(/(?:^|;\s*)sab_admin_view=([^;]+)/);
    if (m) { try { tok = decodeURIComponent(m[1]); } catch (e) { tok = m[1]; } }
  }
  var ok = false;
  if (tok) {
    if (tok === getAdminPass()) ok = true;
    else { try { ok = (loadIssuedPw().items || []).some(function(p) { return p.active && p.pw === tok; }); } catch (e) {} }
  }
  if (ok) {
    if (req.query.token) res.setHeader('Set-Cookie', 'sab_admin_view=' + encodeURIComponent(req.query.token) + '; Path=/; HttpOnly; SameSite=Lax');
    return next();
  }
  return res.status(404).send('<!doctype html><meta charset="utf-8"><title>לא נמצא</title><body style="font-family:sans-serif;text-align:center;padding:60px;color:#555"><h1>404</h1><p>הדף אינו זמין.</p></body>');
});

app.use(express.static(path.join(__dirname, 'public'), { maxAge: 0, etag: false }));

// The correct code - atomic weights
const CORRECT_CODE = {
  iron: 7.87,
  copper: 8.96,
  silver: 10.49,
  gold: 19.32
};

// Leads data
const LEADS_PATH = path.join(DATA_DIR, 'leads.json');

function loadLeads() {
  if (!fs.existsSync(LEADS_PATH)) return { leads: {} };
  try { return JSON.parse(fs.readFileSync(LEADS_PATH, 'utf8')); }
  catch (e) { return { leads: {} }; }
}

function saveLeads(data) {
  fs.writeFileSync(LEADS_PATH, JSON.stringify(data, null, 2), 'utf8');
}

// Recycle Bin for site files — blocked files return 404 to public, admin can still view
const BLOCKED_PATH = path.join(DATA_DIR, 'blocked_files.json');
function loadBlocked() {
  if (!fs.existsSync(BLOCKED_PATH)) {
    const seed = { files: [
      { path: '/books/he', title: 'ספר עברית', blocked: true, blockedAt: new Date().toISOString() },
      { path: '/books/he-mtukan', title: 'ספר עברית — מתוקן ומנוקד', blocked: true, blockedAt: new Date().toISOString() }
    ] };
    try { fs.writeFileSync(BLOCKED_PATH, JSON.stringify(seed, null, 2), 'utf8'); } catch (e) {}
    return seed;
  }
  try { return JSON.parse(fs.readFileSync(BLOCKED_PATH, 'utf8')); }
  catch (e) { return { files: [] }; }
}
function saveBlocked(data) {
  fs.writeFileSync(BLOCKED_PATH, JSON.stringify(data, null, 2), 'utf8');
}

function getOrCreateLead(code, phone) {
  const data = loadLeads();
  if (!data.leads[code]) {
    data.leads[code] = {
      code,
      phone: phone || '',
      firstEntry: new Date().toISOString(),
      lastEntry: new Date().toISOString(),
      gateEntry: true,
      vaultOpened: false,
      printedLetter: false,
      gotCertificate: false,
      printedCertificate: false,
      events: []
    };
  } else {
    data.leads[code].lastEntry = new Date().toISOString();
    if (phone && !data.leads[code].phone) data.leads[code].phone = phone;
  }
  saveLeads(data);
  return data.leads[code];
}

// Send a WhatsApp message to the site admin via Green API (same provider as batumionline-biz).
// Send a WhatsApp message to any phone number via Green API.
async function sendWhatsApp(phone, message) {
  const url = process.env.GREEN_API_URL;
  const instance = process.env.GREEN_API_INSTANCE;
  const token = process.env.GREEN_API_TOKEN;
  let digits = (phone || '').replace(/\D/g, '');
  if (!digits) return false;
  // Israeli local number 0XXXXXXXXX -> 972XXXXXXXXX
  if (digits.length === 10 && digits[0] === '0') digits = '972' + digits.slice(1);
  if (!url || !instance || !token) {
    console.warn('[wa] Green API not configured — message not sent');
    return false;
  }
  try {
    const endpoint = `${url}/waInstance${instance}/sendMessage/${token}`;
    const r = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chatId: `${digits}@c.us`, message }),
    });
    return r.ok;
  } catch (e) {
    console.warn('[wa] send failed:', e.message);
    return false;
  }
}
async function sendAdminWhatsApp(message) {
  return sendWhatsApp(process.env.ADMIN_PHONE, message);
}

// ── "Saba Chaim" follow-up: sent a few hours after the reader prints the letter ──
const SABA_WA_DELAY_MS = 3 * 60 * 60 * 1000; // 3 hours
function sabaChaimMessage() {
  return [
    '🔐 מכתב מסבא חיים',
    '',
    'שלום ילד/ה יקר/ה 👋',
    'כאן סבא חיים. ראיתי שפתחת את הכספת וקראת את מכתבי — ליבי מלא גאווה.',
    'הזיכרון שלי חי בתוכך עכשיו 🧬',
    '',
    '🎵 השיר שכתבנו עליך:',
    'https://youtu.be/NXq5Y9BYdYA',
    '',
    '🎁 להעניק את ההרפתקה במתנה:',
    'https://www.paypal.com/ncp/payment/BZ4ZJR6DTMLZC',
    '',
    'תמשיך/י לחלום, ואל תפחד/י.',
    '— סבא חיים 💛'
  ].join('\n');
}
// Scheduler: every 5 min, send due Saba-Chaim messages (survives restarts via persisted leads)
setInterval(() => {
  try {
    const data = loadLeads();
    const now = Date.now();
    let changed = false;
    Object.values(data.leads || {}).forEach(lead => {
      if (lead && lead.phone && lead.sabaWaScheduledAt && !lead.sabaWaSent && now >= lead.sabaWaScheduledAt) {
        lead.sabaWaSent = true;
        changed = true;
        sendWhatsApp(lead.phone, sabaChaimMessage())
          .then(ok => console.log('[saba-wa]', ok ? 'sent to' : 'FAILED for', lead.phone))
          .catch(() => {});
      }
    });
    if (changed) saveLeads(data);
  } catch (e) { console.warn('[saba-wa] scheduler error:', e.message); }
}, 5 * 60 * 1000);

// API: Contact form -> notify admin on WhatsApp (visitor just sees a normal form)
app.post('/api/contact', async (req, res) => {
  const name = (req.body.name || '').toString().trim().slice(0, 120);
  const email = (req.body.email || '').toString().trim().slice(0, 160);
  const message = (req.body.message || '').toString().trim().slice(0, 2000);
  if (!name || !message) return res.json({ success: false, error: 'missing_fields' });

  const when = new Date().toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem' });
  const text = `📩 פנייה חדשה מאתר הצופן הסודי\n\n👤 שם: ${name}\n✉️ אימייל: ${email || '-'}\n🕒 ${when}\n\n💬 הודעה:\n${message}`;

  // Persist a copy too (so nothing is lost if WhatsApp fails)
  try {
    const p = path.join(DATA_DIR, 'contact.json');
    const arr = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : [];
    arr.unshift({ name, email, message, at: new Date().toISOString() });
    fs.writeFileSync(p, JSON.stringify(arr.slice(0, 500), null, 2));
  } catch (e) { /* non-fatal */ }

  sendAdminWhatsApp(text).catch(() => {});
  res.json({ success: true });
});

// ── Public feedback wall (Facebook-style comments) ──────────
const FEEDBACK_PATH = path.join(DATA_DIR, 'feedback.json');
function loadFeedback() {
  if (!fs.existsSync(FEEDBACK_PATH)) return [];
  try { return JSON.parse(fs.readFileSync(FEEDBACK_PATH, 'utf8')); } catch (e) { return []; }
}
function saveFeedback(arr) {
  fs.writeFileSync(FEEDBACK_PATH, JSON.stringify(arr.slice(0, 1000), null, 2));
}

// List public comments (newest first)
app.get('/api/feedback', (req, res) => {
  const arr = loadFeedback().filter(c => !c.hidden);
  res.json({ success: true, comments: arr.map(c => ({ id: c.id, name: c.name, message: c.message, at: c.at })) });
});

// Add a public comment
app.post('/api/feedback', (req, res) => {
  const name = (req.body.name || '').toString().trim().slice(0, 60);
  const message = (req.body.message || '').toString().trim().slice(0, 1000);
  if (!name || !message) return res.json({ success: false, error: 'missing_fields' });
  const arr = loadFeedback();
  const comment = { id: 'c_' + Date.now() + '_' + Math.floor(Math.random() * 1e4), name, message, at: new Date().toISOString() };
  arr.unshift(comment);
  saveFeedback(arr);
  res.json({ success: true, comment: { id: comment.id, name, message, at: comment.at } });
});

// Admin: hide/delete a comment
app.post('/api/admin/feedback/delete', (req, res) => {
  if (!checkAdmin(req)) return res.status(401).json({ success: false });
  const id = req.body.id;
  const arr = loadFeedback().filter(c => c.id !== id);
  saveFeedback(arr);
  res.json({ success: true });
});

// API: Track user activity
app.post('/api/track', (req, res) => {
  const { code, event } = req.body;
  if (!code || !event) return res.json({ success: false });

  const data = loadLeads();
  const lead = data.leads[code];
  if (!lead) return res.json({ success: false });

  lead.events.push({ event, timestamp: new Date().toISOString() });
  lead.lastEntry = new Date().toISOString();

  /* (owner, 16.11.2026) "very important to me": a WhatsApp to Itzik the first time a reader opens the vault */
  if (event === 'vault_opened' && !lead.vaultOpened) {
    const codes = (loadCodes().codes || []), entry = codes.find(c => c.code === code) || {};
    sendAdminWhatsApp(
      `🏆 קורא פתח את הכספת!\n\n` +
      (entry.reader ? `👤 ${entry.reader}\n` : '') +
      `קוד: ${code}\n` +
      (lead.phone ? `טלפון: ${lead.phone}\n` : '') +
      `\n${new Date().toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem' })}\n\n— הצופן הסודי`
    ).catch(() => {});
  }
  if (event === 'vault_opened') lead.vaultOpened = true;
  if (event === 'print_letter') lead.printedLetter = true;
  if (event === 'envelope_extracted') lead.printedLetter = true;
  // Schedule the "Saba Chaim" WhatsApp once, a few hours after the letter is printed/extracted
  if ((event === 'print_letter' || event === 'envelope_extracted') && lead.phone && !lead.sabaWaScheduledAt) {
    lead.sabaWaScheduledAt = Date.now() + SABA_WA_DELAY_MS;
    lead.sabaWaSent = false;
  }
  if (event === 'got_certificate') lead.gotCertificate = true;
  if (event === 'print_certificate') lead.printedCertificate = true;

  saveLeads(data);
  res.json({ success: true });
});

// API: Verify access code (gate)
app.post('/api/gate/verify', (req, res) => {
  const { code, phone } = req.body;

  if (!code || !isValidCodeFormat(code)) {
    return res.json({ success: false, message: 'פורמט הקוד אינו תקין' });
  }

  const upperCode = code.toUpperCase();

  // Block explicitly-blocked leads (חסום button) and trashed leads from re-entering
  const leadsCheck = loadLeads();
  const existingLead = leadsCheck.leads[upperCode];
  if (existingLead && (existingLead.blocked || existingLead.status === 'trashed')) {
    return res.json({ success: false, message: 'קוד זה אינו זמין, פנה למנהל' });
  }

  // Check demo codes first
  const demoData = loadDemo();
  const demoEntry = demoData.codes.find(c => c.code === upperCode && c.active);
  if (demoEntry) {
    demoEntry.lastUsed = new Date().toISOString();
    demoEntry.uses = (demoEntry.uses || 0) + 1;
    saveDemo(demoData);
    getOrCreateLead(upperCode, phone);
    return res.json({ success: true, master: true, message: 'ברוכים הבאים! (דמו)' });
  }

  // Check master codes
  const masterData = loadMaster();
  const masterEntry = masterData.codes.find(c => c.code === upperCode && c.active);
  if (masterEntry) {
    masterEntry.lastUsed = new Date().toISOString();
    masterEntry.uses = (masterEntry.uses || 0) + 1;
    saveMaster(masterData);
    getOrCreateLead(upperCode, phone);
    return res.json({ success: true, master: true, message: 'ברוכים הבאים! (מאסטר)' });
  }

  // Regular codes
  const codesData = loadCodes();
  const entry = codesData.codes.find(c => c.code === upperCode);

  if (!entry) {
    return res.json({ success: false, message: 'הקוד אינו קיים במערכת' });
  }

  if (!entry.active) {
    return res.json({ success: false, message: 'קוד זה אינו פעיל יותר' });
  }

  // Mark usage
  entry.lastUsed = new Date().toISOString();
  entry.uses = (entry.uses || 0) + 1;
  saveCodes(codesData);

  // Create/update lead
  getOrCreateLead(upperCode, phone);

  // During the pilot Itzik wants to know the moment a real reader gets in.
  // Fire-and-forget: a WhatsApp failure must never block the child at the gate.
  const first = entry.uses === 1;
  if (loadSettings().notifyEntries) sendAdminWhatsApp(
    `🔓 כניסה לכספת\n\n` +
    (entry.reader ? `👤 ${entry.reader}\n` : '') +
    `קוד: ${upperCode}\n` +
    `${first ? 'כניסה ראשונה עם הקוד הזה' : 'כניסה מספר ' + entry.uses}\n` +
    (phone ? `טלפון: ${phone}\n` : '') +
    `\n${new Date().toLocaleString('he-IL')}\n\n— הצופן הסודי`
  ).catch(() => {});

  return res.json({ success: true, master: false, message: 'ברוכים הבאים!' });
});

// API: Verify vault code
app.post('/api/vault/open', (req, res) => {
  const { key, iron, copper, silver, gold } = req.body;

  // Check code
  const isCorrect = (
    parseFloat(iron) === CORRECT_CODE.iron &&
    parseFloat(copper) === CORRECT_CODE.copper &&
    parseFloat(silver) === CORRECT_CODE.silver &&
    parseFloat(gold) === CORRECT_CODE.gold
  );

  // Log attempt
  const db = load();
  db.attempts.push({
    key: key || 'anonymous',
    iron, copper, silver, gold,
    correct: isCorrect,
    timestamp: new Date().toISOString()
  });
  save(db);

  if (isCorrect) {
    return res.json({ success: true, message: 'הכספת נפתחה!' });
  }

  return res.json({ success: false, message: 'הקוד שגוי, נסה שנית' });
});

// Admin auth helper
const PASS_PATH = path.join(DATA_DIR, 'admin_pass.json');

function getAdminPass() {
  if (fs.existsSync(PASS_PATH)) {
    try { return JSON.parse(fs.readFileSync(PASS_PATH, 'utf8')).password; }
    catch (e) { /* fall through */ }
  }
  return process.env.ADMIN_PASSWORD || 'admin123';
}

function checkAdmin(req) {
  const pass = req.headers['x-admin-token'] || req.query.token;
  if (pass === getAdminPass()) return true;
  // also accept any issued password that is marked active
  try {
    const items = loadIssuedPw().items || [];
    return items.some(p => p.active && p.pw === pass);
  } catch (e) { return false; }
}

// API: Admin - get all attempts
app.get('/api/admin/attempts', (req, res) => {
  if (!checkAdmin(req)) return res.status(401).json({ error: 'Unauthorized' });
  const db = load();
  res.json({ success: true, attempts: db.attempts });
});

// API: Admin - get codes
app.post('/api/admin/codes/reader', (req, res) => {
  if (!checkAdmin(req)) return res.status(401).json({ error: 'Unauthorized' });
  const code = String(req.body.code || '').toUpperCase();
  const data = loadCodes();
  const entry = data.codes.find(c => c.code === code);
  if (!entry) return res.status(404).json({ error: 'code not found' });
  entry.reader = String(req.body.reader || '').slice(0, 60);
  saveCodes(data);
  res.json({ success: true, code, reader: entry.reader });
});

app.get('/api/admin/settings', (req, res) => {
  if (!checkAdmin(req)) return res.status(401).json({ error: 'Unauthorized' });
  res.json({ success: true, settings: loadSettings() });
});

app.post('/api/admin/settings', (req, res) => {
  if (!checkAdmin(req)) return res.status(401).json({ error: 'Unauthorized' });
  const cur = loadSettings();
  if (typeof req.body.notifyEntries === 'boolean') cur.notifyEntries = req.body.notifyEntries;
  saveSettings(cur);
  res.json({ success: true, settings: cur });
});

app.get('/api/admin/codes', (req, res) => {
  if (!checkAdmin(req)) return res.status(401).json({ error: 'Unauthorized' });
  const data = loadCodes();
  res.json({ success: true, codes: data.codes });
});

// API: Admin - toggle code active/inactive
app.post('/api/admin/codes/toggle', (req, res) => {
  const { token, code } = req.body;
  if (token !== getAdminPass()) return res.status(401).json({ error: 'Unauthorized' });
  const data = loadCodes();
  const entry = data.codes.find(c => c.code === code);
  if (!entry) return res.json({ success: false, message: 'קוד לא נמצא' });
  entry.active = !entry.active;
  saveCodes(data);
  res.json({ success: true, active: entry.active });
});

// API: Admin - get demo codes
app.get('/api/admin/demo', (req, res) => {
  if (!checkAdmin(req)) return res.status(401).json({ error: 'Unauthorized' });
  const data = loadDemo();
  res.json({ success: true, codes: data.codes });
});

// API: Admin - toggle a demo code active/disabled
app.post('/api/admin/demo/toggle', (req, res) => {
  if (!checkAdmin(req)) return res.status(401).json({ error: 'Unauthorized' });
  const code = String((req.body && req.body.code) || '').trim().toUpperCase();
  const data = loadDemo();
  const c = (data.codes || []).find(x => (x.code || '').toUpperCase() === code);
  if (!c) return res.status(404).json({ error: 'not found' });
  c.active = !c.active;
  saveDemo(data);
  res.json({ success: true, codes: data.codes });
});

// API: Admin - get master codes
app.get('/api/admin/master', (req, res) => {
  if (!checkAdmin(req)) return res.status(401).json({ error: 'Unauthorized' });
  const data = loadMaster();
  res.json({ success: true, codes: data.codes });
});

// API: Admin - add a master code
app.post('/api/admin/master/add', (req, res) => {
  if (!checkAdmin(req)) return res.status(401).json({ error: 'Unauthorized' });
  const code = String((req.body && req.body.code) || '').trim().toUpperCase();
  const name = String((req.body && req.body.name) || '').trim();
  if (!code) return res.status(400).json({ error: 'missing code' });
  const data = loadMaster();
  data.codes = data.codes || [];
  if (data.codes.some(c => c.code === code)) return res.status(409).json({ error: 'exists' });
  data.codes.push({ code, name, active: true, uses: 0, createdAt: new Date().toISOString() });
  saveMaster(data);
  res.json({ success: true, codes: data.codes });
});

// API: Admin - toggle a master code active/disabled
app.post('/api/admin/master/toggle', (req, res) => {
  if (!checkAdmin(req)) return res.status(401).json({ error: 'Unauthorized' });
  const code = String((req.body && req.body.code) || '').trim().toUpperCase();
  const data = loadMaster();
  const c = (data.codes || []).find(x => x.code === code);
  if (!c) return res.status(404).json({ error: 'not found' });
  c.active = !c.active;
  saveMaster(data);
  res.json({ success: true, codes: data.codes });
});

// API: Admin - issued passwords (to whom + password)
app.get('/api/admin/passwords', (req, res) => {
  if (!checkAdmin(req)) return res.status(401).json({ error: 'Unauthorized' });
  res.json({ success: true, items: loadIssuedPw().items });
});
// current admin login password (protected)
app.get('/api/admin/currentpass', (req, res) => {
  if (!checkAdmin(req)) return res.status(401).json({ error: 'Unauthorized' });
  res.json({ success: true, password: getAdminPass() });
});
app.post('/api/admin/passwords/add', (req, res) => {
  if (!checkAdmin(req)) return res.status(401).json({ error: 'Unauthorized' });
  const to = String((req.body && req.body.to) || '').trim();
  const pw = String((req.body && req.body.pw) || '').trim();
  if (!to || !pw) return res.status(400).json({ error: 'missing' });
  const data = loadIssuedPw(); data.items = data.items || [];
  data.items.push({ id: 'p_' + Date.now(), to, pw, active: true, at: new Date().toISOString() });
  saveIssuedPw(data);
  res.json({ success: true, items: data.items });
});
app.post('/api/admin/passwords/delete', (req, res) => {
  if (!checkAdmin(req)) return res.status(401).json({ error: 'Unauthorized' });
  const id = String((req.body && req.body.id) || '');
  const data = loadIssuedPw();
  data.items = (data.items || []).filter(x => x.id !== id);
  saveIssuedPw(data);
  res.json({ success: true, items: data.items });
});
// mark/unmark an issued password as an active admin login
app.post('/api/admin/passwords/toggle', (req, res) => {
  if (!checkAdmin(req)) return res.status(401).json({ error: 'Unauthorized' });
  const id = String((req.body && req.body.id) || '');
  const data = loadIssuedPw();
  const p = (data.items || []).find(x => x.id === id);
  if (!p) return res.status(404).json({ error: 'not found' });
  p.active = !p.active;
  saveIssuedPw(data);
  res.json({ success: true, items: data.items });
});
// change an issued password value (only allowed when marked active)
app.post('/api/admin/passwords/edit', (req, res) => {
  if (!checkAdmin(req)) return res.status(401).json({ error: 'Unauthorized' });
  const id = String((req.body && req.body.id) || '');
  const pw = String((req.body && req.body.pw) || '').trim();
  if (!pw) return res.status(400).json({ error: 'missing' });
  const data = loadIssuedPw();
  const p = (data.items || []).find(x => x.id === id);
  if (!p) return res.status(404).json({ error: 'not found' });
  if (!p.active) return res.status(403).json({ error: 'not marked' });
  p.pw = pw;
  saveIssuedPw(data);
  res.json({ success: true, items: data.items });
});

// API: Admin - get stats
app.get('/api/admin/stats', (req, res) => {
  if (!checkAdmin(req)) return res.status(401).json({ error: 'Unauthorized' });

  const allLeads = Object.values(loadLeads().leads);
  const activeLeads = allLeads.filter(l => (l.status || 'active') === 'active');
  const archivedCount = allLeads.filter(l => l.status === 'archived').length;
  const trashedCount = allLeads.filter(l => l.status === 'trashed').length;
  const codes = loadCodes().codes;
  const masterCodes = loadMaster().codes;

  // Count events across active leads only
  let totalEvents = {};
  activeLeads.forEach(l => {
    (l.events || []).forEach(e => {
      totalEvents[e.event] = (totalEvents[e.event] || 0) + 1;
    });
  });

  res.json({
    success: true,
    stats: {
      siteEntries: totalEvents['gate_entry'] || 0,
      /* (owner, 16.11.2026) books sold, from the orders page */
      ordersCount: (loadOrders().orders || []).length,
      booksSold: (loadOrders().orders || []).reduce((n, o) => n + (+o.qty || 1), 0),
      codesGenerated: codes.length,
      masterCodes: masterCodes.length,
      enteredVault: activeLeads.filter(l => l.vaultOpened).length,
      openedVault: activeLeads.filter(l => l.vaultOpened).length,
      printedLetter: activeLeads.filter(l => l.printedLetter).length,
      printedCertificate: activeLeads.filter(l => l.printedCertificate).length,
      clickPurchase: totalEvents['click_purchase'] || 0,
      clickGift: totalEvents['click_gift'] || 0,
      totalLeads: activeLeads.length,
      archivedLeads: archivedCount,
      trashedLeads: trashedCount
    }
  });
});

// API: Admin - get leads (supports ?status=active|archived|trashed, default=active)
app.get('/api/admin/leads', (req, res) => {
  if (!checkAdmin(req)) return res.status(401).json({ error: 'Unauthorized' });
  const data = loadLeads();
  const statusFilter = req.query.status || 'active';
  let leads;
  if (statusFilter === 'all') {
    leads = Object.values(data.leads).map(l => Object.assign({}, l, { status: l.status || 'active' }));
  } else {
    leads = Object.values(data.leads).filter(l => (l.status || 'active') === statusFilter);
  }
  // Carry the reader's name across from the code, so a lead is a person and not
  // a random string. The name lives on the code because it is set before anyone
  // has entered — a lead only exists once they do.
  const codeMap = new Map(loadCodes().codes.map(c => [c.code, c.reader || '']));
  /* (owner, 16.11.2026) the buyer, when the phone typed at the gate matches an order's phone
     (often it will not: a child may come in from his own phone while a parent bought) */
  const d9 = v => String(v || '').replace(/\D/g, '').slice(-9);
  const byPhone = new Map(); (loadOrders().orders || []).forEach(o => { const k = d9(o.phone); if (k.length === 9 && !byPhone.has(k)) byPhone.set(k, o.name || ''); });
  leads = leads.map(l => Object.assign({}, l, { reader: codeMap.get(l.code) || '', buyer: byPhone.get(d9(l.phone)) || '' }));
  res.json({ success: true, leads });
});

// API: Admin - change lead status (archive / trash / restore)
app.post('/api/admin/leads/status', (req, res) => {
  const { token, code, status } = req.body;
  if (token !== getAdminPass()) return res.status(401).json({ error: 'Unauthorized' });
  if (!code || !['active', 'archived', 'trashed'].includes(status)) {
    return res.json({ success: false, message: 'פרמטרים לא תקינים' });
  }
  const data = loadLeads();
  const lead = data.leads[code];
  if (!lead) return res.json({ success: false, message: 'ליד לא נמצא' });
  lead.status = status;
  saveLeads(data);
  res.json({ success: true, status });
});

// API: Admin - toggle a lead flag (used / blocked) - used by archive tab
app.post('/api/admin/leads/flag', (req, res) => {
  const { token, code, field, value } = req.body;
  if (token !== getAdminPass()) return res.status(401).json({ error: 'Unauthorized' });
  if (!code || !['used', 'blocked'].includes(field)) {
    return res.json({ success: false, message: 'פרמטרים לא תקינים' });
  }
  const data = loadLeads();
  const lead = data.leads[code];
  if (!lead) return res.json({ success: false, message: 'ליד לא נמצא' });
  lead[field] = !!value;
  saveLeads(data);
  res.json({ success: true, field, value: !!value });
});

// API: Admin - list trashed site files
app.get('/api/admin/blocked-files', (req, res) => {
  if (!checkAdmin(req)) return res.status(401).json({ error: 'Unauthorized' });
  res.json({ success: true, files: loadBlocked().files || [] });
});

// API: Admin - toggle block on a site file (חסום/פתוח)
app.post('/api/admin/blocked-files/toggle', (req, res) => {
  const { token, path: filePath, blocked } = req.body;
  if (token !== getAdminPass()) return res.status(401).json({ error: 'Unauthorized' });
  if (!filePath) return res.json({ success: false, message: 'נתיב חסר' });
  const data = loadBlocked();
  const f = (data.files || []).find(x => x.path === filePath);
  if (!f) return res.json({ success: false, message: 'קובץ לא נמצא' });
  f.blocked = !!blocked;
  f.blockedAt = blocked ? new Date().toISOString() : null;
  saveBlocked(data);
  res.json({ success: true, path: filePath, blocked: !!blocked });
});

// API: Admin - permanently delete a lead (only allowed if it's in trash)
app.post('/api/admin/leads/delete', (req, res) => {
  const { token, code } = req.body;
  if (token !== getAdminPass()) return res.status(401).json({ error: 'Unauthorized' });
  if (!code) return res.json({ success: false, message: 'קוד חסר' });
  const data = loadLeads();
  const lead = data.leads[code];
  if (!lead) return res.json({ success: false, message: 'ליד לא נמצא' });
  if (lead.status !== 'trashed') {
    return res.json({ success: false, message: 'ניתן למחוק לצמיתות רק לידים שבפח' });
  }
  delete data.leads[code];
  saveLeads(data);
  res.json({ success: true, deleted: code });
});

// Code generation - no O/I letters
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I, O

function generateCode() {
  const first = CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)];
  const last = CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)];
  let digits = '';
  for (let i = 0; i < 8; i++) digits += Math.floor(Math.random() * 10);
  return first + digits + last;
}

// API: Admin - generate batch of codes
app.post('/api/admin/codes/generate', (req, res) => {
  const { token, batch, count } = req.body;
  if (token !== getAdminPass()) return res.status(401).json({ error: 'Unauthorized' });

  const batchNum = parseInt(batch) || 1;
  const codeCount = Math.min(parseInt(count) || 1000, 10000);
  const data = loadCodes();
  const existingCodes = new Set(data.codes.map(c => c.code));
  // Cross-pool uniqueness guard — prevents collision with master/demo codes
  loadMaster().codes.forEach(c => existingCodes.add(c.code));
  loadDemo().codes.forEach(c => existingCodes.add(c.code));

  const newCodes = [];
  let attempts = 0;
  const maxAttempts = codeCount * 50;
  while (newCodes.length < codeCount && attempts < maxAttempts) {
    attempts++;
    const code = generateCode();
    if (!existingCodes.has(code)) {
      existingCodes.add(code);
      newCodes.push({
        code,
        active: true,
        uses: 0,
        batch: batchNum,
        createdAt: new Date().toISOString()
      });
    }
  }

  // Fail loudly if we couldn't generate the full requested count
  if (newCodes.length < codeCount) {
    return res.json({
      success: false,
      message: 'לא ניתן היה לייצר את מלוא הקודים המבוקשים. לא בוצעה שמירה.',
      requested: codeCount,
      generated: newCodes.length
    });
  }

  data.codes.push(...newCodes);
  saveCodes(data);
  res.json({ success: true, generated: newCodes.length, batch: batchNum, requested: codeCount });
});

// API: Admin - get codes by batch
app.get('/api/admin/codes/batch/:batch', (req, res) => {
  if (!checkAdmin(req)) return res.status(401).json({ error: 'Unauthorized' });
  const batchNum = parseInt(req.params.batch);
  const data = loadCodes();
  const batchCodes = data.codes.filter(c => c.batch === batchNum);
  res.json({ success: true, codes: batchCodes, batch: batchNum });
});

// API: Admin - change password
app.post('/api/admin/password', (req, res) => {
  const { token, currentPassword, newPassword } = req.body;
  if (token !== getAdminPass()) return res.status(401).json({ error: 'Unauthorized' });
  if (currentPassword !== getAdminPass()) return res.json({ success: false, message: 'סיסמה נוכחית שגויה' });
  if (!newPassword || newPassword.length < 4) return res.json({ success: false, message: 'סיסמה חדשה קצרה מדי' });
  fs.writeFileSync(PASS_PATH, JSON.stringify({ password: newPassword }, null, 2), 'utf8');
  res.json({ success: true });
});

// Q&A data
const QA_PATH = path.join(DATA_DIR, 'qa.json');

function loadQA() {
  if (!fs.existsSync(QA_PATH)) return { items: [] };
  try { return JSON.parse(fs.readFileSync(QA_PATH, 'utf8')); }
  catch (e) { return { items: [] }; }
}

function saveQA(data) {
  fs.writeFileSync(QA_PATH, JSON.stringify(data, null, 2), 'utf8');
}

// API: Admin - get Q&A items
app.get('/api/admin/qa', (req, res) => {
  if (!checkAdmin(req)) return res.status(401).json({ error: 'Unauthorized' });
  const data = loadQA();
  res.json({ success: true, items: data.items });
});

// API: Admin - add Q&A item
app.post('/api/admin/qa', (req, res) => {
  const { token, question, answer } = req.body;
  if (token !== getAdminPass()) return res.status(401).json({ error: 'Unauthorized' });
  if (!question || !answer) return res.json({ success: false, message: 'חסרים שדות' });
  const data = loadQA();
  data.items.push({ question, answer, createdAt: new Date().toISOString() });
  saveQA(data);
  res.json({ success: true });
});

// API: Admin - delete Q&A item
app.post('/api/admin/qa/delete', (req, res) => {
  const { token, index } = req.body;
  if (token !== getAdminPass()) return res.status(401).json({ error: 'Unauthorized' });
  const data = loadQA();
  if (index < 0 || index >= data.items.length) return res.json({ success: false });
  data.items.splice(index, 1);
  saveQA(data);
  res.json({ success: true });
});

// API: Admin - edit Q&A item
app.post('/api/admin/qa/edit', (req, res) => {
  const { token, index, question, answer } = req.body;
  if (token !== getAdminPass()) return res.status(401).json({ error: 'Unauthorized' });
  const data = loadQA();
  if (index < 0 || index >= data.items.length) return res.json({ success: false });
  data.items[index].question = question;
  data.items[index].answer = answer;
  data.items[index].updatedAt = new Date().toISOString();
  saveQA(data);
  res.json({ success: true });
});

/* ── הזמנות הספר ──────────────────────────────────────────────
   PayPal יודע מי שילם, כמה, ולאן לשלוח — והוא לא יודע טלפון, הוא לא יודע
   אם הספר נארז, ואי אפשר לכתוב אצלו הערה. אז המכירות נמשכות משם פעם
   בכמה דקות, והשכבה שחסרה — טלפון, סטטוס, מספר מעקב, הערות — נשמרת כאן.

   מה שנמשך מ-PayPal לעולם לא נדרס: אם שינינו סטטוס או הוספנו טלפון,
   סנכרון חוזר לא ימחק אותם. */
const ORDERS_PATH = path.join(DATA_DIR, 'orders.json');

function loadOrders() {
  if (!fs.existsSync(ORDERS_PATH)) return { orders: [], syncedAt: null };
  try { return JSON.parse(fs.readFileSync(ORDERS_PATH, 'utf8')); }
  catch (e) { return { orders: [], syncedAt: null }; }
}
function saveOrders(d) {
  fs.writeFileSync(ORDERS_PATH, JSON.stringify(d, null, 2), 'utf8');
}

/* PayPal נותן אסימון לשעתיים תמורת שני הקודים; הוא נשמר בזיכרון בלבד */
let ppToken = null, ppTokenUntil = 0;
async function paypalToken() {
  const id = process.env.PAYPAL_CLIENT_ID, sec = process.env.PAYPAL_SECRET;
  if (!id || !sec) throw new Error('PayPal credentials missing');
  if (ppToken && Date.now() < ppTokenUntil) return ppToken;

  const r = await fetch('https://api-m.paypal.com/v1/oauth2/token', {
    method: 'POST',
    headers: {
      'Authorization': 'Basic ' + Buffer.from(id + ':' + sec).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  });
  if (!r.ok) throw new Error('PayPal auth failed: ' + r.status);
  const j = await r.json();
  ppToken = j.access_token;
  ppTokenUntil = Date.now() + (j.expires_in - 60) * 1000;
  return ppToken;
}

/* חיפוש העסקאות מוגבל ל-31 יום לבקשה, אז מושכים בחלונות */
async function paypalSales(days) {
  const token = await paypalToken();
  const out = [];
  const end = new Date();
  let left = Math.max(1, Math.min(days || 90, 1095));

  while (left > 0) {
    const span = Math.min(left, 30);
    const from = new Date(end.getTime() - span * 86400000);
    const q = new URLSearchParams({
      start_date: from.toISOString().slice(0, 19) + '-0000',
      end_date: end.toISOString().slice(0, 19) + '-0000',
      fields: 'transaction_info,payer_info,shipping_info,cart_info',
      page_size: '100', page: '1',
    });
    const r = await fetch('https://api-m.paypal.com/v1/reporting/transactions?' + q, {
      headers: { Authorization: 'Bearer ' + token },
    });
    if (!r.ok) throw new Error('PayPal search failed: ' + r.status + ' ' + (await r.text()).slice(0, 200));
    const j = await r.json();
    out.push(...(j.transaction_details || []));
    end.setTime(from.getTime());
    left -= span;
  }
  return out;
}

/* רק מכירות של הספר. בחשבון PayPal יש גם המרות מטבע, מנויים ותשלומים
   שאיציק עצמו שילם — ואף אחד מהם לא מגיע עם כתובת משלוח. הכתובת היא
   הסימן הבטוח: מי שקנה ספר מסר לאן לשלוח אותו. */
/* טלפון, אם PayPal מסר אחד: מספר ישראלי נכתב עם אפס מוביל */
function ppPhone(ph) {
  ph = ph || {};
  const n = String(ph.national_number || ph.phone_number && ph.phone_number.national_number || '').replace(/\D/g, '');
  if (!n) return '';
  const cc = String(ph.country_code || '').replace(/\D/g, '');
  if (!cc || cc === '972') return n.startsWith('0') ? n : '0' + n;
  return '+' + cc + ' ' + n;
}

/* טלפון שהקונה כתב בהערה או בשורת הכתובת: 05X-XXXXXXX או +972 */
function phoneIn(text) {
  const m = String(text || '').replace(/[\s\-.()]/g, '').match(/(?:\+?972|0)(5\d{8}|[2-9]\d{7})/);
  return m ? '0' + m[1] : '';
}

/* (owner, 27.10.2026) the PayPal button asks "רשום כאן מס טלפון לתיאום שליח",
   and the answer lands in a field we did not read (custom/option/description,
   depending on the API). Look through every text field whose name says it is
   one of those — never ids, so a long transaction number is not taken for a phone. */
function deepPhone(o, depth) {
  if (!o || typeof o !== 'object' || (depth || 0) > 6) return '';
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === 'string') { if (/custom|note|option|descri|instruct|memo|subject|label|value|phone|message|text/i.test(k) && !/id$|_id|^id/i.test(k)) { const p = phoneIn(v); if (p) return p; } }
    else { const p = deepPhone(v, (depth || 0) + 1); if (p) return p; }
  }
  return '';
}

function asOrder(t) {
  const ti = t.transaction_info || {};
  const pi = t.payer_info || {};
  const sh = (t.shipping_info || {});
  const amount = parseFloat((ti.transaction_amount || {}).value || '0');
  if (!(amount > 0)) return null;
  if (ti.transaction_status && !['S', 'P'].includes(ti.transaction_status)) return null;

  const a = sh.address || {};
  if (!a.line1 && !a.city) return null;
  const addr = [a.line1, a.line2, a.city, a.postal_code, a.country_code]
    .filter(Boolean).join(', ');

  return {
    id: ti.transaction_id,
    at: ti.transaction_initiation_date || ti.transaction_updated_date || '',
    name: sh.name || [ (pi.payer_name || {}).given_name, (pi.payer_name || {}).surname ]
            .filter(Boolean).join(' ') || '',
    email: pi.email_address || '',
    amount, currency: (ti.transaction_amount || {}).currency_code || 'ILS',
    qty: Number(((t.cart_info || {}).item_details || [{}])[0].item_quantity || 1),
    address: addr,
    note: ti.transaction_note || '',
    /* השכבה שלנו — נשמרת בין סנכרונים */
    phone: ppPhone(pi.phone_number) || phoneIn(ti.transaction_note) || phoneIn(ti.custom_field) || deepPhone(t) || phoneIn(a.line2) || phoneIn(a.line1),
    status: 'new', tracking: '', memo: '',
  };
}

/* מספר הזמנה קצר שאפשר לומר בטלפון. PayPal נותן מזהה באורך 17 תווים —
   אי אפשר להכתיב אותו ללקוח. הראשונה שנקנתה היא 1, ומספר שניתן לא משתנה
   לעולם, גם אם מגיעות הזמנות ישנות יותר בסנכרון מאוחר. */
function numberOrders(db) {
  let max = db.orders.reduce((n, o) => Math.max(n, o.no || 0), 0);
  db.orders
    .filter(o => !o.no)
    .sort((a, b) => String(a.at).localeCompare(String(b.at)))
    .forEach(o => { o.no = ++max; });
}

app.get('/api/orders', (req, res) => {
  if (!checkAdmin(req)) return res.status(401).json({ error: 'Unauthorized' });
  const db = loadOrders();
  if (db.orders.some(o => !o.no)) { numberOrders(db); saveOrders(db); }
  db.orders.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  res.json({ success: true, ...db, hasKeys: !!(process.env.PAYPAL_CLIENT_ID && process.env.PAYPAL_SECRET) });
});

app.post('/api/orders/sync', async (req, res) => {
  if (!checkAdmin(req)) return res.status(401).json({ error: 'Unauthorized' });
  try {
    const days = Number(req.body && req.body.days) || 120;
    const found = (await paypalSales(days)).map(asOrder).filter(Boolean);
    const db = loadOrders();
    const have = new Map(db.orders.map(o => [o.id, o]));
    let added = 0;
    found.forEach(o => {
      const old = have.get(o.id);
      if (!old) { db.orders.push(o); added++; return; }
      /* PayPal מעדכן את העובדות; מה שאנחנו כתבנו נשאר שלנו */
      Object.assign(old, o, {
        phone: old.phone || o.phone, status: old.status, tracking: old.tracking, memo: old.memo,
      });
    });
    numberOrders(db);
    db.syncedAt = new Date().toISOString();
    saveOrders(db);
    res.json({ success: true, added, total: db.orders.length, syncedAt: db.syncedAt });
  } catch (e) {
    res.status(500).json({ success: false, error: String(e.message || e) });
  }
});

/* הזמנה אחת לפי מזהה העסקה שב-PayPal. חיפוש העסקאות של PayPal מתעדכן
   באיחור של כמה שעות; קריאת התשלום עצמו וההזמנה שמאחוריו זמינה מיד —
   כך אפשר לשלוח ספר שנקנה לפני רבע שעה. */
async function paypalGet(path) {
  const token = await paypalToken();
  const r = await fetch('https://api-m.paypal.com' + path, { headers: { Authorization: 'Bearer ' + token } });
  if (!r.ok) throw new Error('PayPal ' + r.status + ' ' + (await r.text()).slice(0, 160));
  return r.json();
}
app.post('/api/orders/import', async (req, res) => {
  if (!checkAdmin(req)) return res.status(401).json({ error: 'Unauthorized' });
  const id = String((req.body && req.body.id) || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{8,24}$/.test(id)) return res.status(400).json({ success: false, error: 'מזהה עסקה לא תקין' });
  try {
    const cap = await paypalGet('/v2/payments/captures/' + id);
    const orderId = ((cap.supplementary_data || {}).related_ids || {}).order_id;
    const ord = orderId ? await paypalGet('/v2/checkout/orders/' + orderId).catch(() => null) : null;
    const pu = ((ord && ord.purchase_units) || [{}])[0] || {};
    const sh = pu.shipping || {};
    const a = sh.address || {};
    const payer = (ord && ord.payer) || {};
    const addr = [a.address_line_1, a.address_line_2, a.admin_area_2, a.postal_code, a.country_code]
      .filter(Boolean).join(', ');
    const qty = (pu.items || []).reduce((n, it) => n + Number(it.quantity || 0), 0) || 1;
    const o = {
      id,
      at: cap.create_time || new Date().toISOString(),
      name: (sh.name || {}).full_name ||
        [ (payer.name || {}).given_name, (payer.name || {}).surname ].filter(Boolean).join(' ') || '',
      email: payer.email_address || '',
      amount: parseFloat((cap.amount || {}).value || '0'),
      currency: (cap.amount || {}).currency_code || 'ILS',
      qty, address: addr, note: pu.description || '',
      phone: ppPhone((payer.phone || {}).phone_number ? { national_number: payer.phone.phone_number.national_number } : null) ||
        phoneIn(pu.description) || phoneIn(pu.custom_id) || deepPhone(ord) || phoneIn(a.address_line_2) || phoneIn(a.address_line_1), status: 'new', tracking: '', memo: addr ? '' : 'אין כתובת ב-PayPal',
    };
    const db = loadOrders();
    const old = db.orders.find(x => x.id === id);
    if (old) Object.assign(old, o, { phone: old.phone || o.phone, status: old.status, tracking: old.tracking, memo: old.memo, printedAt: old.printedAt });
    else db.orders.push(o);
    numberOrders(db);
    saveOrders(db);
    res.json({ success: true, added: !old, order: db.orders.find(x => x.id === id) });
  } catch (e) {
    res.status(500).json({ success: false, error: String(e.message || e) });
  }
});

/* (owner, 6.11.2026) the sales summary: ad spend per source, typed in by the owner */
app.post('/api/orders/meta', (req, res) => {
  if (!checkAdmin(req)) return res.status(401).json({ error: 'Unauthorized' });
  const db = loadOrders(); db.meta = db.meta || {};
  ['spendG', 'spendF', 'spendO'].forEach(k => { if (typeof req.body[k] === 'string') db.meta[k] = req.body[k].replace(/[^\d.]/g, '').slice(0, 12); });
  saveOrders(db); res.json({ success: true, meta: db.meta });
});

app.post('/api/orders/update', (req, res) => {
  if (!checkAdmin(req)) return res.status(401).json({ error: 'Unauthorized' });
  const db = loadOrders();
  const o = db.orders.find(x => x.id === String(req.body.id || ''));
  if (!o) return res.status(404).json({ error: 'not found' });
  ['phone', 'status', 'tracking', 'memo', 'printedAt', 'noteCh', 'noteOk', 'lblOk', 'phoneOk', 'msgOk', 'src', 'spot', 'pkg', 'kind', 'stuck'].forEach(k => {
    if (typeof req.body[k] === 'string') o[k] = req.body[k].slice(0, 300);
  });
  /* (owner, 6.11.2026) the message sent to the customer (e.g. the post office's pickup notice), longer than a field */
  if (typeof req.body.note === 'string') o.note = req.body.note.slice(0, 2000);
  saveOrders(db);
  res.json({ success: true, order: o });
});

/* (owner, 7.11.2026) the customer message sent straight from the orders page through the connected
   WhatsApp (Green API): to the customer, or first as a test to the owner's own phone */
app.post('/api/orders/wa', async (req, res) => {
  if (!checkAdmin(req)) return res.status(401).json({ error: 'Unauthorized' });
  const db = loadOrders();
  const o = db.orders.find(x => x.id === String(req.body.id || ''));
  const msg = String(req.body.message || '').slice(0, 2000);
  if (!o || !msg) return res.status(400).json({ error: 'missing order or message' });
  const to = req.body.to === 'me' ? process.env.ADMIN_PHONE : o.phone;
  const ok = await sendWhatsApp(to, msg);
  if (ok && req.body.to !== 'me') { o.msgOk = 'y'; saveOrders(db); }
  res.json({ success: ok });
});


/* ───────────────────────── (owner, 29.12.2026) the shipping flow, built for 300 books a round ─────────────────────────
   PayPal → order (pulled automatically every 10 minutes) → "received" WhatsApp → packing: the owner scans the Israel Post sticker
   from his phone on the order → "sent" WhatsApp with the tracking link → the tracker (17TRACK, when TRACK17_KEY is set) sees the
   parcel reach a pickup point → "waiting at <point>" WhatsApp → a reminder after 5 days if still there → collected = delivered.
   Every automatic message has its own switch (db.meta.auto), all OFF until the owner turns them on; nothing is sent to orders
   that existed before a switch was turned on (meta.autoSince). Each message sent is logged on the order (o.log) and never repeats. */
const TRACK_URL = n => 'https://mypost.israelpost.co.il/itemtrace?itemcode=' + encodeURIComponent(n);
const firstName = o => String(o.name || '').trim().split(/\s+/)[0] || '';
const FLOW_MSG = {
  recv: o => `שלום ${firstName(o)}, קיבלנו את ההזמנה שלך לספר ״הצופן הסודי״${o.qty > 1 ? ` (${o.qty} עותקים)` : ''} 📚\nנעדכן אותך כאן כשהחבילה תצא לדרך.\n\nהוצאת הספרים TAKTIKA`,
  sent: o => `שלום ${firstName(o)}, הספר ״הצופן הסודי״ יצא אליך בדואר ישראל 📦\nמספר החבילה: *${o.tracking}*\nמעקב: ${TRACK_URL(o.tracking)}\n\nכשהחבילה תגיע לנקודת האיסוף נשלח לך כאן את הכתובת.\nהוצאת הספרים TAKTIKA`,
  pickup: o => `שלום ${firstName(o)}, החבילה עם ״הצופן הסודי״ הגיעה לנקודת האיסוף ומחכה לך 🎉\n${o.spot ? `📍 ${o.spot}\n` : ''}מספר החבילה: *${o.tracking}*\nהחבילה נשמרת שם כשבועיים, ואחר כך חוזרת אלינו.\n\nהוצאת הספרים TAKTIKA`,
  remind: o => `שלום ${firstName(o)}, תזכורת קטנה: ״הצופן הסודי״ עדיין מחכה לך בנקודת האיסוף${o.spot ? `:\n📍 ${o.spot}` : '.'}\nמספר החבילה: *${o.tracking}*\n\nהוצאת הספרים TAKTIKA`,
  check: o => `שלום ${firstName(o)}, רצינו לוודא ש״הצופן הסודי״ הגיע אליך 📚\n${o.status === 'pickup' ? `לפי מעקב הדואר החבילה ממתינה לך לאיסוף${o.spot ? `:\n📍 ${o.spot}` : '.'}` : 'לפי מעקב הדואר החבילה עדיין בדרך.'}\nמספר החבילה: *${o.tracking}*\nמעקב: ${TRACK_URL(o.tracking)}\n\nאם משהו לא מסתדר, אפשר פשוט להשיב להודעה הזו ונטפל בזה.\nהוצאת הספרים TAKTIKA`,
  check2: o => `שלום ${firstName(o)}, תזכורת קטנה מהוצאת TAKTIKA 📚\n${o.status === 'pickup' ? `״הצופן הסודי״ עדיין מחכה לך בנקודת האיסוף${o.spot ? `:\n📍 ${o.spot}` : '.'}` : 'לפי מעקב הדואר ״הצופן הסודי״ עדיין לא נאסף.'}\nכדאי לאסוף בימים הקרובים, לפני שהדואר מחזיר את החבילה אלינו.\nמספר החבילה: *${o.tracking}*\nמעקב: ${TRACK_URL(o.tracking)}\n\nאם משהו לא מסתדר, אפשר פשוט להשיב להודעה הזו.\nהוצאת הספרים TAKTIKA`,
  done: o => `שלום ${firstName(o)}, שמחים שהספר הגיע! 📖\nבסוף הספר מחכה הצופן, והכספת של סבא חיים נפתחת באתר:\nhttps://www.sabahaim.co.il\n\nקריאה מהנה, הוצאת הספרים TAKTIKA`,
};
const FLOW_KEYS = Object.keys(FLOW_MSG);
function autoOn(db, k) { return !!(db.meta && db.meta.auto && db.meta.auto[k]); }
function logged(o, k) { return (o.log || []).some(x => x.k === k && x.ok); }
async function flowSend(db, o, k, force) {
  if (!o.phone || logged(o, k)) return false;
  if (!force) {
    if (!autoOn(db, k)) return false;
    const since = (db.meta.autoSince || {})[k];
    /* nothing for an event that happened before the switch was turned on (old orders, parcels already out) */
    const evAt = { recv: o.at, sent: o.sentAt, pickup: o.pickupAt, remind: o.pickupAt, done: o.doneAt }[k];
    // "check" is the exception: when it is turned on it also reaches parcels already waiting 6+ working days
    if (since && k !== 'check' && k !== 'check2' && String(evAt || '') < since) return false;
  }
  const ok = await sendWhatsApp(o.phone, FLOW_MSG[k](o));
  (o.log = o.log || []).push({ k, at: new Date().toISOString(), ok: !!ok });
  if (ok) o.msgOk = 'y';
  return ok;
}

/* the switches and the message texts, for the orders page */
app.get('/api/orders/flow', (req, res) => {
  if (!checkAdmin(req)) return res.status(401).json({ error: 'Unauthorized' });
  const db = loadOrders(); const sample = { name: 'דנה כהן', qty: 1, tracking: 'RR123456789IL', spot: 'סופר הדר, רחוב הרצל 10, אופקים' };
  res.json({ success: true, auto: (db.meta && db.meta.auto) || {}, texts: Object.fromEntries(FLOW_KEYS.map(k => [k, FLOW_MSG[k](sample)])),
    tracker: !!process.env.TRACK17_KEY, autoSync: !!(process.env.PAYPAL_CLIENT_ID && process.env.PAYPAL_SECRET), lastAutoSync: (db.meta || {}).lastAutoSync || null });
});
app.post('/api/orders/flow', (req, res) => {
  if (!checkAdmin(req)) return res.status(401).json({ error: 'Unauthorized' });
  const db = loadOrders(); db.meta = db.meta || {}; db.meta.auto = db.meta.auto || {}; db.meta.autoSince = db.meta.autoSince || {};
  FLOW_KEYS.forEach(k => { if (typeof req.body[k] === 'boolean') {
    if (req.body[k] && !db.meta.auto[k]) db.meta.autoSince[k] = new Date().toISOString();
    db.meta.auto[k] = req.body[k]; } });
  saveOrders(db); res.json({ success: true, auto: db.meta.auto });
});
/* a test of any message to the owner's own phone */
app.post('/api/orders/flow/test', async (req, res) => {
  if (!checkAdmin(req)) return res.status(401).json({ error: 'Unauthorized' });
  const k = String(req.body.k || ''); if (!FLOW_MSG[k]) return res.status(400).json({ error: 'bad key' });
  const db = loadOrders(); const o = db.orders.find(x => x.id === String(req.body.id || '')) || { name: 'יצחק', qty: 1, tracking: 'RR123456789IL', spot: 'סופר הדר, אופקים' };
  res.json({ success: await sendWhatsApp(process.env.ADMIN_PHONE, FLOW_MSG[k](o)) });
});

/* packing: the Israel Post sticker scanned on an order. Saves the number and marks the order "packed" (נארז).
   The tracker moves it to "sent" when Israel Post records the parcel as accepted, and only then the "sent" message goes.
   With no tracker key the scan marks it sent straight away, as before. Re-scanning the same number is harmless. */
const TRACK_RE = /^([A-Z]{2}\d{9}[A-Z]{2}|\d{11}IL|\d{13})$/;
app.post('/api/orders/ship', async (req, res) => {
  if (!checkAdmin(req)) return res.status(401).json({ error: 'Unauthorized' });
  const db = loadOrders();
  const o = db.orders.find(x => x.id === String(req.body.id || ''));
  const n = String(req.body.tracking || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!o) return res.status(404).json({ error: 'not found' });
  if (!TRACK_RE.test(n)) return res.status(400).json({ success: false, error: 'זה לא נראה כמו מספר חבילה של דואר ישראל: ' + n });
  const dup = db.orders.find(x => x.id !== o.id && x.tracking === n);
  if (dup) return res.status(409).json({ success: false, error: `המספר הזה כבר משויך להזמנה #${dup.no} (${dup.name})` });
  const was = o.tracking; o.tracking = n; o.packedAt = o.packedAt || new Date().toISOString();
  if (was !== n) { delete o.reg17; delete o.trackEvent; delete o.trackStatus; }
  let sent = false;
  if (process.env.TRACK17_KEY) {
    if (o.status === 'new' || !o.status) o.status = 'packed';
    saveOrders(db);
    try { await track17Register([n]); o.reg17 = true; saveOrders(db); } catch (e) { console.log('track reg:', e.message); }
  } else {
    if (!o.sentAt) o.sentAt = new Date().toISOString();
    if (o.status === 'new' || o.status === 'packed' || !o.status) o.status = 'sent';
    saveOrders(db);
    sent = await flowSend(db, o, 'sent'); saveOrders(db);
  }
  res.json({ success: true, order: o, messaged: sent, tracked: !!process.env.TRACK17_KEY });
});

/* ── the tracker: 17TRACK (https://api.17track.net, v2.2). Only runs when TRACK17_KEY is set on Render. ── */
async function track17(path, body) {
  const r = await fetch('https://api.17track.net/track/v2.2/' + path, { method: 'POST', headers: { '17token': process.env.TRACK17_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error('17track ' + r.status);
  return r.json();
}
async function track17Register(nums) { if (!process.env.TRACK17_KEY || !nums.length) return; await track17('register', nums.map(number => ({ number }))); }
/* Israel Post reports through 17TRACK in Hebrew and keeps the overall status at InTransit even when the parcel waits
   at a pickup point, so the step is read from the event texts. Checked on RR308822765IL (29.12.2026):
     "סניף אופקים, אופקים - התקבל למשלוח והועבר להמשך טיפול"                          → accepted  (נארז → נשלח)
     "מרכז מסירה סמארט פוינט (בית עסק) , חיפה - הגיע ליחידה לשם מסירתו לנמען"         → at the pickup point
   The pickup point's name is the text before " - ". */
const EV_ACCEPT = /התקבל למשלוח|התקבל בסניף|נקלט/;
const EV_PICKUP = /הגיע ליחידה לשם מסירתו|נשלח מסרון הגעה ליחידה|ממתין לאיסוף|זמין לאיסוף/;
const EV_DONE = /נמסר לנמען|נמסר בהצלחה|נמסר ליעד|נאסף על ידי הנמען/;
const EV_RETURN = /יוחזר לשולח|מוחזר לשולח|הוחזר לשולח|בדרך חזרה לשולח/;
function evList(ti) {
  const out = [];
  for (const p of ((ti.tracking || {}).providers || [])) for (const e of (p.events || [])) out.push({ t: e.time_iso || e.time_utc || '', d: String(e.description || ''), loc: e.location || '' });
  if (!out.length && ti.latest_event) out.push({ t: ti.latest_event.time_iso || '', d: String(ti.latest_event.description || ''), loc: ti.latest_event.location || '' });
  return out; // newest first
}
const evAt = e => { const x = Date.parse(e && e.t); return isNaN(x) ? new Date().toISOString() : new Date(x).toISOString(); };
async function trackTick() {
  if (!process.env.TRACK17_KEY) return;
  const db = loadOrders(); const now = Date.now();
  const live = db.orders.filter(o => o.tracking && (o.status === 'packed' || o.status === 'sent' || o.status === 'pickup'));
  let changed = false;
  // numbers scanned before the key existed (or whose registration failed) are registered once, 40 at a time
  const unreg = live.filter(o => !o.reg17);
  for (let i = 0; i < unreg.length; i += 40) {
    const part = unreg.slice(i, i + 40);
    try {
      const r = await track17('register', part.map(o => ({ number: o.tracking })));
      const ok = new Set([...(((r.data || {}).accepted) || []).map(a => a.number), ...(((r.data || {}).rejected) || []).filter(x => /already|-18019901/i.test(JSON.stringify(x))).map(x => x.number)]);
      part.forEach(o => { if (ok.has(o.tracking)) { o.reg17 = true; changed = true; } });
    } catch (e) { console.log('track reg:', e.message); }
  }
  if (changed) saveOrders(db);
  for (let i = 0; i < live.length; i += 40) {
    const part = live.slice(i, i + 40);
    let r; try { r = await track17('gettrackinfo', part.map(o => ({ number: o.tracking }))); } catch (e) { console.log('track:', e.message); break; }
    for (const a of ((r.data || {}).accepted || [])) {
      const o = part.find(x => x.tracking === a.number); if (!o) continue;
      const ti = a.track_info || {}, st = ((ti.latest_status || {}).status) || '', evs = evList(ti), last = evs[0];
      if (!evs.length && st !== 'Delivered') continue;
      o.trackStatus = st; o.trackAt = new Date().toISOString(); changed = true;
      if (last) o.trackEvent = [last.d, last.loc].filter(Boolean).join(' · ').slice(0, 300);
      o.returning = evs.some(e => EV_RETURN.test(e.d)) || undefined;
      const acc = evs.slice().reverse().find(e => EV_ACCEPT.test(e.d)) || evs[evs.length - 1];
      const pick = evs.find(e => EV_PICKUP.test(e.d));
      const done = st === 'Delivered' || (last && EV_DONE.test(last.d));
      if (acc && !o.postAt) o.postAt = evAt(acc);          // the day Israel Post took the parcel: the 6-working-day count starts here
      // accepted by the post: packed → sent (any event at all means the post has the parcel)
      if (o.status === 'packed') { o.status = 'sent'; o.sentAt = o.sentAt || evAt(acc); await flowSend(db, o, 'sent'); }
      if (done && o.status !== 'done') {
        o.status = 'done'; o.doneAt = last ? evAt(last) : new Date().toISOString(); await flowSend(db, o, 'done');
      } else if (!done && !o.returning && (st === 'AvailableForPickup' || pick) && o.status !== 'pickup') {
        o.status = 'pickup'; o.pickupAt = o.pickupAt || evAt(pick || last); o.kind = 'pickup';
        if (!o.spot) { const src = pick || last; o.spot = String((src.d.split(' - ')[0] || '').replace(/\s+,/g, ',').trim() || src.loc || '').slice(0, 200); }
        await flowSend(db, o, 'pickup');
      }
      if (o.status === 'pickup' && !o.returning && o.pickupAt && now - Date.parse(o.pickupAt) > 5 * 864e5) await flowSend(db, o, 'remind');
    }
  }
  if (await checkTick(db)) changed = true;
  if (changed) saveOrders(db);
}

/* Working days in Israel: Sunday–Thursday, minus the holidays, read from the Hebrew calendar so no yearly list is needed:
   Rosh Hashana (1–2 Tishri), Yom Kippur (10), Sukkot (15), Simchat Torah (22), Pesach (15 and 21 Nisan), Shavuot (6 Sivan),
   and Independence Day (5 Iyar, moved the way the law moves it). */
const HEB = new Intl.DateTimeFormat('en-u-ca-hebrew', { day: 'numeric', month: 'long', timeZone: 'Asia/Jerusalem' });
const DOW = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'Asia/Jerusalem' });
function hebDay(t) { const p = HEB.formatToParts(t); return { d: +p.find(x => x.type === 'day').value, m: p.find(x => x.type === 'month').value }; }
function isWorkday(t) {
  const w = DOW.format(t); if (w === 'Fri' || w === 'Sat') return false;
  const { d, m } = hebDay(t);
  if (m === 'Tishri' && [1, 2, 10, 15, 22].includes(d)) return false;
  if (m === 'Nisan' && (d === 15 || d === 21)) return false;
  if (m === 'Sivan' && d === 6) return false;
  if (m === 'Iyar' && d >= 3 && d <= 6) {           // Independence Day
    const five = new Date(t.getTime() + (5 - d) * 864e5), w5 = DOW.format(five);
    const day = w5 === 'Fri' ? 4 : w5 === 'Sat' ? 3 : w5 === 'Mon' ? 6 : 5;
    if (d === day) return false;
  }
  return true;
}
/* working days counted after the day the post took the parcel, up to and including today */
function workdaysSince(iso, now) {
  const start = Date.parse(iso); if (isNaN(start)) return 0;
  let n = 0; for (let t = start + 864e5; t <= now + 1; t += 864e5) if (isWorkday(new Date(t))) n++;
  return n;
}
const CHECK_AFTER = 6, CHECK2_AFTER = 12;
/* one gentle message, 6 working days after Israel Post accepted the parcel, only if it has not been collected yet.
   Sent on a working day around 10:00 Israel time; never for a parcel on its way back to us. */
async function checkTick(db) {
  if (!autoOn(db, 'check') && !autoOn(db, 'check2')) return false;
  const now = Date.now(), nowD = new Date(now);
  const hour = +new Intl.DateTimeFormat('en-US', { hour: 'numeric', hour12: false, timeZone: 'Asia/Jerusalem' }).format(nowD);
  /* (owner, 29.12.2026) sent at 10:00 in the morning: the tracker runs every 2 hours, so exactly one run lands in 10:00–12:00 */
  if (!isWorkday(nowD) || hour < 10 || hour >= 12) return false;
  let changed = false;
  for (const o of db.orders) {
    const from = o.postAt || o.sentAt;
    if (!o.tracking || !from || o.returning || !(o.status === 'sent' || o.status === 'pickup')) continue;
    if (now - Date.parse(from) > 45 * 864e5) continue;   // very old parcels are handled by hand
    const wd = workdaysSince(from, now);
    if (wd < CHECK_AFTER) continue;
    /* (owner, 29.12.2026) a second one after 12 working days, only if the parcel is still not collected.
       A parcel already 12+ days out when the switches go on gets only the second one, not two messages on two days. */
    const k = wd >= CHECK2_AFTER && autoOn(db, 'check2') ? 'check2' : 'check';
    if (!autoOn(db, k)) continue;
    if (await flowSend(db, o, k)) changed = true; else if ((o.log || []).some(x => x.k === k)) changed = true;
  }
  return changed;
}

/* PayPal pulled every 10 minutes, so a new order appears (and gets its "received" message) without pressing anything */
async function autoSyncTick() {
  if (!(process.env.PAYPAL_CLIENT_ID && process.env.PAYPAL_SECRET)) return;
  try {
    const found = (await paypalSales(3)).map(asOrder).filter(Boolean);
    const db = loadOrders(); db.meta = db.meta || {};
    const have = new Set(db.orders.map(o => o.id)); const fresh = found.filter(o => !have.has(o.id));
    fresh.forEach(o => db.orders.push(o));
    numberOrders(db); db.meta.lastAutoSync = new Date().toISOString(); saveOrders(db);
    for (const o of fresh) await flowSend(db, o, 'recv');
    if (fresh.length) saveOrders(db);
  } catch (e) { console.log('autosync:', e.message); }
}
if (process.env.NODE_ENV === 'production' || process.env.RENDER || process.env.ORDERS_AUTO === '1') {
  setInterval(autoSyncTick, 10 * 60 * 1000); setTimeout(autoSyncTick, 60 * 1000);
  setInterval(trackTick, 2 * 60 * 60 * 1000); setTimeout(trackTick, 3 * 60 * 1000);
}

// API 404 — return proper JSON 404 for unknown /api/* routes
// so they don't fall through to the SPA HTML fallback below.
app.use('/api', (req, res) => {
  res.status(404).json({ success: false, error: 'Not Found', path: req.path });
});

// SPA fallback (per-site)
app.use((req, res) => {
  var dir = isPapasol(req) ? PAPASOL_DIR : path.join(__dirname, 'public');
  res.sendFile(path.join(dir, 'index.html'));
});

app.listen(PORT, () => {
  console.log(`\n🔐 הצופן הסודי — Server running on port ${PORT}`);
  console.log(`🌐 http://localhost:${PORT}\n`);
});
