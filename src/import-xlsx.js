// Одноразовый импорт прайса из xlsx -> src/catalog-data.json
// Категории группируются по диапазонам № п.п., перевод EN — правилами.
const fs = require('node:fs');
const path = require('node:path');
const XLSX = require('xlsx');

const XLSX_FILE = path.join(__dirname, '..', 'Ассортимент_price-list.xlsx');
const TEMPLATE = path.join(__dirname, '..', 'SARKISIAN — commercial offer (2).html');
const OUT = path.join(__dirname, 'catalog-data.json');

// старые названия/описания категорий (ru+en) из шаблона — переиспользуем
const src = fs.readFileSync(TEMPLATE, 'utf8');
const catsStart = src.indexOf('const CATS=') + 'const CATS='.length;
const oldCats = eval(src.slice(catsStart, src.indexOf('\n];', catsStart) + 2));
const OLD = Object.fromEntries(oldCats.map((c) => [c.id, c]));

// диапазоны № п.п. -> slug категории
const RANGES = [
  [1, 5, 'tbc'], [6, 10, 'diamond'], [11, 13, 'scissors'], [14, 21, 'mousse'],
  [22, 23, 'degr'], [24, 33, 'care'], [34, 122, 'polish'], [123, 130, 'tops'],
  [131, 132, 'bases'], [133, 177, 'gels'], [178, 225, 'flip'], [226, 227, 'tripods'],
  [228, 228, 'primer'], [229, 229, 'magnets'], [230, 234, 'brushes'],
];

const SCENTS = {
  'Лаванда': 'Lavender', 'Арбуз': 'Watermelon', 'Виноград': 'Grape', 'Банан': 'Banana',
  'Океан': 'Ocean', 'Земляника': 'Strawberry', 'Мёд': 'Honey',
  'Путешествие по Франции': 'Journey through France', 'Цветы Франции': 'Flowers of France',
};

const EXACT = {
  'Фреза для маникюра ТВС ПРО': 'TBC bur PRO',
  'Фреза для маникюра ТВС Зеленая': 'TBC bur Green',
  'Фреза для маникюра ТВС Зеленая Левша': 'TBC bur Green, left-handed',
  'Фреза для маникюра ТВС Синяя': 'TBC bur Blue',
  'Фреза для маникюра ТВС Зеленая Премиум': 'TBC bur Green Premium',
  'Фреза для маникюра алмазная Пламя острое, 5 шт': 'Diamond bur Flame, sharp tip · 5 pcs',
  'Фреза для маникюра алмазная Пламя тупое, 5 шт': 'Diamond bur Flame, rounded tip · 5 pcs',
  'Фреза для маникюра алмазная Шар 3,5 мм, 5 шт': 'Diamond bur Ball 3.5 mm · 5 pcs',
  'Фреза для маникюра алмазная Шар 4,0 мм, 5 шт': 'Diamond bur Ball 4 mm · 5 pcs',
  'Фреза для маникюра алмазная Шар 5,0 мм, 5 шт': 'Diamond bur Ball 5 mm · 5 pcs',
  'Ножницы для маникюра ПРО Правша': 'PRO scissors, right-handed',
  'Ножницы для маникюра ПРО Левша': 'PRO scissors, left-handed',
  'Ножницы для маникюра № 002': 'Scissors No. 002',
  'Гель-мусс прозрачный, 15 г': 'Gel mousse, clear, 15 g',
  'Топ для светлых оттенков, 15 мл': 'Top for light shades, 15 ml',
  'Топ для тёмных и неоновых оттенков, 15 мл': 'Top for dark and neon shades, 15 ml',
  'Топ светоотражающий, 15 мл': 'Light-reflective top, 15 ml',
  'Топ Кошачий глаз, 15 мл': 'Cat eye top, 15 ml',
  'Топ вельветовый, 15 мл': 'Velvet top, 15 ml',
  'База универсальная густая, 15 мл': 'Thick universal base, 15 ml',
  'База матовая жидкая, 15 мл': 'Liquid matte base, 15 ml',
  'Штатив настольный магнитный': 'Table tripod, magnetic',
  'Штатив напольный магнитный': 'Floor tripod, magnetic',
  'Праймер бескислотный, 15 мл': 'Acid-free primer, 15 ml',
  'Набор магнитов для маникюра, 3 шт': 'Magnet set, 3 pcs',
  'Кисть 4 коричневая синтетика/ овальная/ ручка фигурная чёрная глянцевая': 'Brush 4, brown synthetic, oval, glossy black figured handle',
  'Кисть 5 коричневая синтетика/ овальная/ ручка фигурная чёрная глянцевая': 'Brush 5, brown synthetic, oval, glossy black figured handle',
  'Кисть 5/0 синтетика имитация колонка/ страйпер/ ручка фигурная чёрная глянцевая': 'Brush 5/0, synthetic kolinsky imitation, striper, glossy black figured handle',
  'Кисть 10/0 синтетика имитация колонка/ страйпер/  ручка фигурная чёрная глянцевая': 'Brush 10/0, synthetic kolinsky imitation, striper, glossy black figured handle',
  'Кисть 6 синтетика имитация колонка/ овальная/ ручка складная серебристая': 'Brush 6, synthetic kolinsky imitation, oval, foldable silver handle',
};

