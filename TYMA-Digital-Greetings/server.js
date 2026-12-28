require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const multer = require('multer');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'receipts');
const DB_FILE = path.join(DATA_DIR, 'tyma-data.json');
const ORG = 'THE YOUNG MUSLIM ASSOCIATION';
const ZONE = 'OYO-OGBOMOSHO ZONE';
const TEXT_PRICE = Number(process.env.TEXT_PRICE || 50);
const CALL_PRICE = Number(process.env.CALL_PRICE || 100);
const CAMP_EDITION = process.env.CAMP_EDITION || `Camp Edition ${new Date().getFullYear()}`;
const SESSION_HOURS = 12;

let SECRET = process.env.SESSION_SECRET || '';
if (!SECRET) {
  SECRET = crypto.randomBytes(48).toString('hex');
  console.warn('SESSION_SECRET is not set. A temporary secret was generated; admin sessions end on restart. Set SESSION_SECRET in production.');
}

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const blank = () => ({ admins: [], sessions: [], receipts: [], pins: [], greetings: [], announcements: [], templates: [], categories: [], activity: [], security: [], seeded: {} });

let db;
try {
  db = fs.existsSync(DB_FILE) ? JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) : blank();
} catch (e) {
  console.error('TYMA data file is invalid:', e.message);
  process.exit(1);
}
for (const [k, v] of Object.entries(blank())) {
  if (k === 'seeded') { db.seeded = db.seeded || {}; continue; }
  if (!Array.isArray(db[k])) db[k] = v;
}

let writeChain = Promise.resolve();
function save() {
  const snapshot = JSON.stringify(db, null, 2);
  writeChain = writeChain.then(() => {
    const tmp = DB_FILE + '.tmp';
    fs.writeFileSync(tmp, snapshot, { mode: 0o600 });
    fs.renameSync(tmp, DB_FILE);
  });
  return writeChain;
}

const id = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const clean = v => String(v ?? '').trim();
const phone = v => clean(v).replace(/[^0-9+]/g, '');
const safe = v => String(v ?? '').replace(/[\r\n,]/g, ' ');
const refFor = greetingId => greetingId.replace(/-/g, '').slice(0, 10).toUpperCase();

const config = () => ({
  organisation: ORG,
  shortName: 'TYMA',
  zone: ZONE,
  campEdition: CAMP_EDITION,
  account: process.env.PAYMENT_ACCOUNT || '8101170812',
  bank: process.env.PAYMENT_BANK || 'OPay',
  accountName: process.env.PAYMENT_NAME || "Saheed Mus'ab",
  textPrice: TEXT_PRICE,
  callPrice: CALL_PRICE,
  support1: process.env.SUPPORT_PHONE_1 || '08101170812',
  support2: process.env.SUPPORT_PHONE_2 || '07064216461'
});

function log(uid, action, details = {}) {
  db.activity.unshift({ id: id(), uid: uid || 'system', action, details, createdAt: now() });
  db.activity = db.activity.slice(0, 5000);
}
function security(login, success, role, event, req) {
  db.security.unshift({ id: id(), login, success, role: role || '', event, userAgent: req.get('user-agent') || 'unknown', createdAt: now() });
  db.security = db.security.slice(0, 3000);
}

function tokenFor(admin) {
  const sid = id();
  const expiresAt = Date.now() + SESSION_HOURS * 60 * 60 * 1000;
  const payload = Buffer.from(JSON.stringify({ sid, uid: admin.id, exp: expiresAt })).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
  db.sessions = db.sessions.filter(s => s.expiresAt > Date.now());
  db.sessions.push({ sid, uid: admin.id, expiresAt });
  return payload + '.' + sig;
}

function verifyToken(token) {
  if (!token) return null;
  const [p, s] = token.split('.');
  if (!p || !s) return null;
  const expected = crypto.createHmac('sha256', SECRET).update(p).digest();
  let got;
  try { got = Buffer.from(s, 'base64url'); } catch { return null; }
  if (got.length !== expected.length || !crypto.timingSafeEqual(got, expected)) return null;
  try {
    const x = JSON.parse(Buffer.from(p, 'base64url').toString());
    if (x.exp < Date.now() || !db.sessions.some(z => z.sid === x.sid && z.uid === x.uid && z.expiresAt > Date.now())) return null;
    const a = db.admins.find(z => z.id === x.uid && z.active);
    return a ? { ...a, sid: x.sid } : null;
  } catch { return null; }
}

