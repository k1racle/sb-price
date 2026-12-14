// Генерация PDF: документ заказа клиента и полный прайс-лист.
const fs = require('node:fs');
const path = require('node:path');
const PDFDocument = require('pdfkit');
const { priceFor, round2 } = require('./pricing');

const FONTS_DIR = path.join(__dirname, '..', 'fonts');
const PDF_DIR = path.join(__dirname, '..', 'data', 'pdf');
fs.mkdirSync(PDF_DIR, { recursive: true });

const LOCALES = { en: 'en-US', ru: 'ru-RU' };
const STR = {
  en: {
    order: 'Order request', price: 'Price list', date: 'Date', item: 'Item', qty: 'Qty',
    priceCol: 'Price', sum: 'Sum', subtotal: 'Subtotal', discount: 'Discount', total: 'Total',
    comment: 'Comment',
    fields: { name: 'Name', company: 'Company', email: 'Email', phone: 'Phone / messenger', country: 'Country, city', comment: 'Comment' },
    orderNote: 'Final prices and delivery are confirmed by the SARKISIAN manager.',
    priceNote: 'Prices in {cur}. Volume discounts: {tiers}. Final terms are confirmed by the manager.',
    retail: 'Retail',
  },
  ru: {
    order: 'Заявка на заказ', price: 'Прайс-лист', date: 'Дата', item: 'Позиция', qty: 'Кол-во',
    priceCol: 'Цена', sum: 'Сумма', subtotal: 'Сумма без скидки', discount: 'Скидка', total: 'Итого',
    comment: 'Комментарий',
    fields: { name: 'Имя', company: 'Компания', email: 'Email', phone: 'Телефон / мессенджер', country: 'Город', comment: 'Комментарий' },
    orderNote: 'Итоговые цены и доставку подтверждает менеджер SARKISIAN.',
    priceNote: 'Цены в {cur}. Оптовые скидки: {tiers}. Итоговые условия подтверждает менеджер.',
    retail: 'Розница',
  },
};

function money(v, currency, lang) {
  return new Intl.NumberFormat(LOCALES[lang] || 'ru-RU', {
    style: 'currency', currency, minimumFractionDigits: 0, maximumFractionDigits: 2,
  }).format(v);
}

function newDoc() {
  const doc = new PDFDocument({ size: 'A4', margins: { top: 50, bottom: 50, left: 50, right: 50 } });
  doc.registerFont('reg', path.join(FONTS_DIR, 'Inter-Regular.ttf'));
  doc.registerFont('bold', path.join(FONTS_DIR, 'Inter-Bold.ttf'));
  return doc;
}

function docToBuffer(doc) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}

function header(doc, title, subtitle) {
  doc.font('bold').fontSize(20).fillColor('#111').text('SARKISIAN', { characterSpacing: 4 });
  doc.moveDown(0.2);
  doc.font('bold').fontSize(13).text(title);
  if (subtitle) doc.font('reg').fontSize(9).fillColor('#666').text(subtitle);
  doc.moveDown(0.4);
  doc.moveTo(50, doc.y).lineTo(545, doc.y).lineWidth(1).strokeColor('#111').stroke();
  doc.moveDown(0.6);
}

function ensureSpace(doc, need) {
  if (doc.y + need > doc.page.height - 60) doc.addPage();
}

// cols: [{x, w, align}]
function tableRow(doc, cells, cols, { bold = false, size = 9, gap = 4, color = '#111' } = {}) {
  const font = bold ? 'bold' : 'reg';
  doc.font(font).fontSize(size).fillColor(color);
  let maxH = 0;
  cells.forEach((cell, i) => {
    const h = doc.heightOfString(String(cell), { width: cols[i].w, align: cols[i].align });
    maxH = Math.max(maxH, h);
  });
  ensureSpace(doc, maxH + gap);
  const y = doc.y; // берём y ПОСЛЕ возможной пагинации, иначе pdfkit добавит ещё одну страницу сам
  cells.forEach((cell, i) => {
    doc.text(String(cell), cols[i].x, y, { width: cols[i].w, align: cols[i].align });
  });
  doc.y = y + maxH + gap;
}

