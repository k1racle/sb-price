// SARKISIAN price server: витрина, админка, PDF, рассылка.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

// --- .env ---
const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}

const express = require('express');
const multer = require('multer');
const { db, getCatalog, getSettings, getSetting, setSetting, DEFAULT_SETTINGS } = require('./src/db');
const { ensureSeeded } = require('./src/seed');
const { getTextOverrides, getEditableFields, saveTexts } = require('./src/texts');
const { getPricing, computeOrder, priceFor, tierFor } = require('./src/pricing');
const { generateOrderPdf, generatePricePdf, PDF_DIR } = require('./src/pdf');
const { sendToManager, sendTelegramText, sendMaxText, sendEmailText, proxiedFetch, tgProxy } = require('./src/send');

ensureSeeded();

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin';
const UPLOADS = path.join(__dirname, 'public', 'uploads');

app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// --- helpers ---
function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function requireAuth(req, res, next) {
  const token = parseCookies(req)['sb_session'];
  if (token) {
    const row = db.prepare('SELECT created_at FROM sessions WHERE token = ?').get(token);
    if (row && Date.now() - row.created_at < 7 * 24 * 3600 * 1000) return next();
  }
  res.status(401).json({ ok: false, error: 'unauthorized' });
}

const str = (v) => (typeof v === 'string' ? v.trim() : '');

function errText(e) {
  const cause = e && e.cause ? ' [' + (e.cause.code || e.cause.message || e.cause) + ']' : '';
  return String((e && e.message) || e) + cause;
}

// прокси для отладки: схема + хост, пароль маскируем
function maskProxy(p) {
  if (!p) return '';
  try {
    const u = new URL(p);
    return u.protocol + '//***@' + u.host;
  } catch {
    return '(невалидный формат: ' + p.slice(0, 12) + '…)';
  }
}

// Конфигурация сайта: какие языки и валюты доступны (для раздельных RU/EN-развёртываний)
function siteConfig() {
  const allLangs = ['en', 'ru'], allCurs = ['USD', 'EUR', 'RUB'];
  const pick = (env, allowed) => {
    const list = (process.env[env] || '').split(',').map((s) => s.trim()).filter((x) => allowed.includes(x));
    return list.length ? list : allowed;
  };
  return { langs: pick('SITE_LANGS', allLangs), currencies: pick('SITE_CURRENCIES', allCurs) };
}

// --- публичное API ---
app.get('/api/catalog', (req, res) => {
  const pricing = getPricing();
  const cfgSite = siteConfig();
  res.json({
    categories: getCatalog(),
    tierPct: pricing.tierPct,
    tierFrom: pricing.tierFrom,
    langs: cfgSite.langs,
    currencies: cfgSite.currencies,
    texts: getTextOverrides(),
    burs: { max: Number(getSetting('burs_max_pct')) || 0, from: Number(getSetting('burs_max_from')) || 0 },
    social: {
      telegram: getSetting('soc_telegram'),
      facebook: getSetting('soc_facebook'),
      whatsapp: getSetting('soc_whatsapp'),
      vk: getSetting('soc_vk'),
      instagram: getSetting('soc_instagram'),
    },
    hero: '/uploads/hero.jpg',
    tex: '/uploads/tex.jpg',
  });
});

// Собрать позиции заказа из БД по id (клиенту не доверяем)
function buildOrderLines(items, lang) {
  const catBurs = new Map(db.prepare('SELECT id, is_burs FROM categories').all().map((r) => [r.id, r.is_burs]));
  const getItem = db.prepare('SELECT * FROM items WHERE id = ?');
  const lines = [];
  for (const it of (Array.isArray(items) ? items : []).slice(0, 500)) {
    const row = getItem.get(Number(it.id));
    const qty = Math.floor(Number(it.qty));
    if (!row || !qty || qty < 1) continue;
    lines.push({
      id: row.id,
      name: (lang === 'ru' ? row.name_ru : row.name_en) || row.name_ru || row.name_en,
      article: row.article || '',
      priceUsd: row.price_usd,
      catId: row.category_id,
      isBurs: !!catBurs.get(row.category_id),
      priceEur: row.price_eur,
      qty,
      priceRub: row.price_rub,
    });
  }
  return lines;
}

function cleanContact(contact) {
  return {
    name: str(contact.name), company: str(contact.company), email: str(contact.email),
    phone: str(contact.phone), country: str(contact.country), comment: str(contact.comment),
  };
}