function auth(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const a = verifyToken(token);
  if (!a) return res.status(401).json({ error: 'Please sign in again.' });
  req.admin = a;
  next();
}
const roles = (...allowed) => (req, res, next) =>
  allowed.includes(req.admin.role) ? next() : res.status(403).json({ error: 'You do not have permission for this action.' });
const MANAGERS = ['SUPER_ADMIN', 'ADMIN'];

// Admin credentials are intentionally defined in this server-side file as requested.
// Keep this repository private. Passwords are hashed before being written to the data store.
const ADMIN_ACCOUNTS=[
 {login:'admin111@g.ma.tyma',role:'SUPER_ADMIN',name:'TYMA Overall Admin 1',password:'TYMA@ADMİN1'},
 {login:'admin222@g.ma.tyma',role:'SUPER_ADMIN',name:'TYMA Overall Admin 2',password:'TYMA@ADMIN@'},
 {login:'adminmanage@tyma',role:'ADMIN',name:'TYMA Administrator',password:'manager@tyma1'},
 {login:'register@tyma',role:'OFFICER',name:'TYMA Registration Officer',password:'registertyma@1'}
];

async function seedAdmins() {
  for (const { login, role, name, password } of ADMIN_ACCOUNTS) {
    let a = db.admins.find(x => x.login === login);
    const hash = await bcrypt.hash(password, 12);
    if (a) {
      a.passwordHash = hash; a.active = true; a.role = role; a.name = name;
    } else {
      db.admins.push({ id: id(), login, email: login, name, role, active: true, passwordHash: hash, createdAt: now() });
    }
  }
  await save();
}

