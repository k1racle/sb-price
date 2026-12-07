const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_PATH = path.join(DATA_DIR, 'app.db');

fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(DB_PATH);

db.exec(`
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  sort INTEGER NOT NULL DEFAULT 0,
  title_en TEXT NOT NULL DEFAULT '',
  title_ru TEXT NOT NULL DEFAULT '',
  desc_en TEXT NOT NULL DEFAULT '',
  desc_ru TEXT NOT NULL DEFAULT '',
  image TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  sort INTEGER NOT NULL DEFAULT 0,
  name_en TEXT NOT NULL DEFAULT '',
  name_ru TEXT NOT NULL DEFAULT '',
  article TEXT NOT NULL DEFAULT '',
  price_rub REAL NOT NULL DEFAULT 0,
  price_usd REAL NOT NULL DEFAULT 0,
  price_eur REAL NOT NULL DEFAULT 0,
  is_new INTEGER NOT NULL DEFAULT 0,
  color TEXT NOT NULL DEFAULT '',
  image TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_items_cat ON items(category_id);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS subscribers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  lang TEXT NOT NULL DEFAULT 'ru',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at INTEGER NOT NULL,
  lang TEXT NOT NULL DEFAULT 'ru',
  currency TEXT NOT NULL DEFAULT 'USD',
  payload TEXT NOT NULL DEFAULT '{}',
  pdf_path TEXT NOT NULL DEFAULT '',
  results TEXT NOT NULL DEFAULT '{}'
);
`);

// миграции для существующих БД
for (const sql of [
  "ALTER TABLE items ADD COLUMN article TEXT NOT NULL DEFAULT ''",
  'ALTER TABLE items ADD COLUMN is_new INTEGER NOT NULL DEFAULT 0',
  "ALTER TABLE items ADD COLUMN color TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE items ADD COLUMN image TEXT NOT NULL DEFAULT ''",
  'ALTER TABLE items ADD COLUMN price_usd REAL NOT NULL DEFAULT 0',
  'ALTER TABLE items ADD COLUMN price_eur REAL NOT NULL DEFAULT 0',
  'ALTER TABLE categories ADD COLUMN min_sum REAL NOT NULL DEFAULT 0',
]) {
  try { db.exec(sql); } catch { /* колонка уже есть */ }
}

// заполняем $/€ из ₽ по старым курсам (одноразово, только где 0)
db.exec('UPDATE items SET price_usd = ROUND(price_rub / 80.0, 2) WHERE price_usd = 0 AND price_rub > 0');
db.exec('UPDATE items SET price_eur = ROUND(price_rub / 90.0, 2) WHERE price_eur = 0 AND price_rub > 0');

const DEFAULT_SETTINGS = {
  tier_pct: '15,25,35,40',
  tier_from_rub: '30000,100000,300000,500000',
  tier_from_usd: '375,1250,3750,6250',
  tier_from_eur: '334,1112,3334,5556',
  manager_email: '',
  telegram_chat_id: '',
  max_chat_id: '',
  smtp_host: '',
  smtp_port: '465',
  smtp_secure: 'true',
  smtp_user: '',
  smtp_pass: '',
  smtp_from: '',
  telegram_bot_token: '',
  telegram_proxy: '',
  max_bot_token: '',
  soc_telegram: '',
  soc_facebook: '',
  soc_whatsapp: '',
  soc_vk: '',
  soc_instagram: '',
};

const getSettingStmt = db.prepare('SELECT value FROM settings WHERE key = ?');
const setSettingStmt = db.prepare(
  'INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
);

function getSetting(key) {
  const row = getSettingStmt.get(key);
  if (row) return row.value;
  return DEFAULT_SETTINGS[key] ?? '';
}

function setSetting(key, value) {
  setSettingStmt.run(key, String(value));
}

function getSettings() {
  const out = { ...DEFAULT_SETTINGS };
  for (const row of db.prepare('SELECT key, value FROM settings').all()) out[row.key] = row.value;
  return out;
}

function getCatalog() {
  const cats = db.prepare('SELECT * FROM categories ORDER BY sort, id').all();
  const items = db.prepare('SELECT * FROM items ORDER BY sort, id').all();
  return cats.map((c) => ({
    id: c.id,
    slug: c.slug,
    sort: c.sort,
    minSum: c.min_sum,
    title: { en: c.title_en, ru: c.title_ru },
    desc: { en: c.desc_en, ru: c.desc_ru },
    image: c.image ? '/uploads/' + c.image : '',
    items: items
      .filter((i) => i.category_id === c.id)
      .map((i) => ({ id: i.id, name: { en: i.name_en, ru: i.name_ru }, article: i.article, priceRub: i.price_rub, priceUsd: i.price_usd, priceEur: i.price_eur, isNew: !!i.is_new, color: i.color || '', image: i.image || '' })),
  }));
}

module.exports = { db, getSetting, setSetting, getSettings, getCatalog, DEFAULT_SETTINGS, DATA_DIR };
