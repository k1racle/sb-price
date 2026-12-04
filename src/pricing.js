// Расчёт цен: розничные цены задаются напрямую в каждой валюте (₽/$/€),
// оптовые уровни — процент скидки от розничной цены этой валюты.
const { getSettings } = require('./db');

const round2 = (v) => Math.round(v * 100 + 1e-6) / 100;
const parseList = (s) => String(s || '').split(',').map((x) => Number(x.trim())).filter((x) => !isNaN(x) && x > 0);

function getPricing() {
  const s = getSettings();
  return {
    tierPct: parseList(s.tier_pct),
    tierFrom: {
      RUB: parseList(s.tier_from_rub),
      USD: parseList(s.tier_from_usd),
      EUR: parseList(s.tier_from_eur),
    },
  };
}

function baseOf(p, currency) {
  return currency === 'USD' ? p.usd : currency === 'EUR' ? p.eur : p.rub;
}

// tierIndex: -1 = розница, 0..3 = оптовый уровень
function priceFor(base, tierIndex, pricing) {
  const b = Number(base);
  if (!b || isNaN(b)) return 0;
  if (tierIndex < 0) return round2(b);
  return round2((b * (1 - (pricing.tierPct[tierIndex] || 0) / 100)));
}

function tierFor(subtotal, currency, pricing) {
  let k = -1;
  (pricing.tierFrom[currency] || []).forEach((v, i) => {
    if (subtotal >= v) k = i;
  });
  return k;
}

// lines: [{..., priceRub, priceUsd, priceEur, qty}] -> полный расчёт заказа
function computeOrder(lines, currency, pricing) {
  const bp = (l) => (currency === 'USD' ? l.priceUsd : currency === 'EUR' ? l.priceEur : l.priceRub);
  const sub = lines.reduce((s, l) => s + priceFor(bp(l), -1, pricing) * l.qty, 0);
  const k = tierFor(sub, currency, pricing);
  const pct = k < 0 ? 0 : pricing.tierPct[k];
  const tot = lines.reduce((s, l) => s + priceFor(bp(l), k, pricing) * l.qty, 0);
  return {
    lines: lines.map((l) => ({
      ...l,
      unit: priceFor(bp(l), k, pricing),
      sum: round2(priceFor(bp(l), k, pricing) * l.qty),
    })),
    sub: round2(sub),
    tier: k,
    pct,
    disc: round2(sub - tot),
    total: round2(tot),
    count: lines.reduce((s, l) => s + l.qty, 0),
  };
}

module.exports = { getPricing, priceFor, tierFor, computeOrder, round2 };