async function generateOrderPdf({ order, contact, lang, currency, orderRef }) {
  const t = STR[lang] || STR.ru;
  const doc = newDoc();
  header(doc, orderRef ? `${t.order} #${orderRef}` : t.order, `${t.date}: ${new Date().toLocaleDateString(LOCALES[lang] || 'ru-RU')} · ${currency}`);

  doc.font('reg').fontSize(10).fillColor('#111');
  for (const [k, v] of Object.entries(contact)) {
    if (v) doc.text(`${t.fields[k] || k}: ${v}`);
  }
  doc.moveDown(0.8);

  const cols = [
    { x: 50, w: 275, align: 'left' },
    { x: 330, w: 55, align: 'center' },
    { x: 390, w: 75, align: 'right' },
    { x: 470, w: 75, align: 'right' },
  ];
  tableRow(doc, [t.item, t.qty, t.priceCol, t.sum], cols, { bold: true });
  doc.moveTo(50, doc.y).lineTo(545, doc.y).lineWidth(0.5).strokeColor('#999').stroke();
  doc.moveDown(0.3);
  order.lines.forEach((l, i) => {
    tableRow(doc, [`${i + 1}. ${l.name}`, String(l.qty), money(l.unit, currency, lang), money(l.sum, currency, lang)], cols);
    if (l.article) tableRow(doc, [l.article, '', '', ''], cols, { size: 8, color: '#666' });
  });
  doc.moveDown(0.3);
  doc.moveTo(50, doc.y).lineTo(545, doc.y).lineWidth(0.5).strokeColor('#999').stroke();
  doc.moveDown(0.4);

  const totCols = [{ x: 330, w: 135, align: 'left' }, { x: 470, w: 75, align: 'right' }];
  tableRow(doc, [t.subtotal, money(order.sub, currency, lang)], totCols);
  tableRow(doc, [`${t.discount} ${order.pct ? '−' + order.pct + '%' : ''}`, order.pct ? '−' + money(order.disc, currency, lang) : '—'], totCols);
  tableRow(doc, [t.total, money(order.total, currency, lang)], totCols, { bold: true, size: 11 });

  if (contact[STR[lang].comment] || contact.comment) {
    doc.moveDown(0.6);
    doc.font('reg').fontSize(10).text(`${t.comment}: ${contact.comment || contact[STR[lang].comment]}`);
  }
  doc.moveDown(1);
  doc.font('reg').fontSize(8).fillColor('#666').text(t.orderNote);
  return docToBuffer(doc);
}

async function generatePricePdf({ catalog, pricing, lang, currency }) {
  const t = STR[lang] || STR.ru;
  const doc = newDoc();
  header(doc, t.price, `${t.date}: ${new Date().toLocaleDateString(LOCALES[lang] || 'ru-RU')} · ${currency}`);

  const cols = [{ x: 50, w: 370, align: 'left' }, { x: 430, w: 115, align: 'right' }];

  for (const cat of catalog) {
    ensureSpace(doc, 60);
    doc.moveDown(0.4);
    doc.font('bold').fontSize(13).fillColor('#111').text(cat.title[lang] || cat.title.ru);
    const desc = cat.desc[lang] || cat.desc.ru;
    if (desc) doc.font('reg').fontSize(8).fillColor('#666').text(desc);
    doc.moveDown(0.3);
    doc.moveTo(50, doc.y).lineTo(545, doc.y).lineWidth(0.5).strokeColor('#999').stroke();
    doc.moveDown(0.2);
    for (const item of cat.items) {
      const base = currency === 'USD' ? item.priceUsd : currency === 'EUR' ? item.priceEur : item.priceRub;
      const p = priceFor(base, -1, pricing);
      ensureSpace(doc, 14);
      const y = doc.y;
      const nm = (item.name[lang] || item.name.ru) + (item.article ? ` · ${item.article}` : '');
      doc.font('reg').fontSize(9).fillColor('#111');
      doc.text(nm, cols[0].x, y, { width: cols[0].w });
      doc.text(money(p, currency, lang), cols[1].x, y, { width: cols[1].w, align: 'right' });
      doc.y = y + Math.max(doc.heightOfString(nm, { width: cols[0].w }), 12) + 3;
    }
  }

  const tiers = pricing.tierPct.map((p, i) => `−${p}% ${STR[lang].from || ''}${lang === 'ru' ? 'от' : 'from'} ${money(pricing.tierFrom[currency][i], currency, lang)}`).join(', ');
  doc.moveDown(1);
  doc.font('reg').fontSize(8).fillColor('#666').text(t.priceNote.replace('{cur}', currency).replace('{tiers}', tiers));
  return docToBuffer(doc);
}

module.exports = { generateOrderPdf, generatePricePdf, PDF_DIR, money };