// Скачать PDF заказа (без отправки менеджеру и записи в базу)
app.post('/api/order-pdf', async (req, res) => {
  try {
    const { lang = siteConfig().langs[0], currency = siteConfig().currencies[0], contact = {}, items = [] } = req.body || {};
    if (!siteConfig().currencies.includes(currency)) return res.status(400).json({ ok: false, error: 'bad currency' });
    const lines = buildOrderLines(items, lang);
    if (!lines.length) return res.status(400).json({ ok: false, error: 'empty order' });
    const pricing = getPricing();
    const order = computeOrder(lines, currency, pricing);
    const pdfBuffer = await generateOrderPdf({ order, contact: cleanContact(contact), lang, currency, orderRef: '' });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="SARKISIAN-order.pdf"');
    res.send(pdfBuffer);
  } catch (e) {
    res.status(500).json({ ok: false, error: errText(e) });
  }
});

app.post('/api/order', async (req, res) => {
  try {
    const { lang = siteConfig().langs[0], currency = siteConfig().currencies[0], contact = {}, items = [] } = req.body || {};
    if (!siteConfig().currencies.includes(currency)) return res.status(400).json({ ok: false, error: 'bad currency' });
    const name = str(contact.name);
    const email = str(contact.email);
    const phone = str(contact.phone);
    if (!name || (!email && !phone)) return res.status(400).json({ ok: false, error: 'name and contact required' });

    const lines = buildOrderLines(items, lang);
    if (!lines.length) return res.status(400).json({ ok: false, error: 'empty order' });

    // минимальная сумма по категориям
    const pricing0 = getPricing();
    const catRow = db.prepare('SELECT id, min_sum, title_ru, title_en FROM categories WHERE id = ?');
    const catSums = {};
    for (const l of lines) {
      catSums[l.catId] = (catSums[l.catId] || 0) + priceFor(currency === 'USD' ? l.priceUsd : currency === 'EUR' ? l.priceEur : l.priceRub, -1, pricing0) * l.qty;
    }
    let subTotal = 0, bursTotal = 0;
    for (const l of lines) {
      const u = priceFor(currency === 'USD' ? l.priceUsd : currency === 'EUR' ? l.priceEur : l.priceRub, -1, pricing0) * l.qty;
      subTotal += u;
      if (l.isBurs) bursTotal += u;
    }
    const bMax = Number(getSetting('burs_max_pct')) || 0;
    const bFrom = Number(getSetting('burs_max_from')) || 0;
    if (bMax > 0 && bFrom > 0) {
      const kk = tierFor(subTotal, currency, pricing0);
      const pct0 = kk < 0 ? 0 : pricing0.tierPct[kk];
      if (pct0 >= bFrom && subTotal > 0 && (bursTotal / subTotal) * 100 > bMax) {
        return res.status(400).json({ ok: false, error: 'burs share: max ' + bMax + '% of order total (now ' + Math.round((bursTotal / subTotal) * 1000) / 10 + '%)' });
      }
    }
    for (const cid of Object.keys(catSums)) {
      const c = catRow.get(Number(cid));
      if (c && c.min_sum > 0 && catSums[cid] > 0 && catSums[cid] < c.min_sum) {
        const nm0 = lang === 'ru' ? c.title_ru : c.title_en;
        return res.status(400).json({ ok: false, error: 'min order: ' + nm0 + ' ' + c.min_sum });
      }
    }

    const pricing = getPricing();
    const order = computeOrder(lines, currency, pricing);
    const contactClean = cleanContact(contact);

    const orderId = db.prepare(
      'INSERT INTO orders(created_at, lang, currency, payload) VALUES(?,?,?,?)'
    ).run(Date.now(), lang, currency, JSON.stringify({ contact: contactClean, order })).lastInsertRowid;

    const orderRef = (lang === 'en' ? 'EN' : 'RU') + '-' + orderId;
    const pdfBuffer = await generateOrderPdf({ order, contact: contactClean, lang, currency, orderRef });
    const pdfPath = path.join(PDF_DIR, `order-${orderRef}.pdf`);
    fs.writeFileSync(pdfPath, pdfBuffer);

    const caption = `SARKISIAN — ${lang === 'en' ? 'order' : 'заказ'} #${orderRef} ${lang === 'en' ? 'from' : 'от'} ${name} (${currency} ${order.total})`;
    const results = await sendToManager({
      pdfBuffer,
      filename: `SARKISIAN-order-${orderRef}.pdf`,
      caption,
      subject: caption,
    });

    db.prepare('UPDATE orders SET pdf_path = ?, results = ? WHERE id = ?')
      .run(pdfPath, JSON.stringify(results), orderId);
    res.json({ ok: true, orderId, results });
  } catch (e) {
    console.error(e);
    res.status(500).json({ ok: false, error: errText(e) });
  }
});