app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '3mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(ROOT, 'public')));

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${path.extname(file.originalname).toLowerCase().slice(0, 8)}`)
});
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(file.mimetype);
    cb(ok ? null : new Error('Upload a JPG, PNG, WEBP or PDF receipt.'), ok);
  }
});

// ---------- Health and public config ----------
app.get('/api/health', (req, res) => res.json({ ok: true, service: 'TYMA Digital Greetings', version: '5.0.0', database: 'single-file-json', storage: DATA_DIR }));
app.get('/api/config', (req, res) => res.json(config()));
app.get('/admin', (req, res) => res.redirect('/admin.html'));

// ---------- Authentication ----------
app.post('/api/auth/login', rateLimit({ windowMs: 15 * 60 * 1000, limit: 12 }), async (req, res) => {
  const login = clean(req.body.login || req.body.email).toLowerCase();
  const password = clean(req.body.password);
  const a = db.admins.find(x => x.login === login && x.active);
  if (!a || !await bcrypt.compare(password, a.passwordHash)) {
    security(login, false, '', 'LOGIN_FAILED', req);
    await save();
    return res.status(401).json({ error: 'Incorrect login or password.' });
  }
  const token = tokenFor(a);
  security(login, true, a.role, 'LOGIN_SUCCESS', req);
  log(a.id, 'LOGIN', { login });
  await save();
  res.json({ token, admin: { uid: a.id, name: a.name, email: a.email, login: a.login, role: a.role } });
});
app.get('/api/auth/me', auth, (req, res) => res.json({ admin: { uid: req.admin.id, name: req.admin.name, email: req.admin.email, login: req.admin.login, role: req.admin.role } }));
app.post('/api/auth/logout', auth, async (req, res) => {
  db.sessions = db.sessions.filter(s => s.sid !== req.admin.sid);
  log(req.admin.id, 'LOGOUT');
  await save();
  res.json({ ok: true });
});

// ---------- Parent receipts and PINs ----------
app.post('/api/receipts', upload.single('receipt'), async (req, res) => {
  try {
    const camperName = clean(req.body.camperName), parentName = clean(req.body.parentName);
    const parentPhone = phone(req.body.phone), serviceType = req.body.serviceType === 'CALL' ? 'CALL' : 'TEXT';
    if (!camperName || !parentName || !parentPhone || !req.file) {
      return res.status(400).json({ error: 'Complete the form and attach the receipt.' });
    }
    const amount = serviceType === 'CALL' ? CALL_PRICE : TEXT_PRICE;
    const r = {
      id: id(), camperName, parentName, phone: parentPhone, serviceType, expectedAmount: amount,
      receiptFile: req.file.filename, receiptOriginalName: path.basename(req.file.originalname),
      status: 'PENDING', createdAt: now()
    };
    db.receipts.unshift(r);
    await save();
    res.json({ ok: true, receiptId: r.id, status: r.status, message: 'Receipt saved. TYMA staff must verify the transfer directly in OPay before issuing a PIN.' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Receipt could not be saved.' });
  }
});

const newPin = () => String(crypto.randomInt(100000, 1000000));
async function createPin(camperName, serviceType, source, uid, extra = {}) {
  let pin;
  for (let n = 0; n < 20; n++) {
    const candidate = newPin();
    let duplicate = false;
    for (const existing of db.pins) {
      if (await bcrypt.compare(candidate, existing.pinHash)) { duplicate = true; break; }
    }
    if (!duplicate) {
      pin = candidate;
      db.pins.push({
        id: id(), pinHash: await bcrypt.hash(pin, 10), camperName, serviceType, source, status: 'UNUSED',
        parentName: extra.parentName || '', parentPhone: extra.parentPhone || '', receiptId: extra.receiptId || '',
        createdBy: uid || 'system', createdAt: now(), usedAt: null
      });
      break;
    }
  }
  if (!pin) throw new Error('Could not generate a unique PIN. Try again.');
  return pin;
}

app.post('/api/pins/redeem', rateLimit({ windowMs: 15 * 60 * 1000, limit: 20 }), async (req, res) => {
  const pin = clean(req.body.pin), name = clean(req.body.name);
  if (!/^\d{6}$/.test(pin) || !name) return res.status(400).json({ error: 'Enter your six-digit PIN and full name.' });
  for (const p of db.pins) {
    if (p.status === 'UNUSED' && await bcrypt.compare(pin, p.pinHash)) {
      p.status = 'USED'; p.usedAt = now(); p.redeemedBy = name;
      await save();
      return res.json({ ok: true, camperName: p.camperName });
    }
  }
  res.status(404).json({ error: 'PIN is invalid or has already been used.' });
});

// ---------- Greetings ----------
app.post('/api/greetings', async (req, res) => {
  const pin = clean(req.body.pin), sender = clean(req.body.sender), recipient = clean(req.body.recipient), message = clean(req.body.message);
  if (!pin || !sender || !message) return res.status(400).json({ error: 'Complete the greeting.' });
  if (sender.length > 80 || recipient.length > 80 || message.length > 600) {
    return res.status(400).json({ error: 'Please shorten the names or the message.' });
  }
  let p = null;
  for (const candidate of db.pins) {
    if (candidate.status === 'USED' && await bcrypt.compare(pin, candidate.pinHash)) { p = candidate; break; }
  }
  if (!p) return res.status(403).json({ error: 'This PIN session is not authorised.' });
  const greetingId = id();
  const g = {
    id: greetingId, ref: refFor(greetingId), pinHash: p.pinHash, sender, recipient, message,
    templateId: clean(req.body.templateId).slice(0, 64), occasion: clean(req.body.occasion).slice(0, 80),
    category: clean(req.body.category).slice(0, 80), arabic: clean(req.body.arabic).slice(0, 160), createdAt: now()
  };
  db.greetings.unshift(g);
  await save();
  res.json({ ok: true, id: g.id, ref: g.ref, createdAt: g.createdAt });
});

// ---------- Announcements ----------
const PRIORITIES = ['NORMAL', 'IMPORTANT', 'URGENT'];
const ANN_STATUSES = ['DRAFT', 'PUBLISHED', 'ARCHIVED'];
function publishDate(v) {
  if (!v) return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw new Error('The publish date is not valid.');
  return d.toISOString();
}
app.get('/api/announcements', (req, res) =>
  res.json(db.announcements.filter(a => a.status === 'PUBLISHED' && (!a.publishAt || new Date(a.publishAt).getTime() <= Date.now()))));
app.get('/api/admin/announcements', auth, (req, res) => res.json(db.announcements));
app.post('/api/admin/announcements', auth, roles(...MANAGERS), async (req, res) => {
  const title = clean(req.body.title), body = clean(req.body.body);
  if (!title || !body) return res.status(400).json({ error: 'Title and announcement text are required.' });
  let publishAt;
  try { publishAt = publishDate(req.body.publishAt); } catch (e) { return res.status(400).json({ error: e.message }); }
  const a = {
    id: id(), title, body,
    priority: PRIORITIES.includes(req.body.priority) ? req.body.priority : 'NORMAL',
    status: ANN_STATUSES.includes(req.body.status) ? req.body.status : 'DRAFT',
    publishAt, createdBy: req.admin.id, createdAt: now(), updatedAt: now()
  };
  db.announcements.unshift(a);
  log(req.admin.id, 'ANNOUNCEMENT_CREATED', { id: a.id, title });
  await save();
  res.json({ ok: true, id: a.id });
});
app.patch('/api/admin/announcements/:id', auth, roles(...MANAGERS), async (req, res) => {
  const a = db.announcements.find(x => x.id === req.params.id);
  if (!a) return res.status(404).json({ error: 'Announcement not found.' });
  for (const k of ['title', 'body']) if (req.body[k] !== undefined) a[k] = clean(req.body[k]);
  if (req.body.priority) a.priority = PRIORITIES.includes(req.body.priority) ? req.body.priority : 'NORMAL';
  if (req.body.status) a.status = ANN_STATUSES.includes(req.body.status) ? req.body.status : 'DRAFT';
  if (req.body.publishAt !== undefined) {
    try { a.publishAt = publishDate(req.body.publishAt); } catch (e) { return res.status(400).json({ error: e.message }); }
  }
  a.updatedAt = now();
  log(req.admin.id, 'ANNOUNCEMENT_UPDATED', { id: a.id });
  await save();
  res.json({ ok: true });
});
app.delete('/api/admin/announcements/:id', auth, roles(...MANAGERS), async (req, res) => {
  db.announcements = db.announcements.filter(x => x.id !== req.params.id);
  log(req.admin.id, 'ANNOUNCEMENT_DELETED', { id: req.params.id });
  await save();
  res.json({ ok: true });
});

// ---------- Greeting categories ----------
const STARTER_CATEGORIES = ['Welcome to Camp', 'Eid Mubarak', 'Friendship', 'Appreciation', 'Congratulations', 'Best Camper', 'Achievement Award', 'Thank You', 'Islamic Reminders', 'Camp Memories'];
function categoryList(includeAll) {
  return db.categories.map(c => ({
    id: c.id,
    name: c.name,
    templateCount: db.templates.filter(t => t.category === c.name && (includeAll || t.active)).length
  }));
}
app.get('/api/categories', (req, res) => res.json(categoryList(false)));
app.get('/api/admin/categories', auth, (req, res) => res.json(categoryList(true)));
app.post('/api/admin/categories', auth, roles(...MANAGERS), async (req, res) => {
  const name = clean(req.body.name);
  if (!name || name.length > 60) return res.status(400).json({ error: 'Enter a category name of up to 60 characters.' });
  if (db.categories.some(c => c.name.toLowerCase() === name.toLowerCase())) return res.status(409).json({ error: 'That category already exists.' });
  const c = { id: id(), name, createdAt: now() };
  db.categories.push(c);
  log(req.admin.id, 'CATEGORY_CREATED', { name });
  await save();
  res.json({ ok: true, id: c.id });
});
app.patch('/api/admin/categories/:id', auth, roles(...MANAGERS), async (req, res) => {
  const c = db.categories.find(x => x.id === req.params.id);
  if (!c) return res.status(404).json({ error: 'Category not found.' });
  const name = clean(req.body.name);
  if (!name || name.length > 60) return res.status(400).json({ error: 'Enter a category name of up to 60 characters.' });
  if (db.categories.some(x => x.id !== c.id && x.name.toLowerCase() === name.toLowerCase())) return res.status(409).json({ error: 'That category already exists.' });
  const old = c.name;
  c.name = name;
  for (const t of db.templates) if (t.category === old) t.category = name;
  log(req.admin.id, 'CATEGORY_RENAMED', { from: old, to: name });
  await save();
  res.json({ ok: true });
});
app.delete('/api/admin/categories/:id', auth, roles(...MANAGERS), async (req, res) => {
  const c = db.categories.find(x => x.id === req.params.id);
  if (!c) return res.status(404).json({ error: 'Category not found.' });
  if (db.templates.some(t => t.category === c.name)) {
    return res.status(409).json({ error: 'Move or delete the templates in this category first.' });
  }
  db.categories = db.categories.filter(x => x.id !== c.id);
  log(req.admin.id, 'CATEGORY_DELETED', { name: c.name });
  await save();
  res.json({ ok: true });
});

// ---------- Greeting templates ----------
const STARTER_TEMPLATES = [
  ['Welcome to Camp', 'Welcome to Camp', 'A warm welcome for new campers and their families.', 'أَهْلًا وَسَهْلًا بِكُمْ', 'May Allah make this camp a place of beneficial knowledge, good character and beautiful friendships.'],
  ['Eid Mubarak', 'Eid Mubarak', 'A festive Eid greeting full of joy and barakah.', 'عِيدٌ مُبَارَكٌ', 'Eid Mubarak! May Allah accept your good deeds and fill your days with joy and barakah.'],
  ['Friendship', 'Friendship', 'For a friend who makes every journey brighter.', 'وَأَلَّفَ بَيْنَ قُلُوبِهِمْ', 'A good friend makes every journey brighter. May Allah keep our friendship sincere and full of goodness.'],
  ['Appreciation', 'Appreciation', 'Show gratitude for kindness and support.', 'جَزَاكَ اللَّهُ خَيْرًا', 'Jazakumullahu khairan for your kindness. May Allah reward you abundantly.'],
  ['Congratulations', 'Congratulations', 'Celebrate an achievement and a new beginning.', 'مَبْرُوكَ', 'Congratulations! May this achievement be the beginning of even greater goodness.'],
  ['Best Camper', 'Best Camper', 'Recognise effort, kindness and good manners.', 'بَارَكَ اللَّهُ فِيكَ', 'Your effort, kindness and good manners made camp special. Keep shining!'],
  ['Achievement Award', 'Achievement Award', 'For progress, excellence and good character.', 'مَاشَاءَ اللَّهُ', 'Celebrate your progress. May Allah increase you in beneficial knowledge and excellent character.'],
  ['Thank You', 'Thank You', 'A simple, sincere thank-you note.', 'شُكْرًا وَجَزَاكَ اللَّهُ خَيْرًا', 'Thank you for making camp memorable. May Allah bless you always.'],
  ['Islamic Reminders', 'Islamic Reminders', 'A gentle reminder to stay close to Allah.', 'اذْكُرُوا اللَّهَ ذِكْرًا كَثِيرًا', 'Remember Allah often, keep your intentions sincere and let kindness guide your actions.'],
  ['Camp Memories', 'Camp Memories', 'Keep the memories of camp close to the heart.', 'جَمَعَنَا اللَّهُ عَلَى خَيْرٍ', 'The memories we make together are gifts to treasure. May Allah reunite us upon goodness.']
];

// Seed once per database, so an administrator who deletes a template is not overridden on restart.
db.seeded = db.seeded || {};
if (!db.seeded.categories) {
  for (const name of STARTER_CATEGORIES) {
    if (!db.categories.some(c => c.name === name)) db.categories.push({ id: id(), name, createdAt: now() });
  }
  for (const t of db.templates) {
    if (t.category && !db.categories.some(c => c.name === t.category)) db.categories.push({ id: id(), name: t.category, createdAt: now() });
  }
  db.seeded.categories = true;
}
if (!db.seeded.templates) {
  if (!db.templates.length) {
    db.templates = STARTER_TEMPLATES.map(([name, category, description, arabic, content]) => ({
      id: id(), name, category, description, arabic, content, active: true, createdAt: now(), updatedAt: now()
    }));
  }
  db.seeded.templates = true;
}
// Older templates had no description or Arabic line; give them empty values so the portal can edit them.
for (const t of db.templates) {
  if (t.description === undefined) t.description = '';
  if (t.arabic === undefined) t.arabic = '';
  if (!t.category) t.category = STARTER_CATEGORIES[0];
}

function templateInput(body, current = {}) {
  const pick = (k) => (body[k] !== undefined ? clean(body[k]) : clean(current[k]));
  const name = pick('name'), description = pick('description'), category = pick('category');
  const content = pick('content'), arabic = pick('arabic');
  if (!name || name.length > 80) return { error: 'Enter a template title of up to 80 characters.' };
  if (description.length > 240) return { error: 'The description must be 240 characters or fewer.' };
  if (!content || content.length > 600) return { error: 'The template message is required and must be 600 characters or fewer.' };
  if (arabic.length > 160) return { error: 'The Arabic line must be 160 characters or fewer.' };
  if (!db.categories.some(c => c.name === category)) return { error: 'Choose an existing greeting category.' };
  return { data: { name, description, category, content, arabic } };
}

app.get('/api/templates', (req, res) => {
  const category = clean(req.query.category);
  res.json(db.templates
    .filter(t => t.active && (!category || t.category === category))
    .map(({ id, name, category, description, arabic, content }) => ({ id, name, category, description, arabic, content })));
});
app.get('/api/admin/templates', auth, (req, res) => res.json(db.templates));
app.post('/api/admin/templates', auth, roles(...MANAGERS), async (req, res) => {
  const input = templateInput(req.body);
  if (input.error) return res.status(400).json({ error: input.error });
  const t = { id: id(), ...input.data, active: req.body.active !== false, createdBy: req.admin.id, createdAt: now(), updatedAt: now() };
  db.templates.unshift(t);
  log(req.admin.id, 'TEMPLATE_CREATED', { name: t.name });
  await save();
  res.json({ ok: true, id: t.id });
});
app.patch('/api/admin/templates/:id', auth, roles(...MANAGERS), async (req, res) => {
  const t = db.templates.find(x => x.id === req.params.id);
  if (!t) return res.status(404).json({ error: 'Template not found.' });
  const input = templateInput(req.body, t);
  if (input.error) return res.status(400).json({ error: input.error });
  Object.assign(t, input.data);
  if (req.body.active !== undefined) t.active = !!req.body.active;
  t.updatedAt = now();
  log(req.admin.id, 'TEMPLATE_UPDATED', { name: t.name, active: t.active });
  await save();
  res.json({ ok: true });
});
app.delete('/api/admin/templates/:id', auth, roles(...MANAGERS), async (req, res) => {
  const t = db.templates.find(x => x.id === req.params.id);
  db.templates = db.templates.filter(x => x.id !== req.params.id);
  if (t) log(req.admin.id, 'TEMPLATE_DELETED', { name: t.name });
  await save();
  res.json({ ok: true });
});

// ---------- Greeting cards (admin export) ----------
app.get('/api/admin/greetings', auth, roles(...MANAGERS), (req, res) => {
  const templates = new Map(db.templates.map(t => [t.id, t]));
  res.json(db.greetings.map(g => {
    const t = templates.get(g.templateId);
    return {
      id: g.id,
      ref: g.ref || refFor(g.id),
      sender: g.sender,
      recipient: g.recipient,
      message: g.message,
      occasion: g.occasion || (t ? t.name : ''),
      category: g.category || (t ? t.category : ''),
      arabic: g.arabic || (t ? t.arabic || '' : ''),
      templateId: g.templateId || '',
      createdAt: g.createdAt
    };
  }));
});
app.post('/api/admin/greetings/export-log', auth, roles(...MANAGERS), async (req, res) => {
  const count = Math.max(0, Math.min(100000, Number(req.body.count) || 0));
  const format = req.body.format === 'PNG' ? 'PNG' : 'JPG';
  log(req.admin.id, 'GREETINGS_EXPORTED', { count, format });
  await save();
  res.json({ ok: true });
});

// ---------- Overview, registrations, verification ----------
app.get('/api/admin/overview', auth, (req, res) => {
  const p = db.pins, r = db.receipts, g = db.greetings;
  res.json({
    pinsTotal: p.length,
    pinsUnused: p.filter(x => x.status === 'UNUSED').length,
    pinsUsed: p.filter(x => x.status === 'USED').length,
    receiptsPending: r.filter(x => x.status === 'PENDING').length,
    greetings: g.length,
    templatesActive: db.templates.filter(t => t.active).length,
    announcementsPublished: db.announcements.filter(a => a.status === 'PUBLISHED').length
  });
});
app.get('/api/admin/receipts', auth, roles(...MANAGERS), (req, res) =>
  res.json(db.receipts.map(({ receiptFile, ...r }) => ({ ...r, previewUrl: `/api/admin/receipts/${r.id}/file` }))));
app.get('/api/admin/receipts/:id', auth, roles(...MANAGERS), (req, res) => {
  const r = db.receipts.find(x => x.id === req.params.id);
  if (!r) return res.status(404).json({ error: 'Receipt not found.' });
  res.json({ ...r, previewUrl: `/api/admin/receipts/${r.id}/file` });
});
app.get('/api/admin/receipts/:id/file', auth, roles(...MANAGERS), (req, res) => {
  const r = db.receipts.find(x => x.id === req.params.id);
  if (!r) return res.sendStatus(404);
  const f = path.join(UPLOAD_DIR, path.basename(r.receiptFile || ''));
  if (!fs.existsSync(f)) return res.status(404).send('Receipt file unavailable');
  res.sendFile(f);
});
app.post('/api/admin/receipts/:id/approve', auth, roles(...MANAGERS), async (req, res) => {
  const r = db.receipts.find(x => x.id === req.params.id);
  if (!r) return res.status(404).json({ error: 'Receipt not found.' });
  if (r.status !== 'PENDING') return res.status(409).json({ error: 'This receipt has already been reviewed.' });
  const pin = await createPin(r.camperName, r.serviceType, 'TRANSFER', req.admin.id, { parentName: r.parentName, parentPhone: r.phone, receiptId: r.id });
  r.status = 'APPROVED'; r.approvedAt = now(); r.approvedBy = req.admin.id; r.pinIssuedAt = now();
  log(req.admin.id, 'RECEIPT_APPROVED', { receiptId: r.id, camperName: r.camperName });
  await save();
  const base = `${req.protocol}://${req.get('host')}`;
  res.json({ ok: true, pin, camperName: r.camperName, parentName: r.parentName, phone: r.phone, serviceType: r.serviceType, callUrl: `${base}/call.html?pin=${pin}` });
});
app.post('/api/admin/receipts/:id/reject', auth, roles(...MANAGERS), async (req, res) => {
  const r = db.receipts.find(x => x.id === req.params.id);
  if (!r) return res.status(404).json({ error: 'Receipt not found.' });
  if (r.status !== 'PENDING') return res.status(409).json({ error: 'Receipt has already been reviewed.' });
  r.status = 'REJECTED'; r.rejectedAt = now(); r.rejectedBy = req.admin.id;
  log(req.admin.id, 'RECEIPT_REJECTED', { receiptId: r.id });
  await save();
  res.json({ ok: true });
});

