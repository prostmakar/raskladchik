// ===== Стоимость листового реза: личные тарифы и расчёт =====
(function (root) {
  'use strict';
  const KEY = 'sheet.prices.v1';
  const MATS = ['st3', 'aisi', '09g2s', 'st20', 'zn'];
  const THICK = [0.5, 0.8, 1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 14, 16, 20, 25, 30, 32, 35, 36, 40];
  const ST3 = { 1: 1, 2: 1.15, 3: 1.4, 4: 1.75, 5: 1.8, 6: 2, 8: 2.55, 10: 4.35, 12: 5.15, 14: 6.15, 16: 7.05, 20: 8.5, 25: 15.6, 30: 25.35, 32: 29.25, 35: 35.1, 36: 35.1, 40: 60 };
  const num = v => { const n = +String(v === undefined || v === null ? '' : v).trim().replace(',', '.'); return isFinite(n) && n >= 0 ? n : 0; };
  const nonNeg = (v, d) => { if (v === undefined || v === null || String(v).trim() === '') return d; const n = +String(v).trim().replace(',', '.'); return isFinite(n) && n >= 0 ? n : d; };
  function defaults() {
    const out = {};
    for (const m of MATS) out[m] = { metalLow: 3, metalHigh: 2.5, cut: Object.assign({}, ST3) };
    return out;
  }
  function normalize(raw) {
    const out = defaults();
    for (const m of MATS) {
      const src = raw && raw[m]; if (!src) continue;
      out[m].metalLow = nonNeg(src.metalLow, out[m].metalLow);
      out[m].metalHigh = nonNeg(src.metalHigh, out[m].metalHigh);
      for (const t of THICK) out[m].cut[t] = nonNeg(src.cut && src.cut[t], out[m].cut[t]);
    }
    return out;
  }
  function load() {
    let raw = null;
    try { raw = JSON.parse(root.localStorage.getItem(KEY) || 'null'); } catch (e) {}
    return normalize(raw);
  }
  function save(prices) {
    try { root.localStorage.setItem(KEY, JSON.stringify(normalize(prices))); return true; } catch (e) { return false; }
  }
  const metalRate = (prices, mat, t) => num(t) <= 3 ? prices[mat].metalLow : prices[mat].metalHigh;
  const cutRate = (prices, mat, t) => nonNeg(prices[mat] && prices[mat].cut && prices[mat].cut[t], 0);
  function calculate(rows) {
    const items = (rows || []).map(r => {
      const metal = num(r.mass) * num(r.metalRate), cut = num(r.length) * num(r.cutRate);
      const works = (r.extras || []).map(x => ({ name: String(x.name || ''), amount: num(x.amount) }));
      const extra = works.reduce((s, x) => s + x.amount, 0);
      return Object.assign({}, r, { works, metal, cut, extra, total: metal + cut + extra });
    });
    const metal = items.reduce((s, x) => s + x.metal, 0), cut = items.reduce((s, x) => s + x.cut, 0), extra = items.reduce((s, x) => s + x.extra, 0);
    return { items, metal, cut, extra, total: metal + cut + extra };
  }
  // доля суммы sum по весам: вес 0 у всех — поровну
  function share(weights, sum) {
    const w = (weights || []).map(x => num(x));
    const tot = w.reduce((s, x) => s + x, 0), s = num(sum);
    if (!w.length) return [];
    if (!(tot > 0)) return w.map(() => s / w.length);
    return w.map(x => s * x / tot);
  }
  const tubeKey = 'tube.prices.v1';
  const tubeThicknesses = THICK.filter(t => t <= 8);
  const tubeRate = value => nonNeg(value, null);
  function loadTube() {
    let raw = {};
    try { raw = JSON.parse(root.localStorage.getItem(tubeKey)) || {}; } catch (e) {}
    const rates = {};
    for (const thickness of tubeThicknesses) {
      const rate = tubeRate(raw.rates && raw.rates[thickness]);
      if (rate !== null) rates[thickness] = rate;
    }
    return { base: nonNeg(raw.base, 1.75), multiplier: nonNeg(raw.multiplier, 3), rates };
  }
  function saveTube(prices) {
    try { root.localStorage.setItem(tubeKey, JSON.stringify(prices)); return true; } catch (e) { return false; }
  }
  const tubeWeights = parts => parts.every(p => p.mass > 0) ? parts.map(p => p.mass * p.qty) : parts.map(p => p.qty);
  function calculateTube(groups, deliveryValue) {
    const delivery = tubeRate(deliveryValue);
    const parts = groups.flatMap(group => group.parts);
    const deliveries = share(tubeWeights(parts), delivery);
    let offset = 0;
    const items = groups.map(group => {
      const rate = tubeRate(group.rate), multiplier = tubeRate(group.multiplier), purchase = tubeRate(group.purchase);
      const metalShares = share(tubeWeights(group.parts), purchase);
      const amounts = (group.extras || []).map(work => String(work.amount).trim() === '' ? 0 : tubeRate(work.amount));
      const extra = amounts.includes(null) ? null : amounts.reduce((sum, amount) => sum + amount, 0);
      const costs = group.parts.map((p, i) => ({
        ...p, cut: rate === null || multiplier === null ? null : p.length * p.qty * rate * multiplier,
        metal: purchase === null ? null : metalShares[i], delivery: delivery === null ? null : deliveries[offset + i]
      }));
      offset += costs.length;
      const weights = costs.map(p => p.cut + p.metal);
      const extras = share(weights.some(w => w > 0) ? weights : costs.map(p => p.qty), extra);
      const details = costs.map((p, i) => {
        const work = extra === null ? null : extras[i];
        const total = [p.cut, p.metal, p.delivery, work].includes(null) ? null : p.cut + p.metal + p.delivery + work;
        return { ...p, extra: work, total, unit: total === null ? null : total / p.qty };
      });
      return { label: group.label, details, cut: sumTube(details, 'cut'), metal: sumTube(details, 'metal'), extra, total: sumTube(details, 'total') };
    });
    return { items, delivery, cut: sumTube(items, 'cut'), metal: sumTube(items, 'metal'), extra: sumTube(items, 'extra'), total: sumTube(items, 'total') };
  }
  const sumTube = (rows, key) => rows.some(row => row[key] === null) ? null : rows.reduce((sum, row) => sum + row[key], 0);
  const tube = { thicknesses: tubeThicknesses, rate: tubeRate, load: loadTube, save: saveTube, calculate: calculateTube };
  const api = { KEY, MATS, THICK, defaults, normalize, load, save, metalRate, cutRate, calculate, share, tube };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SheetPrice = api;
})(typeof window !== 'undefined' ? window : globalThis);