const RULES = [
  [/^Гель-мусс конструирующий камуфлирующий № (\d+), 15 г$/, 'Building camouflage gel mousse No. $1, 15 g'],
  [/^Гель-мусс конструирующий цветной № (\d+), 15 г$/, 'Building colored gel mousse No. $1, 15 g'],
  [/^Обезжириватель для ногтей, (\d+) мл$/, 'Nail degreaser, $1 ml'],
  [/^Крем-парафин холодный для рук (.+), 20 мл$/, (m) => `Cold cream-paraffin for hands, ${SCENTS[m[1]] || m[1]}, 20 ml`],
  [/^Парафин-маска для рук (.+), 20 мл$/, (m) => `Paraffin hand mask, ${SCENTS[m[1]] || m[1]}, 20 ml`],
  [/^Масло сухое для кутикулы (.+), 33 мл$/, (m) => `Dry cuticle oil, ${SCENTS[m[1]] || m[1]}, 33 ml`],
  [/^Воск для кутикулы (.+), 12 гр$/, (m) => `Cuticle wax, ${SCENTS[m[1]] || m[1]}, 12 g`],
  [/^Гель-лак № (\d+) с дуохромными частицами, 8 мл$/, 'Gel polish No. $1 with duochrome particles, 8 ml'],
  [/^Гель-лак № (\d+) с перламутровым эффектом, 8 мл$/, 'Gel polish No. $1, pearl effect, 8 ml'],
  [/^Гель-лак № (\d+) светоотражающий, 8 мл$/, 'Gel polish No. $1, light-reflective, 8 ml'],
  [/^Гель-лак № (\d+) с фольгой, 8 мл$/, 'Gel polish No. $1 with foil, 8 ml'],
  [/^Гель-лак № (\d+) кошачий глаз (9D|13D), 8 мл$/, 'Gel polish No. $1, cat eye $2, 8 ml'],
  [/^Гель-лак № (\d+) кошачий глаз, 8 мл$/, 'Gel polish No. $1, cat eye, 8 ml'],
  [/^Гель-лак № (\d+) камуфлирующий, 8 мл$/, 'Gel polish No. $1, camouflage, 8 ml'],
  [/^Гель-лак № (\d+), 8 мл$/, 'Gel polish No. $1, 8 ml'],
  [/^Топ камуфлирующий № (\d+), 15 мл$/, 'Camouflage top No. $1, 15 ml'],
  [/^Гель скоростной № (\d+) с шиммером и сухоцветом, 20 г$/, 'Speed gel No. $1 with shimmer and dried flowers, 20 g'],
  [/^Гель скоростной № (\d+) с шиммером, (30 мл|20 г)$/, (m) => `Speed gel No. ${m[1]} with shimmer, ${m[2] === '20 г' ? '20 g' : '30 ml'}`],
  [/^Гель скоростной № (\d+) с перламутром, 20 г$/, 'Speed gel No. $1 with pearl, 20 g'],
  [/^Гель скоростной № (\d+) с сухоцветом, 20 г$/, 'Speed gel No. $1 with dried flowers, 20 g'],
  [/^Гель скоростной густой № (\d+) с шиммером, (30 мл|20 г)$/, (m) => `Thick speed gel No. ${m[1]} with shimmer, ${m[2] === '20 г' ? '20 g' : '30 ml'}`],
  [/^Гель скоростной густой № (\d+), (30 мл|20 г)$/, (m) => `Thick speed gel No. ${m[1]}, ${m[2] === '20 г' ? '20 g' : '30 ml'}`],
  [/^Гель скоростной № (\d+), (30 мл|20 г)$/, (m) => `Speed gel No. ${m[1]}, ${m[2] === '20 г' ? '20 g' : '30 ml'}`],
  [/^Гель моделирующий № (\d+) с шиммером, 30 мл$/, 'Modeling gel No. $1 with shimmer, 30 ml'],
  [/^Гель моделирующий № (\d+), (30 мл|20 г)$/, (m) => `Modeling gel No. ${m[1]}, ${m[2] === '20 г' ? '20 g' : '30 ml'}`],
];

function translate(name) {
  if (EXACT[name]) return EXACT[name];
  for (const [re, rep] of RULES) {
    const m = re.exec(name);
    if (m) return typeof rep === 'function' ? rep(m) : rep.replace(/\$(\d)/g, (_, i) => m[i]);
  }
  return null;
}

const wb = XLSX.readFile(XLSX_FILE);
const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });

const items = [];
for (const r of rows) {
  const [mark, num, name, article, , price] = r;
  if (typeof num !== 'number' || !name) continue;
  items.push({ num, name: String(name).trim(), article: String(article).trim(), price: Number(price), isNew: String(mark).trim().toUpperCase() === 'NEW' });
}

const categories = RANGES.map(([from, to, slug]) => {
  const list = items.filter((it) => it.num >= from && it.num <= to);
  if (!list.length) throw new Error('empty range ' + slug);
  const old = OLD[slug] || { t: { en: slug, ru: slug }, d: { en: '', ru: '' } };
  return {
    slug,
    title: old.t,
    desc: old.d,
    items: list.map((it) => {
      const en = translate(it.name);
      if (!en) console.warn('NO TRANSLATION:', it.name);
      return { name_ru: it.name, name_en: en || it.name, article: it.article, price: it.price, price_usd: Math.round(it.price / 80 * 100) / 100, price_eur: Math.round(it.price / 90 * 100) / 100, is_new: it.isNew ? 1 : 0 };
    }),
  };
});

const total = categories.reduce((s, c) => s + c.items.length, 0);
const news = items.filter((i) => i.isNew).map((i) => i.name);
fs.writeFileSync(OUT, JSON.stringify({ version: 2, categories }, null, 1));
console.log(`written ${OUT}: ${categories.length} categories, ${total} items, NEW: ${news.join(', ')}`);