// ---------- PINs ----------
app.post('/api/admin/pins', auth, roles('SUPER_ADMIN', 'ADMIN', 'OFFICER'), async (req, res) => {
  const camperName = clean(req.body.camperName);
  const serviceType = req.body.serviceType === 'CALL' ? 'CALL' : 'TEXT';
  const source = req.admin.role === 'OFFICER' ? 'CASH' : (req.body.source === 'TRANSFER' ? 'TRANSFER' : 'CASH');
  if (!camperName) return res.status(400).json({ error: 'Enter camper name.' });
  const pin = await createPin(camperName, serviceType, source, req.admin.id);
  log(req.admin.id, 'PIN_ISSUED', { camperName, source, serviceType });
  await save();
  res.json({ ok: true, pin, camperName });
});
app.get('/api/admin/pins', auth, (req, res) =>
  res.json(db.pins.map(p => ({ id: p.id, camperName: p.camperName, source: p.source, status: p.status, serviceType: p.serviceType, createdAt: p.createdAt, usedAt: p.usedAt }))));

// ---------- Administrator accounts, security and activity ----------
app.get('/api/admin/admins', auth, roles('SUPER_ADMIN'), (req, res) =>
  res.json(db.admins.map(a => ({ id: a.id, name: a.name, email: a.email, login: a.login, role: a.role, active: a.active }))));