app.post('/api/subscribe', (req, res) => {
  const email = str((req.body || {}).email).toLowerCase();
  const lang = str((req.body || {}).lang) === 'en' ? 'en' : 'ru';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ ok: false, error: 'bad email' });
  }
  db.prepare('INSERT OR IGNORE INTO subscribers(email, lang, created_at) VALUES(?,?,?)')
    .run(email, lang, Date.now());
  res.json({ ok: true });
});

// --- админка: авторизация ---
app.post('/api/admin/login', (req, res) => {
  if (str((req.body || {}).password) !== ADMIN_PASSWORD) {
    return res.status(401).json({ ok: false, error: 'wrong password' });
  }
  const token = crypto.randomBytes(24).toString('hex');
  db.prepare('INSERT INTO sessions(token, created_at) VALUES(?,?)').run(token, Date.now());
  res.setHeader('Set-Cookie', `sb_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${7 * 24 * 3600}`);
  res.json({ ok: true });
});

app.post('/api/admin/logout', (req, res) => {
  const token = parseCookies(req)['sb_session'];
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  res.setHeader('Set-Cookie', 'sb_session=; Path=/; HttpOnly; Max-Age=0');
  res.json({ ok: true });
});

// --- админка: каталог ---
app.get('/api/admin/catalog', requireAuth, (req, res) => {
  res.json({ categories: getCatalog() });
});

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOADS,
    filename: (req, file, cb) => {
      const ext = (path.extname(file.originalname) || '.jpg').toLowerCase();
      cb(null, `img-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`);
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    cb(null, /^image\/(jpeg|png|webp|gif)$/.test(file.mimetype));
  },
});

// Общая загрузка картинки (для цвета товара и т.п.) — возвращает URL
app.post('/api/admin/upload', requireAuth, upload.single('image'), (req, res) => {
  if (!req.file) return res.status(400).json({ ok: false, error: 'no file' });
  res.json({ ok: true, url: '/uploads/' + req.file.filename });
});

function slugify(s) {
  const base = str(s).toLowerCase().replace(/[^a-z0-9а-яё]+/gi, '-').replace(/^-+|-+$/g, '');
  return base || 'cat-' + Date.now();
}

app.post('/api/admin/categories', requireAuth, (req, res) => {
  const b = req.body || {};
  let slug = slugify(b.slug || b.title_ru || b.title_en);
  while (db.prepare('SELECT 1 FROM categories WHERE slug = ?').get(slug)) slug += '-x';
  const maxSort = db.prepare('SELECT COALESCE(MAX(sort),0)+1 AS s FROM categories').get().s;
  const id = db.prepare(
    'INSERT INTO categories(slug, sort, title_en, title_ru, desc_en, desc_ru) VALUES(?,?,?,?,?,?)'
  ).run(slug, maxSort, str(b.title_en), str(b.title_ru), str(b.desc_en), str(b.desc_ru)).lastInsertRowid;
  res.json({ ok: true, id });
});

app.put('/api/admin/categories/:id', requireAuth, (req, res) => {
  const b = req.body || {};
  const ex = db.prepare('SELECT * FROM categories WHERE id = ?').get(req.params.id);
  if (!ex) return res.status(404).json({ ok: false, error: 'not found' });
  db.prepare(
    'UPDATE categories SET title_en=?, title_ru=?, desc_en=?, desc_ru=?, sort=?, min_sum=?, is_burs=? WHERE id=?'
  ).run(
    str(b.title_en), str(b.title_ru), str(b.desc_en), str(b.desc_ru),
    Number(b.sort) || 0,
    b.min_sum !== undefined ? Number(b.min_sum) || 0 : ex.min_sum,
    b.is_burs !== undefined ? (b.is_burs ? 1 : 0) : ex.is_burs,
    req.params.id
  );
  res.json({ ok: true });
});

app.delete('/api/admin/categories/:id', requireAuth, (req, res) => {
  db.prepare('DELETE FROM items WHERE category_id = ?').run(req.params.id);
  const r = db.prepare('DELETE FROM categories WHERE id = ?').run(req.params.id);
  if (!r.changes) return res.status(404).json({ ok: false, error: 'not found' });
  res.json({ ok: true });
});

