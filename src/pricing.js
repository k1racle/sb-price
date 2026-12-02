// Расчёт цен: розница и оптовые уровни из цены в ₽, курса и скидочных порогов.
const { getSettings } = require('./db');

const round2 = (v) => Math.round(v * 100 + 1e-6) / 100;

function getPricing() {
  const s = getSettings();
  const tierPct = s.tier_pct.split(',').map((x) => Number(x.trim())).filter((x) => !isNaN(x));
  const tierFromRub = s.tier_from_rub.split(',').map((x) => Number(x.trim())).filter((x) => !isNaN(x));
  const rates = { USD: Number(s.rate_usd) || 80, EUR: Number(s.rate_eur) || 90, RUB: 1 };
  const tierFrom = {};
  for (const cur of ['USD', 'EUR', 'RUB']) {
    tierFrom[cur] = tierFromRub.map((v) => Math.ceil(v / rates[cur]));
  }
  return { rates, tierPct, tierFromRub, tierFrom };
}

// tierIndex: -1 = розница, 0..3 = оптовый уровень
function priceFor(rub, currency, tierIndex, pricing) {
  const rate = pricing.rates[currency];
  const base = rub / rate;
  if (tierIndex < 0) return round2(base);
  const pct = pricing.tierPct[tierIndex] || 0;
  return round2((rub * (1 - pct / 100)) / rate);
}

function tierFor(subtotal, currency, pricing) {
  let k = -1;
  pricing.tierFrom[currency].forEach((v, i) => {
    if (subtotal >= v) k = i;
  });
  return k;
}

// lines: [{id, name, qty, priceRub}] -> полный расчёт заказа
function computeOrder(lines, currency, pricing) {
  const sub = lines.reduce((s, l) => s + priceFor(l.priceRub, currency, -1, pricing) * l.qty, 0);
  const k = tierFor(sub, currency, pricing);
  const pct = k < 0 ? 0 : pricing.tierPct[k];
  const tot = lines.reduce((s, l) => s + priceFor(l.priceRub, currency, k, pricing) * l.qty, 0);
  return {
    lines: lines.map((l) => ({
      ...l,
      unit: priceFor(l.priceRub, currency, k, pricing),
      sum: round2(priceFor(l.priceRub, currency, k, pricing) * l.qty),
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