app.post('/api/admin/admins', auth, roles('SUPER_ADMIN'), async (req, res) => {
  const name = clean(req.body.name), login = clean(req.body.email).toLowerCase(), password = clean(req.body.password);
  const role = ['ADMIN', 'OFFICER'].includes(req.body.role) ? req.body.role : 'OFFICER';
  if (!name || !login || password.length < 12) return res.status(400).json({ error: 'Enter name, login and a password of at least 12 characters.' });
  if (db.admins.some(a => a.login === login)) return res.status(409).json({ error: 'That login already exists.' });
  const a = { id: id(), name, login, email: login, role, active: true, passwordHash: await bcrypt.hash(password, 12), createdAt: now() };
  db.admins.push(a);
  log(req.admin.id, 'ADMIN_CREATED', { login, role });
  await save();
  res.json({ ok: true, id: a.id });
});
app.post('/api/admin/admins/:id/toggle', auth, roles('SUPER_ADMIN'), async (req, res) => {
  const a = db.admins.find(x => x.id === req.params.id);
  if (!a || a.role === 'SUPER_ADMIN') return res.status(404).json({ error: 'Admin not found or cannot be changed.' });
  a.active = !a.active;
  db.sessions = db.sessions.filter(s => s.uid !== a.id);
  log(req.admin.id, 'ADMIN_TOGGLED', { login: a.login, active: a.active });
  await save();
  res.json({ ok: true, active: a.active });
});
app.get('/api/admin/security', auth, roles('SUPER_ADMIN'), (req, res) => res.json(db.security.slice(0, 500)));
app.get('/api/admin/activity', auth, roles('SUPER_ADMIN'), (req, res) => res.json(db.activity.slice(0, 500)));

