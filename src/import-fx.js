// Импорт USD/EUR цен из Книга1.xlsx в catalog-data.json.
// Файл содержит цены по группам товаров — раскладываем по артикулам правилами.
const fs = require('node:fs');
const path = require('node:path');
const XLSX = require('xlsx');

const DATA_FILE = path.join(__dirname, 'catalog-data.json');
const FX_FILE = path.join(__dirname, '..', 'Книга1.xlsx');

// правила по артикулу -> [usd, eur]
const RULES = [
  [/^FRZ-TVS-PRO/, [22, 20]],
  [/^FRZ-TVS-GRN-L/, [26, 24]],
  [/^FRZ-TVS-GRN-PRM/, [24, 22]],
  [/^FRZ-TVS-(GRN|BLU)/, [22, 20]],
  [/^FRZ-ALM-FLM/, [36, 32]],
  [/^FRZ-ALM-SPH-(35|40)/, [38, 34]],
  [/^FRZ-ALM-SPH-50/, [42, 38]],
  [/^GS.*-30$|^GSG.*-30$|^GM-\d.*-30$|^GM-SHM.*-30$/, [36, 32]], // гели 30 мл
  [/^GS.*-20$|^GSG.*-20$|^GM-20/, [26, 24]], // гели 20 г
  [/^GM-.*-15$/, [22, 20]], // гель-муссы 15 г
  [/^BA-/, [22, 20]],
  [/^TP-/, [24, 22]],
  [/^PRM-/, [18, 16]],
  [/^GL-DCH/, [18, 16]],
  [/^GL-CAM/, [18, 16]],
  [/^GL-PER/, [18, 16]],
  [/^GL-FOI/, [18, 16]],
  [/^GL-REF/, [19, 17]],
  [/^GL-CEY-9D/, [19, 17]],
  [/^GL-CEY-13D/, [20, 18]],
  [/^GL-CEY/, [18, 16]],
  [/^GL-/, [16, 14]],
  [/^SCN-PRO/, [58, 52]],
  [/^OBJ-N-250/, [22, 20]],
  [/^OBJ-N-1000/, [64, 58]],
  [/^SH-TAB/, [76, 68]],
  [/^SH-FLO/, [99, 89]],
  [/^MAG-/, [38, 34]],
  [/^BR-S4/, [20, 18]],
  [/^BR-S5-OV/, [20, 18]],
  [/^BR-S50/, [22, 20]],
  [/^BR-S100/, [22, 20]],
  [/^BR-S6/, [28, 25]],
  [/^CRP-/, [18, 16]],
  [/^PAR-/, [20, 18]],
  [/^OIL-/, [24, 22]],
  [/^WAX-/, [20, 18]],
];

const data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
let matched = 0;
const unmatched = [];
for (const c of data.categories) {
  for (const it of c.items) {
    const rule = RULES.find(([re]) => re.test(it.article));
    if (rule) {
      it.price_usd = rule[1][0];
      it.price_eur = rule[1][1];
      matched++;
    } else {
      unmatched.push(it.article + ' (' + it.name_ru + ')');
    }
  }
}
data.fx_source = 'Книга1.xlsx';
data.fx_version = 1;
fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 1));
console.log('matched:', matched, '/', data.categories.reduce((s, c) => s + c.items.length, 0));
if (unmatched.length) console.log('NOT IN FX FILE (оставлены прежние цены):\n' + unmatched.join('\n'));