app.post('/api/admin/categories/:id/image', requireAuth, upload.single('image'), (req, res) => {
  if (!req.file) return res.status(400).json({ ok: false, error: 'no file' });
  const r = db.prepare('UPDATE categories SET image = ? WHERE id = ?').run(req.file.filename, req.params.id);
  if (!r.changes) return res.status(404).json({ ok: false, error: 'not found' });
  res.json({ ok: true, image: '/uploads/' + req.file.filename });
});

app.post('/api/admin/items', requireAuth, (req, res) => {
  const b = req.body || {};
  const cat = db.prepare('SELECT id FROM categories WHERE id = ?').get(Number(b.category_id));
  if (!cat) return res.status(400).json({ ok: false, error: 'bad category' });
  const maxSort = db.prepare('SELECT COALESCE(MAX(sort),0)+1 AS s FROM items WHERE category_id = ?').get(cat.id).s;
  const id = db.prepare(
    'INSERT INTO items(category_id, sort, name_en, name_ru, article, color, price_rub, price_usd, price_eur) VALUES(?,?,?,?,?,?,?,?,?)'
  ).run(cat.id, maxSort, str(b.name_en), str(b.name_ru), str(b.article), str(b.color), Number(b.price_rub) || 0, Number(b.price_usd) || 0, Number(b.price_eur) || 0).lastInsertRowid;
  res.json({ ok: true, id });
});

app.put('/api/admin/items/:id', requireAuth, (req, res) => {
  const b = req.body || {};
  const ex = db.prepare('SELECT * FROM items WHERE id = ?').get(req.params.id);
  if (!ex) return res.status(404).json({ ok: false, error: 'not found' });
  // цены обновляем только если переданы (админка одновалютного сайта шлёт только свои)
  db.prepare(
    'UPDATE items SET name_en=?, name_ru=?, article=?, color=?, price_rub=?, price_usd=?, price_eur=?, sort=? WHERE id=?'
  ).run(
    str(b.name_en), str(b.name_ru), str(b.article), str(b.color),
    b.price_rub !== undefined ? Number(b.price_rub) || 0 : ex.price_rub,
    b.price_usd !== undefined ? Number(b.price_usd) || 0 : ex.price_usd,
    b.price_eur !== undefined ? Number(b.price_eur) || 0 : ex.price_eur,
    Number(b.sort) || 0, req.params.id
  );
  res.json({ ok: true });
});

app.delete('/api/admin/items/:id', requireAuth, (req, res) => {
  const r = db.prepare('DELETE FROM items WHERE id = ?').run(req.params.id);
  if (!r.changes) return res.status(404).json({ ok: false, error: 'not found' });
  res.json({ ok: true });
});

// переключить флаг «новинка» у товара (может быть несколько — карусель)
app.post('/api/admin/items/:id/feature', requireAuth, (req, res) => {
  const item = db.prepare('SELECT id, is_new FROM items WHERE id = ?').get(req.params.id);
  if (!item) return res.status(404).json({ ok: false, error: 'not found' });
  db.prepare('UPDATE items SET is_new = ? WHERE id = ?').run(item.is_new ? 0 : 1, req.params.id);
  res.json({ ok: true, isNew: item.is_new ? 0 : 1 });
});

// картинка товара (для блока «Новинка»)
app.post('/api/admin/items/:id/image', requireAuth, upload.single('image'), (req, res) => {
  if (!req.file) return res.status(400).json({ ok: false, error: 'no file' });
  const r = db.prepare('UPDATE items SET image = ? WHERE id = ?').run(req.file.filename, req.params.id);
  if (!r.changes) return res.status(404).json({ ok: false, error: 'not found' });
  res.json({ ok: true, image: '/uploads/' + req.file.filename });
});

// --- админка: тексты сайта ---
app.get('/api/admin/texts', requireAuth, (req, res) => {
  res.json({ fields: getEditableFields(siteConfig().langs[0]) });
});

app.put('/api/admin/texts', requireAuth, (req, res) => {
  saveTexts(req.body || {});
  res.json({ ok: true });
});

// --- админка: настройки ---
app.get('/api/admin/settings', requireAuth, (req, res) => {
  res.json({ settings: getSettings() });
});

app.put('/api/admin/settings', requireAuth, (req, res) => {
  const b = req.body || {};
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    if (key in b) setSetting(key, str(b[key]));
  }
  res.json({ ok: true });
});

