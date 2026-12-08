// Сидинг БД из src/catalog-data.json (генерируется import-xlsx.js из xlsx-прайса).
// Картинки hero/tex/категорий извлекаются из исходного HTML-шаблона (первый запуск).
// При смене DATA_VERSION каталог автоматически пересиживается при старте сервера.
const fs = require('node:fs');
const path = require('node:path');
const { db, getSetting, setSetting } = require('./db');

const DATA_VERSION = '3';
const TEMPLATE = path.join(__dirname, '..', 'SARKISIAN — commercial offer (2).html');
const DATA_FILE = path.join(__dirname, 'catalog-data.json');
const UPLOADS = path.join(__dirname, '..', 'public', 'uploads');
const ASSETS = path.join(__dirname, '..', 'assets');

function saveImage(dataUrl, filename) {
  const m = /^data:image\/(jpeg|png|webp);base64,(.+)$/.exec(dataUrl);
  if (!m) return '';
  const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
  const out = filename.replace(/\.[^.]+$/, '') + '.' + ext;
  fs.writeFileSync(path.join(UPLOADS, out), Buffer.from(m[2], 'base64'));
  return out;
}

function extractTemplateImages() {
  fs.mkdirSync(UPLOADS, { recursive: true });
  if (fs.existsSync(TEMPLATE)) {
    const src = fs.readFileSync(TEMPLATE, 'utf8');
    const imgStart = src.indexOf('const IMG=') + 'const IMG='.length;
    const IMG = eval('(' + src.slice(imgStart, src.indexOf('};', imgStart) + 1) + ')');
    for (const [key, dataUrl] of Object.entries(IMG)) {
      const file = key + '.jpg';
      if (!fs.existsSync(path.join(UPLOADS, file))) saveImage(dataUrl, file);
    }
  }
  // фирменные ассеты из репозитория перекрывают шаблонные (hero и т.п.)
  if (fs.existsSync(ASSETS)) {
    for (const f of fs.readdirSync(ASSETS)) {
      fs.copyFileSync(path.join(ASSETS, f), path.join(UPLOADS, f));
    }
  }
}

function seed(force = false) {
  const count = db.prepare('SELECT COUNT(*) AS c FROM categories').get().c;
  if (count > 0 && !force) return false;

  extractTemplateImages();
  const data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));

  db.exec('BEGIN');
  try {
    db.exec('DELETE FROM items');
    db.exec('DELETE FROM categories');
    const insCat = db.prepare(
      'INSERT INTO categories(slug, sort, title_en, title_ru, desc_en, desc_ru, image) VALUES(?,?,?,?,?,?,?)'
    );
    const insItem = db.prepare(
      'INSERT INTO items(category_id, sort, name_en, name_ru, article, price_rub, price_usd, price_eur, is_new) VALUES(?,?,?,?,?,?,?,?,?)'
    );
    data.categories.forEach((c, ci) => {
      const image = fs.existsSync(path.join(UPLOADS, c.slug + '.jpg')) ? c.slug + '.jpg' : '';
      const catId = insCat.run(c.slug, ci, c.title.en, c.title.ru, c.desc.en, c.desc.ru, image).lastInsertRowid;
      c.items.forEach((it, ii) =>
        insItem.run(catId, ii, it.name_en, it.name_ru, it.article || '', it.price, it.price_usd || 0, it.price_eur || 0, it.is_new ? 1 : 0)
      );
    });
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  setSetting('data_version', DATA_VERSION);
  return true;
}

// Применение USD/EUR цен из catalog-data.json к существующей базе по артикулам.
// Не трогает ничего, кроме price_usd/price_eur. Запускается один раз на fx_version.
function applyFxPrices() {
  const data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  const ver = String(data.fx_version || 0);
  if (!data.fx_version || getSetting('fx_prices_version') === ver) return false;
  const upd = db.prepare('UPDATE items SET price_usd = ?, price_eur = ? WHERE article = ?');
  let n = 0;
  db.exec('BEGIN');
  try {
    for (const c of data.categories) {
      for (const it of c.items) {
        if (!it.article) continue;
        const r = upd.run(it.price_usd || 0, it.price_eur || 0, it.article);
        n += r.changes;
      }
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  setSetting('fx_prices_version', ver);
  console.log(`FX prices applied v${ver}: ${n} items`);
  return true;
}

// вызывается при старте сервера: пересиживает каталог, если версия данных изменилась
function ensureSeeded() {
  const done = getSetting('data_version') !== DATA_VERSION ? seed(true) : seed(false);
  applyFxPrices();
  return done;
}

if (require.main === module) {
  const force = process.argv.includes('--force');
  const done = force ? seed(true) : ensureSeeded();
  const cats = db.prepare('SELECT COUNT(*) AS c FROM categories').get().c;
  const items = db.prepare('SELECT COUNT(*) AS c FROM items').get().c;
  console.log(done ? `Seeded v${DATA_VERSION}: ${cats} categories, ${items} items` : 'DB up to date, skipped (use --force)');
}

module.exports = { seed, ensureSeeded };
