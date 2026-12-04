// Редактируемые тексты сайта: дефолты из шаблона + переопределения из настроек (txt_*).
const fs = require('node:fs');
const path = require('node:path');
const { db, getSetting, setSetting } = require('./db');

const TEMPLATE = path.join(__dirname, '..', 'SARKISIAN — commercial offer (2).html');

// key, подпись в админке, тип поля, запасной дефолт (для строк, которых нет в шаблоне)
const EDITABLE = [
  { key: 'guide', label: 'Подзаголовок над обложкой', type: 'input' },
  { key: 'aboutH', label: 'Заголовок «О бренде»', type: 'input' },
  { key: 'about', label: 'Текст «О бренде» (абзацы — через пустую строку)', type: 'textarea' },
  { key: 'tag', label: 'Слоган курсивом', type: 'input' },
  { key: 'wt', label: 'Заголовок «Оптовые условия»', type: 'input' },
  { key: 'wn', label: 'Текст оптовых условий', type: 'textarea' },
  { key: 'wf', label: 'Сноска оптовых условий', type: 'textarea' },
  { key: 'tH', label: 'Блок заказа: заголовок', type: 'input' },
  { key: 'tN', label: 'Блок заказа: текст', type: 'textarea' },
  { key: 'foot', label: 'Текст в подвале', type: 'textarea' },
  { key: 'doc', label: 'Название документа заказа', type: 'input' },
  { key: 'docnote', label: 'Примечание в документе заказа', type: 'textarea' },
  { key: 'subT', label: 'Виджет подписки: заголовок', type: 'input', def: { ru: 'Будьте в курсе', en: 'Stay in touch' } },
  { key: 'subN', label: 'Виджет подписки: подзаголовок', type: 'input', def: { ru: 'Новинки и оптовые предложения — первыми в вашей почте.', en: 'New products and wholesale offers – first in the box' } },
  { key: 'subSoc', label: 'Виджет подписки: подпись соцсетей', type: 'input', def: { ru: 'Мы в соцсетях', en: 'We are on social media' } },
  { key: 'add', label: 'Кнопка «Добавить в заказ»', type: 'input' },
  { key: 'review', label: 'Кнопка «Проверить заказ»', type: 'input' },
  { key: 'make', label: 'Кнопка «Сформировать документ»', type: 'input' },
  { key: 'send', label: 'Кнопка «Отправить менеджеру»', type: 'input', def: { ru: 'Отправить менеджеру', en: 'Send to manager' } },
  { key: 'print', label: 'Кнопка «Печать»', type: 'input', def: { ru: 'Печать', en: 'Print' } },
  { key: 'empty', label: 'Текст пустой корзины', type: 'textarea' },
];

let T = null;
function templateTexts() {
  if (T) return T;
  T = { en: {}, ru: {} };
  try {
    const src = fs.readFileSync(TEMPLATE, 'utf8');
    const s = src.indexOf('const T=') + 'const T='.length;
    T = eval('(' + src.slice(s, src.indexOf('\n};', s) + 2) + ')');
  } catch { /* шаблон недоступен — останутся def-значения */ }
  return T;
}

function defaultFor(key, lang) {
  const item = EDITABLE.find((e) => e.key === key);
  const t = templateTexts();
  let v = (t[lang] && t[lang][key]) ?? (item && item.def && item.def[lang]) ?? '';
  if (Array.isArray(v)) v = v.join('\n\n');
  return String(v);
}

// поля для админки: дефолт + переопределение
function getEditableFields(lang) {
  return EDITABLE.map((e) => ({
    key: e.key,
    label: e.label,
    type: e.type,
    value: getSetting('txt_' + e.key) || defaultFor(e.key, lang),
  }));
}

// только переопределения — для /api/catalog
function getTextOverrides() {
  const out = {};
  for (const row of db.prepare("SELECT key, value FROM settings WHERE key LIKE 'txt_%'").all()) {
    if (row.value) out[row.key.slice(4)] = row.value;
  }
  return out;
}

function saveTexts(obj) {
  for (const e of EDITABLE) {
    if (e.key in obj) setSetting('txt_' + e.key, String(obj[e.key] ?? '').trim());
  }
}

module.exports = { getEditableFields, getTextOverrides, saveTexts, EDITABLE };