// --- админка: заказы и рассылка прайса ---
app.get('/api/admin/orders', requireAuth, (req, res) => {
  const rows = db.prepare('SELECT id, created_at, lang, currency, results FROM orders ORDER BY id DESC LIMIT 100').all();
  res.json({ orders: rows.map((r) => ({ ...r, results: JSON.parse(r.results || '{}') })) });
});

// Тестовая отправка в один канал
app.post('/api/admin/test-send', requireAuth, async (req, res) => {
  const ch = str((req.body || {}).channel);
  const text = 'SARKISIAN: тестовое сообщение. Канал настроен верно ✓';
  try {
    let r;
    if (ch === 'telegram') r = await sendTelegramText(text);
    else if (ch === 'max') r = await sendMaxText(text);
    else if (ch === 'email') r = await sendEmailText('SARKISIAN — тест', text);
    else return res.status(400).json({ ok: false, error: 'unknown channel' });
    res.json(r);
  } catch (e) {
    res.json({ ok: false, error: errText(e) });
  }
});

// Помощник: найти chat_id менеджера по последним событиям бота
app.get('/api/admin/chat-id/:channel', requireAuth, async (req, res) => {
  try {
    const out = [];
    if (req.params.channel === 'telegram') {
      const token = getSetting('telegram_bot_token') || process.env.TELEGRAM_BOT_TOKEN;
      if (!token) return res.status(400).json({ ok: false, error: 'Сначала сохраните токен Telegram-бота' });
      const r = await proxiedFetch(`https://api.telegram.org/bot${token}/getUpdates`, {}, tgProxy());
      const d = await r.json();
      if (!d.ok) return res.status(400).json({ ok: false, error: d.description || 'Telegram error' });
      for (const u of d.result || []) {
        const c = (u.message && u.message.chat) || (u.my_chat_member && u.my_chat_member.chat);
        if (c) out.push({ chat_id: c.id, name: [c.first_name, c.last_name].filter(Boolean).join(' ') || c.title || '', username: c.username || '' });
      }
    } else if (req.params.channel === 'max') {
      const token = getSetting('max_bot_token') || process.env.MAX_BOT_TOKEN;
      if (!token) return res.status(400).json({ ok: false, error: 'Сначала сохраните токен MAX-бота' });
      const r = await fetch('https://platform-api2.max.ru/updates', { headers: { Authorization: token } });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return res.status(400).json({ ok: false, error: d.message || `HTTP ${r.status}` });
      for (const u of d.updates || []) {
        const cid = (u.message && u.message.recipient && u.message.recipient.chat_id) ?? u.chat_id;
        const user = (u.message && u.message.sender) || u.user || {};
        if (cid != null) out.push({ chat_id: cid, name: user.name || user.first_name || '', username: user.username || '' });
      }
    } else {
      return res.status(400).json({ ok: false, error: 'unknown channel' });
    }
    // уникальные по chat_id, свежие в конце — берём последний
    const uniq = [...new Map(out.map((x) => [String(x.chat_id), x])).values()];
    res.json({ ok: true, chats: uniq });
  } catch (e) {
    const via = req.params.channel === 'telegram' && tgProxy() ? ' (прокси: ' + maskProxy(tgProxy()) + ')' : '';
    res.status(500).json({ ok: false, error: errText(e) + via });
  }
});

app.get('/api/admin/subscribers', requireAuth, (req, res) => {
  const rows = db.prepare('SELECT id, email, lang, created_at FROM subscribers ORDER BY id DESC LIMIT 1000').all();
  res.json({ subscribers: rows });
});

app.post('/api/admin/send-price', requireAuth, async (req, res) => {
  try {
    const { lang = siteConfig().langs[0], currency = siteConfig().currencies[0] } = req.body || {};
    if (!siteConfig().currencies.includes(currency)) return res.status(400).json({ ok: false, error: 'bad currency' });
    const pricing = getPricing();
    const pdfBuffer = await generatePricePdf({ catalog: getCatalog(), pricing, lang, currency });
    const filename = `SARKISIAN-price-${currency}.pdf`;
    fs.writeFileSync(path.join(PDF_DIR, filename), pdfBuffer);
    const caption = `SARKISIAN — прайс-лист (${currency})`;
    const results = await sendToManager({ pdfBuffer, filename, caption, subject: caption });
    res.json({ ok: true, results });
  } catch (e) {
    console.error(e);
    res.status(500).json({ ok: false, error: errText(e) });
  }
});

// админка — статика
app.get(['/admin', '/admin/'], (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`SARKISIAN price server: http://localhost:${PORT} (админка: /admin)`);
});
