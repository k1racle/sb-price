// Сидинг БД из исходного HTML-шаблона коммерческого предложения.
// Извлекает const CATS и const IMG из файла шаблона, раскладывает картинки
// по public/uploads и заполняет таблицы categories/items.
const fs = require('node:fs');
const path = require('node:path');
const { db, DATA_DIR } = require('./db');

const TEMPLATE = path.join(__dirname, '..', 'SARKISIAN — commercial offer (2).html');
const UPLOADS = path.join(__dirname, '..', 'public', 'uploads');

function saveImage(dataUrl, filename) {
  const m = /^data:image\/(jpeg|png|webp);base64,(.+)$/.exec(dataUrl);
  if (!m) return '';
  const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
  const out = filename.replace(/\.[^.]+$/, '') + '.' + ext;
  fs.writeFileSync(path.join(UPLOADS, out), Buffer.from(m[2], 'base64'));
  return out;
}

function seed(force = false) {
  const count = db.prepare('SELECT COUNT(*) AS c FROM categories').get().c;
  if (count > 0 && !force) return false;

  const src = fs.readFileSync(TEMPLATE, 'utf8');
  const catsStart = src.indexOf('const CATS=') + 'const CATS='.length;
  const catsEnd = src.indexOf('\n];', catsStart) + 2;
  const cats = eval(src.slice(catsStart, catsEnd));

  const imgStart = src.indexOf('const IMG=') + 'const IMG='.length;
  const imgEnd = src.indexOf('};', imgStart) + 1;
  const IMG = eval('(' + src.slice(imgStart, imgEnd) + ')');

  fs.mkdirSync(UPLOADS, { recursive: true });
  for (const [key, dataUrl] of Object.entries(IMG)) {
    saveImage(dataUrl, key + '.jpg');
  }

  db.exec('BEGIN');
  try {
    db.exec('DELETE FROM items');
    db.exec('DELETE FROM categories');
    const insCat = db.prepare(
      'INSERT INTO categories(slug, sort, title_en, title_ru, desc_en, desc_ru, image) VALUES(?,?,?,?,?,?,?)'
    );
    const insItem = db.prepare(
      'INSERT INTO items(category_id, sort, name_en, name_ru, price_rub) VALUES(?,?,?,?,?)'
    );
    cats.forEach((c, ci) => {
      const image = fs.existsSync(path.join(UPLOADS, c.id + '.jpg')) ? c.id + '.jpg' : '';
      const catId = insCat.run(c.id, ci, c.t.en, c.t.ru, c.d.en, c.d.ru, image).lastInsertRowid;
      c.items.forEach((it, ii) => insItem.run(catId, ii, it[0], it[1], it[2]));
    });
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return true;
}

if (require.main === module) {
  const force = process.argv.includes('--force');
  const done = seed(force);
  const cats = db.prepare('SELECT COUNT(*) AS c FROM categories').get().c;
  const items = db.prepare('SELECT COUNT(*) AS c FROM items').get().c;
  console.log(done ? `Seeded: ${cats} categories, ${items} items` : 'DB already seeded, skipped (use --force)');
}

module.exports = { seed };