// ---------- Reports and export ----------
app.get('/api/admin/export.csv', auth, roles(...MANAGERS), (req, res) => {
  const rows = [
    ['Camper', 'Parent', 'Phone', 'Package', 'Amount', 'Status', 'Created'],
    ...db.receipts.map(r => [r.camperName, r.parentName, r.phone, r.serviceType, r.expectedAmount, r.status, r.createdAt]),
    ...db.pins.map(p => [p.camperName, '', '', p.serviceType, p.serviceType === 'CALL' ? CALL_PRICE : TEXT_PRICE, p.status, p.createdAt])
  ];
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="tyma-register.csv"');
  res.send(rows.map(row => row.map(v => '"' + safe(v).replace(/"/g, '""') + '"').join(',')).join('\n'));
});
app.get('/api/admin/reports', auth, roles(...MANAGERS), (req, res) => {
  const p = db.pins, r = db.receipts, g = db.greetings, approved = r.filter(x => x.status === 'APPROVED');
  const daily = {};
  for (const x of [...p, ...g]) {
    const day = String(x.createdAt || now()).slice(0, 10);
    daily[day] ??= { date: day, pins: 0, greetings: 0 };
    if (x.pinHash && !x.message) daily[day].pins++;
    if (x.message) daily[day].greetings++;
  }
  res.json({
    pinsTotal: p.length,
    pinsUnused: p.filter(x => x.status === 'UNUSED').length,
    pinsUsed: p.filter(x => x.status === 'USED').length,
    receiptsTotal: r.length,
    receiptsPending: r.filter(x => x.status === 'PENDING').length,
    receiptsApproved: approved.length,
    receiptsRejected: r.filter(x => x.status === 'REJECTED').length,
    revenueNgn: approved.reduce((n, x) => n + Number(x.expectedAmount || 0), 0),
    textPackages: approved.filter(x => x.serviceType === 'TEXT').length,
    callPackages: approved.filter(x => x.serviceType === 'CALL').length,
    greetings: g.length,
    activityCount: db.activity.length,
    daily: Object.values(daily).sort((a, b) => a.date.localeCompare(b.date)).slice(-30)
  });
});

// Unknown API routes return JSON, never the HTML page.
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));
app.use((err, req, res, next) => {
  console.error(err);
  res.status(400).json({ error: err.message || 'Something went wrong.' });
});

seedAdmins()
  .then(() => save())
  .then(() => app.listen(PORT, () => console.log(`TYMA Digital Greetings v5 running on ${PORT}; JSON store: ${DB_FILE}`)))
  .catch(e => { console.error('Startup failed:', e); process.exit(1); });
