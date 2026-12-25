/* Acerto Fiesta — PWA offline-first (IndexedDB) */
'use strict';
const APP_VERSION = '10';

/* ================= Utilidades ================= */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const nf = d => new Intl.NumberFormat('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
const N0 = nf(0), N2 = nf(2), N3 = nf(3);
const fmtBRL = v => BRL.format(Number.isFinite(v) ? v : 0);
const fmtKm = v => N0.format(Math.round(v || 0)) + ' km';
const fmtL = v => N2.format(v || 0) + ' L';
const fmtKmL = v => (v == null || !Number.isFinite(v)) ? '—' : N2.format(v) + ' km/L';
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const monthKey = d => String(d || '').slice(0, 7);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sum = (a, f) => a.reduce((t, x) => t + (f ? f(x) : x), 0);
const fmtDate = d => { const [y, m, dd] = d.split('-'); return `${dd}/${m}/${y}`; };
const monthLabel = mk => { const [y, m] = mk.split('-').map(Number); const s = new Date(y, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }); return s.charAt(0).toUpperCase() + s.slice(1); };
const shiftMonth = (mk, n) => { const [y, m] = mk.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
function parseNum(s) {
  if (typeof s === 'number') return s;
  s = String(s ?? '').trim().replace(/\s|R\$/g, '');
  if (!s) return NaN;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  return parseFloat(s);
}
const parseKm = s => { const n = parseInt(String(s ?? '').replace(/\D/g, ''), 10); return Number.isFinite(n) ? n : NaN; };
const numStr = (v, d = 2) => Number.isFinite(v) ? nf(d).format(v).replace(/\./g, '') : '';

function toast(msg, ms = 2400) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), ms);
}

const DRIVERS = ['Gabriel', 'Márcia'];
const DRIVER_OPTS = ['Gabriel', 'Márcia', 'Ambos'];
const cls = d => d === 'Gabriel' ? 'g' : d === 'Márcia' ? 'm' : 'a';

/* ================= IndexedDB ================= */
const DB = {
  db: null,
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('acerto-fiesta', 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        for (const s of ['trips', 'fuels', 'photos']) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath: 'id' });
        if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta', { keyPath: 'key' });
      };
      r.onsuccess = () => { this.db = r.result; res(); };
      r.onerror = () => rej(r.error);
    });
  },
  run(store, mode, fn) {
    return new Promise((res, rej) => {
      const tx = this.db.transaction(store, mode);
      const r = fn(tx.objectStore(store));
      tx.oncomplete = () => res(r && 'result' in r ? r.result : undefined);
      tx.onerror = () => rej(tx.error);
      tx.onabort = () => rej(tx.error);
    });
  },
  all: s => DB.run(s, 'readonly', st => st.getAll()),
  get: (s, k) => DB.run(s, 'readonly', st => st.get(k)),
  put: (s, v) => DB.run(s, 'readwrite', st => st.put(v)),
  del: (s, k) => DB.run(s, 'readwrite', st => st.delete(k)),
  clear: s => DB.run(s, 'readwrite', st => st.clear()),
};

/* ================= Estado ================= */
const DEFAULTS = {
  carName: 'Ford New Fiesta 1.6 2016',
  baseKmL: 11.0,        // consumo base na cidade (gasolina)
  price: 6.50,          // preço padrão do litro
  tankL: 52,            // capacidade do tanque
  initialTankL: 0,      // litros no tanque quando começou a usar o app
  reserveKm: 80,        // alerta de reserva pela autonomia do painel
  rule: 'uso',          // 'uso' = cada um tem sua parte do tanque (pega emprestado e repõe) · 'meio' = igualar as partes
  // mult = efeito da condição no km/L; ac = efeito extra quando o ar está ligado
  conditions: [
    { id: 'cidade', name: 'Cidade', mult: 1.00, ac: 0.88 },
    { id: 'misto', name: 'Misto', mult: 1.12, ac: 0.92 },
    { id: 'estrada', name: 'Estrada', mult: 1.30, ac: 0.95 },
  ],
};
const S = { settings: null, trips: [], fuels: [], modes: {}, settlements: [], month: monthKey(today()), view: 'dash', urls: [] };

async function loadAll() {
  const m = await DB.get('meta', 'settings');
  S.settings = { ...DEFAULTS, ...(m?.value || {}) };
  if (!Array.isArray(S.settings.conditions) || !S.settings.conditions.length) S.settings.conditions = DEFAULTS.conditions;
  S.settings.conditions = S.settings.conditions.map(c => ({ ...c })); // cópia: nunca alterar DEFAULTS
  S.modes = (await DB.get('meta', 'modes'))?.value || {};
  S.settlements = (await DB.get('meta', 'settlements'))?.value || [];
  S.trips = await DB.all('trips');
  S.fuels = await DB.all('fuels');
  await migrateAc();
}
/* Até a versão 9 o ar era uma condição própria ("Cidade + Ar"). Agora é uma chave em cada trecho.
   O fator do ar vem do multiplicador que o usuário já tinha, então os valores não mudam.
   Os trechos são gravados antes do perfil: se parar no meio, a próxima abertura termina. */
async function migrateAc() {
  const list = S.settings.conditions, oldAc = list.find(c => c.id === 'cidade_ar'), city = list.find(c => c.id === 'cidade');
  const trips = S.trips.filter(t => t.cond === 'cidade_ar');
  const convert = city && (oldAc || (trips.length && Number.isFinite(city.ac)));
  if (convert) {
    if (oldAc) city.ac = oldAc.mult / city.mult;
    for (const t of trips) { t.cond = 'cidade'; t.ac = true; await DB.put('trips', t); }
    S.settings.conditions = list.filter(c => c !== oldAc);
  }
  let filled = false;
  for (const c of S.settings.conditions) if (!Number.isFinite(c.ac)) {
    c.ac = c.id === 'cidade_ar' ? 1 : DEFAULTS.conditions.find(x => x.id === c.id)?.ac ?? 0.92; filled = true;
  }
  if (oldAc || filled) await saveSettings();
}
const saveSettings = () => DB.put('meta', { key: 'settings', value: S.settings });
const saveModes = () => DB.put('meta', { key: 'modes', value: S.modes });
const saveSettlements = () => DB.put('meta', { key: 'settlements', value: S.settlements });

/* ================= Cálculos ================= */
const byDate = (a, b) => (a.date === b.date ? (a.createdAt || 0) - (b.createdAt || 0) : a.date < b.date ? -1 : 1);
const cond = id => S.settings.conditions.find(c => c.id === id) || S.settings.conditions[0];

function priceAt(date) {
  let last = null;
  for (const f of S.fuels) if (f.date <= date && (!last || byDate(f, last) > 0)) last = f;
  return last ? last.price : S.settings.price;
}
function currentPrice() {
  const f = [...S.fuels].sort(byDate).pop();
  return f ? f.price : S.settings.price;
}
function tripCalc(t) {
  const km = Math.max(0, (t.kmEnd || 0) - (t.kmStart || 0));
  const c = cond(t.cond);
  const kml = S.settings.baseKmL * (c?.mult || 1) * (t.ac ? (c?.ac || 1) : 1);
  const L = kml > 0 ? km / kml : 0;
  const price = priceAt(t.date);
  return { km, kml, L, price, cost: L * price, c };
}
function lastKmEnd(excludeId) {
  let max = null;
  for (const t of S.trips) if (t.id !== excludeId && (max == null || t.kmEnd > max)) max = t.kmEnd;
  return max;
}
function latestTrip() {
  let best = null;
  for (const t of S.trips) if (!best || t.kmEnd > best.kmEnd) best = t;
  return best;
}

/* Quanto cada um pagou num abastecimento ("Ambos" = dividido; padrão 50/50) */
function fuelShares(f) {
  if (f.payer === 'Ambos') {
    const g = Number.isFinite(f.shareG) ? f.shareG : f.value / 2;
    return { Gabriel: g, 'Márcia': f.value - g };
  }
  return { Gabriel: f.payer === 'Gabriel' ? f.value : 0, 'Márcia': f.payer === 'Márcia' ? f.value : 0 };
}
const payerText = f => f.payer === 'Ambos'
  ? `Ambos pagaram (G ${fmtBRL(fuelShares(f).Gabriel)} · M ${fmtBRL(fuelShares(f)['Márcia'])})`
  : `${f.payer} pagou`;

function monthCalc(mk) {
  const trips = S.trips.filter(t => monthKey(t.date) === mk);
  const fuels = S.fuels.filter(f => monthKey(f.date) === mk);
  const d = {};
  for (const n of DRIVERS) d[n] = { km: 0, kmSolo: 0, kmAmbos: 0, L: 0, est: 0, paid: 0, cost: 0, net: 0 };
  let kmAmbos = 0;
  for (const t of trips) {
    const r = tripCalc(t);
    if (t.driver === 'Ambos') {
      kmAmbos += r.km;
      for (const n of DRIVERS) { d[n].km += r.km / 2; d[n].kmAmbos += r.km / 2; d[n].L += r.L / 2; d[n].est += r.cost / 2; }
    } else if (d[t.driver]) {
      d[t.driver].km += r.km; d[t.driver].kmSolo += r.km; d[t.driver].L += r.L; d[t.driver].est += r.cost;
    }
  }
  for (const f of fuels) { const sh = fuelShares(f); for (const n of DRIVERS) d[n].paid += sh[n]; }
  const totalKm = sum(DRIVERS, n => d[n].km);
  const estL = sum(DRIVERS, n => d[n].L);
  const estCost = sum(DRIVERS, n => d[n].est);
  const liters = sum(fuels, f => f.liters);
  const spent = sum(fuels, f => f.value);
  const real = realFor(mk);
  const realKmL = real ? real.kml : null;
  const estKmL = estL > 0 ? totalKm / estL : null;
  const canReal = !!real && estL > 0;
  const mode = canReal && S.modes[mk] === 'real' ? 'real' : 'estimate';
  // Pelo consumo real: os litros de cada um são recalculados com o km/L medido (tanque cheio → tanque cheio).
  const factor = mode === 'real' ? estKmL / realKmL : 1;
  for (const n of DRIVERS) {
    d[n].cost = d[n].est * factor;
    d[n].net = d[n].paid - d[n].cost;
  }
  return { trips, fuels, d, totalKm, kmAmbos, estL, estCost, liters, spent, real, realKmL, estKmL, canReal, mode, factor };
}

/* ===== Consumo real: só entre dois abastecimentos de tanque cheio ===== */
function odoOf(f) {
  if (Number.isFinite(f.odo)) return f.odo;
  let best = null; // sem KM informado: usa o último KM final registrado até aquele abastecimento
  for (const t of S.trips) if (byDate(t, f) <= 0 && (best == null || t.kmEnd > best)) best = t.kmEnd;
  return best;
}
function fullTankIntervals() {
  const list = S.fuels.map(f => ({ f, odo: odoOf(f) })).filter(x => x.odo != null)
    .sort((a, b) => a.odo - b.odo || byDate(a.f, b.f));
  const out = [];
  let start = null, L = 0;
  for (const x of list) {
    if (start) L += x.f.liters;
    if (x.f.full) {
      if (start && x.odo > start.odo && L > 0) out.push({ from: start.f, to: x.f, km: x.odo - start.odo, L, kml: (x.odo - start.odo) / L, date: x.f.date });
      start = x; L = 0;
    }
  }
  return out;
}
function realFor(mk) {
  const all = fullTankIntervals();
  const inMonth = all.filter(i => monthKey(i.date) === mk);
  if (inMonth.length) { const km = sum(inMonth, i => i.km), L = sum(inMonth, i => i.L); return { kml: km / L, km, L, n: inMonth.length, source: 'mes' }; }
  const before = all.filter(i => monthKey(i.date) < mk).pop();
  return before ? { kml: before.kml, km: before.km, L: before.L, n: 1, source: 'anterior', date: before.date } : null;
}

/* Parte de cada um no tanque (em litros): o que pagou − o que rodou (+/− Pix).
   Negativo = está usando a parte do outro (emprestado), compensado no próximo abastecimento. */
/* Um trecho é "depois" de um abastecimento se terminou além do KM do abastecimento
   (sem KM conhecido, vale a ordem de data/lançamento). */
function tripAfterFuel(t, f) {
  const odo = odoOf(f);
  return odo != null ? t.kmEnd > odo : byDate(t, f) > 0;
}
const fuelOrder = (a, b) => ((odoOf(a) ?? 0) - (odoOf(b) ?? 0)) || byDate(a, b);
function shareCalc(until) {
  const upTo = x => !until || byDate(x, until) <= 0;
  const tripUpTo = t => !until || !tripAfterFuel(t, until);
  const L = { Gabriel: (S.settings.initialTankL || 0) / 2, 'Márcia': (S.settings.initialTankL || 0) / 2 };
  for (const f of S.fuels) if (!until || fuelOrder(f, until) <= 0) { const sh = fuelShares(f); for (const n of DRIVERS) L[n] += f.value > 0 ? f.liters * sh[n] / f.value : 0; }
  const factors = {};
  for (const t of S.trips) if (tripUpTo(t)) {
    const mk = monthKey(t.date); if (!(mk in factors)) factors[mk] = monthCalc(mk).factor;
    const l = tripCalc(t).L * factors[mk];
    if (t.driver === 'Ambos') { L.Gabriel -= l / 2; L['Márcia'] -= l / 2; } else if (L[t.driver] != null) L[t.driver] -= l;
  }
  for (const p of S.settlements) if (upTo(p)) { const l = p.value / priceAt(p.date); if (L[p.from] != null && L[p.to] != null) { L[p.from] += l; L[p.to] -= l; } }
  const price = currentPrice(), kml = S.settings.baseKmL;
  const out = {};
  for (const n of DRIVERS) out[n] = { L: L[n], value: L[n] * price, km: L[n] * kml };
  return out;
}

/* Vidrinhos: quanto cada um já consumiu da própria parte desde o último abastecimento */
function jarData() {
  const last = [...S.fuels].sort(fuelOrder).pop();
  const at = last ? shareCalc(last) : null, now = shareCalc();
  const out = {};
  for (const n of DRIVERS) {
    const cap = at ? Math.max(0, at[n].L) : Math.max(0, (S.settings.initialTankL || 0) / 2);
    const used = Math.max(0, (at ? at[n].L : cap) - now[n].L);
    const km = sum(S.trips.filter(t => !last || tripAfterFuel(t, last)), t => {
      const k = tripCalc(t).km; return t.driver === 'Ambos' ? k / 2 : t.driver === n ? k : 0;
    });
    out[n] = { cap, used, left: now[n].L, km, pct: cap > 0 ? used / cap : (used > 0 ? 2 : 0) };
  }
  return { last, d: out };
}
function jarSVG(n, x) {
  const id = 'jar' + cls(n), over = x.pct > 1, p = Math.min(1, x.pct);
  const top = 26, bot = 116, h = (bot - top) * p, y = bot - h;
  return `<svg viewBox="0 0 80 122" class="jar" aria-hidden="true">
    <defs><clipPath id="${id}"><rect x="10" y="${top}" width="60" height="${bot - top}" rx="14"/></clipPath>
      <linearGradient id="${id}g" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity=".18"/><stop offset=".35" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
    <rect x="27" y="4" width="26" height="8" rx="3" class="lid"/>
    <rect x="30" y="12" width="20" height="14" rx="2" class="glass"/>
    <g clip-path="url(#${id})">
      <rect x="10" y="${top}" width="60" height="${bot - top}" class="glass-in"/>
      <rect x="0" y="${y.toFixed(1)}" width="80" height="${h.toFixed(1)}" class="liq c-${cls(n)}${over ? ' over' : ''}"/>
      ${h > 2 ? `<path d="M0 ${y.toFixed(1)} q10 -3 20 0 t20 0 t20 0 t20 0 t20 0 v4 h-100z" class="wave c-${cls(n)}${over ? ' over' : ''}"/>` : ''}
      <rect x="10" y="${top}" width="60" height="${bot - top}" fill="url(#${id}g)"/>
    </g>
    <rect x="10" y="${top}" width="60" height="${bot - top}" rx="14" class="glass"/>
    ${[.25, .5, .75].map(t => `<line x1="62" x2="70" y1="${(bot - (bot - top) * t).toFixed(1)}" y2="${(bot - (bot - top) * t).toFixed(1)}" class="tick"/>`).join('')}
  </svg>`;
}
function jarChart() {
  const { last, d } = jarData();
  return `<div class="chart jars"><div class="ct">Consumo da sua parte${last ? ` · desde o abastecimento${odoOf(last) != null ? ` no KM ${N0.format(odoOf(last))}` : ` de ${fmtDate(last.date)}`}` : ''}</div>
    <div class="jar-row">${DRIVERS.map(n => { const x = d[n]; return `<div class="jar-col">
      <div class="jar-km">${N0.format(Math.round(x.km))} km</div>
      ${jarSVG(n, x)}
      <div class="jar-pct ${x.pct > 1 ? 'neg' : ''}">${x.cap > 0 ? N0.format(Math.round(x.pct * 100)) + '%' : '—'}</div>
      <div class="jar-sub">${x.pct > 1 ? `passou ${fmtL(x.used - x.cap)} (emprestado)` : `${fmtL(x.used)} de ${fmtL(x.cap)}`}</div>
      <div class="jar-name">${n}</div></div>`; }).join('')}</div></div>`;
}

function tankChart() {
  const sh = shareCalc(), tank = tankCalc(), cap = tank.cap;
  const g = sh.Gabriel.L, m = sh['Márcia'].L, total = Math.max(0, g + m);
  const pct = v => Math.max(0, Math.min(100, v / cap * 100)).toFixed(2);
  // Quem está negativo: a parte física dele é zero e o "emprestado" aparece listrado dentro da parte do outro.
  let segs;
  if (g < 0) segs = [{ c: 'c-m', w: pct(total) }, { c: 'c-m borrow', w: pct(Math.min(-g, cap)) }];
  else if (m < 0) segs = [{ c: 'c-g', w: pct(total) }, { c: 'c-g borrow', w: pct(Math.min(-m, cap)) }];
  else segs = [{ c: 'c-g', w: pct(g) }, { c: 'c-m', w: pct(m) }];
  const row = n => {
    const x = sh[n], neg = x.L < -0.005, other = n === 'Gabriel' ? 'Márcia' : 'Gabriel';
    return `<div class="share ${cls(n)}"><div class="sh-name"><i class="c-${cls(n)}"></i>${n}</div>
      ${neg
        ? `<div class="sh-val neg">−${fmtL(-x.L)}</div><div class="sh-sub">usou ${fmtBRL(-x.value)} da parte de ${other} · repõe no próximo abastecimento</div>`
        : `<div class="sh-val">${fmtL(x.L)}</div><div class="sh-sub">${fmtBRL(x.value)} · ~${fmtKm(x.km)} para rodar</div>`}</div>`;
  };
  return `<section class="panel"><h2>⛽ Minha parte no tanque</h2>
    <div class="tank2" role="img" aria-label="Gabriel ${N2.format(g)} litros, Márcia ${N2.format(m)} litros">
      ${segs.map(sg => `<b class="${sg.c}" style="width:${sg.w}%"></b>`).join('')}
      <span class="cap">${fmtL(total)} de ${N0.format(cap)} L</span>
    </div>
    <div class="split2" style="margin-top:10px">${row('Gabriel')}${row('Márcia')}</div>
    <p class="hint">Cada abastecimento entra na parte de quem pagou (dividido = meio a meio). Cada km rodado sai da parte de quem dirigiu. Se alguém zerar a parte dele e continuar rodando, passa a usar a do outro (listrado) e fica negativo até repor.</p>
  </section>`;
}

function tankCalc() {
  const bought = sum(S.fuels, f => f.liters);
  const used = sum(S.trips, t => tripCalc(t).L);
  const L = (S.settings.initialTankL || 0) + bought - used;
  const cap = S.settings.tankL || 52;
  return { L, pct: Math.max(0, Math.min(1, L / cap)), value: Math.max(0, L) * currentPrice(), autonomy: Math.max(0, L) * S.settings.baseKmL, cap };
}

/* Saldo corrente acumulado (não zera na virada do mês).
   Regra "uso": cada um paga só o que rodou; a gasolina que sobra no tanque é de quem pagou.
   Regra "meio": a sobra do tanque é dividida 50/50. Acertos (Pix) entram como pagamento entre os dois. */
function ledger() {
  const months = new Set([...S.trips, ...S.fuels].map(x => monthKey(x.date)));
  const paid = { Gabriel: 0, 'Márcia': 0 }, cost = { Gabriel: 0, 'Márcia': 0 }, net = {};
  for (const mk of months) { const c = monthCalc(mk); for (const n of DRIVERS) { paid[n] += c.d[n].paid; cost[n] += c.d[n].cost; } }
  const pix = { Gabriel: 0, 'Márcia': 0 };
  for (const s of S.settlements) if (pix[s.from] != null && pix[s.to] != null) { pix[s.from] += s.value; pix[s.to] -= s.value; }
  for (const n of DRIVERS) net[n] = paid[n] + pix[n] - cost[n];
  const g = net.Gabriel, m = net['Márcia'];
  let transfer; // > 0: Márcia deve a Gabriel; < 0: Gabriel deve a Márcia
  if (S.settings.rule === 'meio') transfer = (g - m) / 2;
  else transfer = (m < 0 && g > 0) ? Math.min(-m, g) : (g < 0 && m > 0) ? -Math.min(-g, m) : 0;
  return { paid, cost, net, pix, transfer, tankCredit: Math.max(0, g + m) };
}
function oweText(l) {
  const v = Math.abs(l.transfer);
  if (v < 0.005) return { main: 'Tudo certo ✅', sub: 'Ninguém deve nada', next: null };
  return l.transfer > 0
    ? { main: `Márcia deve ${fmtBRL(v)} a Gabriel`, sub: S.settings.rule === 'meio' ? 'Quem rodou mais compensa a diferença' : 'Gasolina emprestada da parte de Gabriel', next: 'Márcia', from: 'Márcia', to: 'Gabriel', v }
    : { main: `Gabriel deve ${fmtBRL(v)} a Márcia`, sub: S.settings.rule === 'meio' ? 'Quem rodou mais compensa a diferença' : 'Gasolina emprestada da parte de Márcia', next: 'Gabriel', from: 'Gabriel', to: 'Márcia', v };
}

/* ================= Render: Painel ================= */
function revokeUrls() { S.urls.forEach(u => URL.revokeObjectURL(u)); S.urls = []; }

function barChart(title, groups, fmt, legend) {
  const max = Math.max(1, ...groups.flatMap(g => g.bars.map(b => b.v)));
  return `<div class="chart"><div class="ct">${esc(title)}</div>
    <div class="plot">${groups.map(g => `<div class="grp">${g.bars.map(b =>
      `<div class="bar" title="${esc(b.t || '')}"><em>${fmt(b.v)}</em><b class="${b.c}" style="height:${(b.v / max * 78).toFixed(1)}%"></b></div>`).join('')}</div>`).join('')}</div>
    <div class="xl">${groups.map(g => `<span>${esc(g.label)}</span>`).join('')}</div>
    ${legend ? `<div class="legend">${legend}</div>` : ''}</div>`;
}

function renderDash() {
  const c = monthCalc(S.month);
  const tank = tankCalc();
  const led = ledger();
  const ow = oweText(led);
  const lt = latestTrip();
  const reserveAlert = lt && Number.isFinite(lt.autonomy) && lt.autonomy <= S.settings.reserveKm;
  const tankLow = tank.autonomy <= S.settings.reserveKm && (S.fuels.length || S.settings.initialTankL);
  const G = c.d.Gabriel, M = c.d['Márcia'];

  $('#view-dash').innerHTML = `
  <section class="cards">
    <div class="card"><div class="lbl">Total KM</div><div class="val">${fmtKm(c.totalKm)}</div>
      <div class="sub">${c.trips.length} trecho(s)${c.kmAmbos ? ` · ${fmtKm(c.kmAmbos)} ambos` : ''}</div></div>
    <div class="card"><div class="lbl">Total Gasto</div><div class="val">${fmtBRL(c.spent)}</div>
      <div class="sub">${c.fuels.length} abastec. · ${fmtL(c.liters)}</div></div>
    <div class="card"><div class="lbl">Consumo Real</div><div class="val">${fmtKmL(c.realKmL)}</div>
      <div class="sub">${c.real ? (c.real.source === 'mes' ? `tanque cheio → cheio · ${fmtKm(c.real.km)}` : `último medido (${fmtDate(c.real.date)})`) : 'precisa de 2 abastec. com tanque cheio'}</div>
      <div class="sub">Estimado: ${fmtKmL(c.estKmL)}</div></div>
    <div class="card ${tankLow ? 'alert' : ''}"><div class="lbl">Saldo do Tanque</div><div class="val">${fmtL(tank.L)}</div>
      <div class="sub">${fmtBRL(tank.value)} · ~${fmtKm(tank.autonomy)}</div>
      <div class="tankbar"><i class="${tank.pct < .15 ? 'low' : ''}" style="width:${(tank.pct * 100).toFixed(0)}%"></i></div></div>
    <div class="card wide owe"><div class="lbl">Quem deve a quem · saldo acumulado</div><div class="val">${ow.main}</div>
      <div class="sub">${ow.sub}</div>
      <div class="sub">${S.settings.rule === 'meio' ? 'Regra: igualar as partes do tanque' : 'Regra: cada um usa a sua parte do tanque'}</div>
      ${ow.next ? `<div class="next">${S.settings.rule === 'meio' ? `💡 Faça um Pix de <b>${fmtBRL(ow.v)}</b> para ${ow.to}, ou no próximo abastecimento dividido <b>${ow.from}</b> paga ${fmtBRL(ow.v)} a mais que a metade dele(a).` : `⛽ No próximo abastecimento, os ${fmtBRL(ow.v)} são descontados da parte de <b>${ow.from}</b> automaticamente (ou acertem por Pix).`}</div>
      <button class="btn sm" data-act="pix" style="margin-top:8px">💸 Registrar acerto por Pix</button>` : ''}</div>
  </section>
  ${tankChart()}
  ${reserveAlert ? `<div class="banner">⚠️ Reserva: o painel indicou <b>${fmtKm(lt.autonomy)}</b> até zerar (KM To 0) no último registro. Abasteça em breve.</div>` : ''}
  <div class="actions">
    <button class="btn primary big" data-act="trip">📷 Registrar KM</button>
    <button class="btn big" data-act="fuel">⛽ Abastecer</button>
  </div>

  <section class="panel">
    <h2>Por motorista</h2>
    <div class="charts">
      ${jarChart()}
      ${barChart('R$ consumo × pago', [
        { label: 'Gabriel', bars: [{ v: G.cost, c: 'c-g' }, { v: G.paid, c: 'c-g paid' }] },
        { label: 'Márcia', bars: [{ v: M.cost, c: 'c-m' }, { v: M.paid, c: 'c-m paid' }] },
      ], v => fmtBRL(v), '<span><i class="c-g"></i>consumo</span><span><i class="c-g paid"></i>pago</span>')}
    </div>
    <p class="hint">Trechos "Ambos" entram 50/50 para cada um (KM e custo).</p>
  </section>

  <section class="panel">
    <h2>Fechamento do mês</h2>
    <div class="split2">
      ${DRIVERS.map(n => { const x = c.d[n]; return `
      <div class="who ${cls(n)}"><h4>${n}</h4>
        <div class="kv"><span>KM</span><span>${fmtKm(x.km)}</span></div>
        <div class="kv"><span>↳ sozinho</span><span>${fmtKm(x.kmSolo)}</span></div>
        <div class="kv"><span>↳ ambos (50%)</span><span>${fmtKm(x.kmAmbos)}</span></div>
        <div class="kv"><span>Litros est.</span><span>${fmtL(x.L)}</span></div>
        <div class="kv"><span>Consumo</span><span>${fmtBRL(x.cost)}</span></div>
        <div class="kv"><span>Pagou</span><span>${fmtBRL(x.paid)}</span></div>
        <div class="kv strong"><span>Pagou − consumo</span><span class="${x.net >= 0 ? 'pos' : 'neg'}">${fmtBRL(x.net)}</span></div>
      </div>`; }).join('')}
    </div>
    <div class="cmp">
      <div><small>Consumo real</small><b>${fmtKmL(c.realKmL)}</b><small>${c.real ? `${fmtKm(c.real.km)} ÷ ${fmtL(c.real.L)} entre tanques cheios${c.real.source === 'anterior' ? ` (medição de ${fmtDate(c.real.date)})` : ''}` : 'Ainda sem medição: registre dois abastecimentos com "tanque cheio" e o KM do painel.'}</small></div>
      <div><small>Estimativa</small><b>${fmtKmL(c.estKmL)}</b><small>${fmtKm(c.totalKm)} ÷ ${fmtL(c.estL)} estimados</small></div>
    </div>
    ${c.realKmL && c.estKmL ? `<p class="hint">Diferença real vs. estimado: <b>${N2.format((c.realKmL / c.estKmL - 1) * 100)}%</b>. Custo estimado do mês: ${fmtBRL(c.estCost)}.</p>` : ''}
    <label class="switch"><span>Recalcular acerto pelo <b>consumo real</b> do mês<br><small>Usa o km/L medido entre tanques cheios no lugar do estimado (mantém a proporção das condições de cada trecho).</small></span>
      <input type="checkbox" id="modeReal" ${c.mode === 'real' ? 'checked' : ''} ${c.canReal ? '' : 'disabled'}></label>
    <p class="hint">O consumo real só é medido entre dois abastecimentos marcados como <b>tanque cheio</b>: KM rodado entre eles ÷ litros colocados no segundo (e nos intermediários).</p>
    <div class="btn-grid">
      <button class="btn" data-act="share-summary">💬 Enviar resumo</button>
      <button class="btn" data-act="csv-month">📄 CSV do mês</button>
    </div>
  </section>`;

  $('#modeReal')?.addEventListener('change', async e => {
    S.modes[S.month] = e.target.checked ? 'real' : 'estimate';
    await saveModes(); render();
    toast(e.target.checked ? 'Acerto recalculado pelo consumo real' : 'Acerto pelo consumo estimado');
  });
}

/* ================= Render: Histórico ================= */
let histAll = false;
function renderHist() {
  revokeUrls();
  const inMonth = x => histAll || monthKey(x.date) === S.month;
  const items = [
    ...S.trips.filter(inMonth).map(t => ({ kind: 'trip', x: t })),
    ...S.fuels.filter(inMonth).map(f => ({ kind: 'fuel', x: f })),
    ...S.settlements.filter(inMonth).map(p => ({ kind: 'pix', x: p })),
  ].sort((a, b) => -byDate(a.x, b.x) || (b.kind === 'trip' ? (b.x.kmEnd - (a.x.kmEnd || 0)) : 0));

  let html = `<div class="hist-filter">
      <button class="chip ${histAll ? '' : 'on'}" data-hist="month">${esc(monthLabel(S.month))}</button>
      <button class="chip ${histAll ? 'on' : ''}" data-hist="all">Tudo</button></div>`;
  if (!items.length) html += `<div class="empty">Nenhum registro ${histAll ? '' : 'neste mês'}.<br>Toque em 📷 para registrar o KM.</div>`;
  let lastDay = '';
  for (const it of items) {
    if (it.x.date !== lastDay) {
      lastDay = it.x.date;
      const dt = new Date(lastDay + 'T12:00:00');
      const ds = dt.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
      html += `<div class="day">${ds.charAt(0).toUpperCase() + ds.slice(1)}</div>`;
    }
    if (it.kind === 'pix') {
      const p = it.x;
      html += `<div class="item ${esc(p.from)}"><div class="ic">💸</div>
        <div class="body"><div class="t">Acerto por Pix · ${esc(p.from)} → ${esc(p.to)}</div>
          ${p.note ? `<div class="s">📝 ${esc(p.note)}</div>` : ''}
          <div class="ops"><button class="btn sm danger" data-del-pix="${p.id}">🗑️ Excluir</button></div></div>
        <div class="amt">${fmtBRL(p.value)}<br><small>pix</small></div></div>`;
    } else if (it.kind === 'trip') {
      const t = it.x, r = tripCalc(t);
      html += `<div class="item ${esc(t.driver)}">
        ${t.photoId ? `<img class="thumb" data-photo="${esc(t.photoId)}" alt="Painel">` : '<div class="ic">🛣️</div>'}
        <div class="body"><div class="t">${esc(t.driver)} · ${fmtKm(r.km)}</div>
          <div class="s">${N0.format(t.kmStart)} → ${N0.format(t.kmEnd)} · ${esc(r.c?.name || '')}${t.ac ? ' ❄️ ar ligado' : ''} (${N2.format(r.kml)} km/L)</div>
          <div class="s">~${fmtL(r.L)}${t.driver === 'Ambos' ? ` · ${fmtBRL(r.cost / 2)} cada` : ''}${Number.isFinite(t.autonomy) ? ` · painel: ${fmtKm(t.autonomy)} até 0` : ''}</div>
          ${t.note ? `<div class="s">📝 ${esc(t.note)}</div>` : ''}
          <div class="ops"><button class="btn sm" data-edit-trip="${t.id}">✏️ Editar</button><button class="btn sm danger" data-del-trip="${t.id}">🗑️ Excluir</button></div></div>
        <div class="amt">${fmtBRL(r.cost)}<br><small>estimado</small></div></div>`;
    } else {
      const f = it.x;
      html += `<div class="item ${esc(f.payer)}">
        ${f.photoId ? `<img class="thumb" data-photo="${esc(f.photoId)}" alt="Comprovante">` : '<div class="ic">⛽</div>'}
        <div class="body"><div class="t">Abastecimento · ${esc(payerText(f))}</div>
          <div class="s">${fmtL(f.liters)} × ${fmtBRL(f.price)}/L${f.full ? ' · tanque cheio' : ''}${Number.isFinite(f.odo) ? ` · ${fmtKm(f.odo)}` : ''}</div>
          ${f.note ? `<div class="s">📝 ${esc(f.note)}</div>` : ''}
          <div class="ops"><button class="btn sm" data-edit-fuel="${f.id}">✏️ Editar</button><button class="btn sm danger" data-del-fuel="${f.id}">🗑️ Excluir</button></div></div>
        <div class="amt">${fmtBRL(f.value)}<br><small>pago</small></div></div>`;
    }
  }
  html += `<div class="btn-grid"><button class="btn" data-act="csv-${histAll ? 'all' : 'month'}">📄 Exportar CSV</button><button class="btn" data-act="json-light">💾 Exportar JSON</button></div>`;
  $('#view-hist').innerHTML = html;
  $$('#view-hist img[data-photo]').forEach(async img => {
    const p = await DB.get('photos', img.dataset.photo);
    if (p?.blob) { const u = URL.createObjectURL(p.blob); S.urls.push(u); img.src = u; }
  });
}

/* ================= Render: Perfil ================= */
let installEvt = null;
function renderPerfil() {
  const st = S.settings;
  $('#view-perfil').innerHTML = `
  <section class="panel"><h2>🚗 Perfil do carro</h2>
    <label class="field"><span>Nome do carro</span><input data-set="carName" value="${esc(st.carName)}"></label>
    <div class="row2">
      <label class="field"><span>Consumo base cidade (km/L)</span><input data-set="baseKmL" data-num inputmode="decimal" value="${numStr(st.baseKmL)}"></label>
      <label class="field"><span>Preço padrão do litro (R$)</span><input data-set="price" data-num inputmode="decimal" value="${numStr(st.price)}"></label>
    </div>
    <div class="row2">
      <label class="field"><span>Tanque (L)</span><input data-set="tankL" data-num inputmode="decimal" value="${numStr(st.tankL, 0)}"></label>
      <label class="field"><span>Litros no tanque no início</span><input data-set="initialTankL" data-num inputmode="decimal" value="${numStr(st.initialTankL)}"></label>
    </div>
    <label class="field"><span>Regra do acerto</span><select data-rule>
      <option value="uso" ${st.rule !== 'meio' ? 'selected' : ''}>Cada um usa a sua parte do tanque (pega emprestado e repõe no próximo abastecimento)</option>
      <option value="meio" ${st.rule === 'meio' ? 'selected' : ''}>Igualar as partes (quem rodou mais paga a metade da diferença)</option></select></label>
    <label class="field"><span>Alerta de reserva quando "KM To 0" ≤ (km)</span><input data-set="reserveKm" data-num inputmode="numeric" value="${numStr(st.reserveKm, 0)}"></label>
    <h3>Condições do trajeto (multiplicador sobre o consumo base)</h3>
    <div class="cond-row cond-head"><span>Condição</span><span>Sem ar</span><span>Com ar</span><span></span></div>
    <div id="condList">${st.conditions.map(c => `
      <div class="cond-row" data-cid="${esc(c.id)}">
        <input data-cf="name" value="${esc(c.name)}" aria-label="Nome">
        <input data-cf="mult" inputmode="decimal" value="${numStr(c.mult)}" aria-label="Multiplicador">
        <input data-cf="ac" inputmode="decimal" value="${numStr(c.ac)}" aria-label="Multiplicador do ar-condicionado">
        <button class="x" data-cdel="${esc(c.id)}" aria-label="Remover">✕</button>
      </div>`).join('')}</div>
    <p class="hint">Menor que 1 = gasta mais. "Com ar" multiplica o "Sem ar". Ex.: ${N2.format(st.baseKmL)} km/L × ${N2.format(st.conditions[0].mult)} × ${N2.format(st.conditions[0].ac)} = ${N2.format(st.baseKmL * st.conditions[0].mult * st.conditions[0].ac)} km/L em ${esc(st.conditions[0].name)} com ar.</p>
    <button class="btn sm" data-act="cond-add" style="margin-top:8px">+ Condição</button>
  </section>

  <section class="panel"><h2>💾 Backup e exportação</h2>
    <div class="btn-grid">
      <button class="btn" data-act="json-full">Backup JSON (com fotos)</button>
      <button class="btn" data-act="json-light">Backup JSON (leve)</button>
      <button class="btn" data-act="csv-all">CSV completo</button>
      <label class="btn">Restaurar JSON<input type="file" id="importFile" accept="application/json,.json" hidden></label>
    </div>
    <p class="hint">Os arquivos podem ser enviados pelo WhatsApp ou salvos no Drive pelo menu de compartilhar do celular. Tudo fica salvo apenas neste aparelho (IndexedDB) — faça backups regulares.</p>
  </section>

  <section class="panel"><h2>🔎 Leitura automática (OCR)</h2>
    <p class="hint" style="margin-top:0">O OCR roda no próprio aparelho (Tesseract.js). Na primeira vez ele baixa ~5 MB e depois funciona offline.</p>
    <button class="btn block" data-act="ocr-warm" style="margin-top:8px">Preparar OCR para uso offline</button>
    <div class="ocr-status" id="warmStatus"></div>
  </section>

  <section class="panel"><h2>⚙️ App</h2>
    <div class="btn-grid">
      <button class="btn" data-act="install" ${installEvt ? '' : 'hidden'}>📲 Instalar app</button>
      <button class="btn danger" data-act="wipe">Apagar tudo</button>
    </div>
    <p class="hint" id="storageInfo"></p>
    <p class="hint">Versão ${APP_VERSION}</p>
  </section>`;

  $$('#view-perfil [data-set]').forEach(inp => inp.addEventListener('change', async () => {
    const k = inp.dataset.set;
    if ('num' in inp.dataset) {
      const v = parseNum(inp.value);
      if (!Number.isFinite(v) || v < 0 || (k === 'baseKmL' && v === 0)) { toast('Valor inválido'); inp.value = numStr(st[k]); return; }
      st[k] = v;
    } else st[k] = inp.value.trim() || DEFAULTS[k];
    await saveSettings(); $('#carName').textContent = st.carName; toast('Perfil salvo');
  }));
  $$('#condList .cond-row').forEach(row => $$('input', row).forEach(inp => inp.addEventListener('change', async () => {
    const c = st.conditions.find(x => x.id === row.dataset.cid);
    if (inp.dataset.cf === 'mult' || inp.dataset.cf === 'ac') {
      const k = inp.dataset.cf;
      const v = parseNum(inp.value);
      if (!Number.isFinite(v) || v <= 0) { toast('Multiplicador inválido'); inp.value = numStr(c[k]); return; }
      c[k] = v;
    } else c.name = inp.value.trim() || c.name;
    await saveSettings(); toast('Condição salva — acertos recalculados');
  })));
  $('#importFile').addEventListener('change', e => importJSON(e.target.files[0]));
  $('#view-perfil [data-rule]').addEventListener('change', async e => { st.rule = e.target.value; await saveSettings(); toast('Regra do acerto alterada'); });
  if (navigator.storage?.estimate) navigator.storage.estimate().then(e => {
    const el = $('#storageInfo'); if (el) el.textContent = `Espaço usado: ${N2.format((e.usage || 0) / 1048576)} MB · ${S.trips.length} trechos · ${S.fuels.length} abastecimentos`;
  });
}

/* ================= Navegação ================= */
function render() {
  $('#mLabel').textContent = monthLabel(S.month);
  if (S.view === 'dash') renderDash();
  if (S.view === 'hist') renderHist();
  if (S.view === 'perfil') renderPerfil();
}
function setView(v) {
  S.view = v;
  $$('.view').forEach(el => el.classList.toggle('active', el.id === 'view-' + v));
  $$('.bottomnav [data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === v));
  render(); window.scrollTo(0, 0);
}

/* ================= Sheet ================= */
function openSheet(html) {
  const w = $('#sheet'); $('.sheet', w).innerHTML = html; w.hidden = false;
  document.body.style.overflow = 'hidden';
}
function closeSheet() {
  $('#sheet').hidden = true; document.body.style.overflow = '';
  if (closeSheet.url) { URL.revokeObjectURL(closeSheet.url); closeSheet.url = null; }
}
const segHTML = (id, opts, val) => `<div class="seg" id="${id}">${opts.map(o => `<button type="button" data-v="${esc(o)}" class="${o === val ? 'on' : ''}">${esc(o)}</button>`).join('')}</div>`;
function bindSeg(el, onChange) {
  el.addEventListener('click', e => {
    const b = e.target.closest('button[data-v]'); if (!b) return;
    $$('button', el).forEach(x => x.classList.toggle('on', x === b));
    onChange && onChange(b.dataset.v);
  });
}
const segVal = el => $('button.on', el)?.dataset.v;

/* ================= Imagens ================= */
async function fileToBitmap(file) {
  if ('createImageBitmap' in window) { try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (_) { /* fallback */ } }
  return new Promise((res, rej) => { const img = new Image(); img.onload = () => res(img); img.onerror = rej; img.src = URL.createObjectURL(file); });
}
function drawScaled(src, max) {
  const w = src.width, h = src.height, s = Math.min(1, max / Math.max(w, h));
  const c = document.createElement('canvas'); c.width = Math.round(w * s); c.height = Math.round(h * s);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height); return c;
}
const canvasBlob = (c, q = .72) => new Promise(r => c.toBlob(r, 'image/jpeg', q));
async function makeThumb(bitmap) { return canvasBlob(drawScaled(bitmap, 1100), .72); }

/* ================= OCR (Tesseract.js local) ================= */
const TESS_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
let tessLoading = null, ocrWorker = null, ocrProgress = null;
function loadTesseract() {
  if (window.Tesseract) return Promise.resolve();
  if (tessLoading) return tessLoading;
  tessLoading = new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = TESS_URL; s.async = true;
    s.onload = res; s.onerror = () => { tessLoading = null; s.remove(); rej(new Error('OCR indisponível (sem internet na primeira vez?)')); };
    document.head.appendChild(s);
  });
  return tessLoading;
}
async function getWorker() {
  await loadTesseract();
  if (!ocrWorker) {
    ocrWorker = await Tesseract.createWorker('eng', 1, { logger: m => ocrProgress && ocrProgress(m) });
    await ocrWorker.setParameters({ tessedit_char_whitelist: '0123456789', tessedit_pageseg_mode: '11' });
  }
  return ocrWorker;
}
function prepCanvas(src, { invert = false, crop = null } = {}) {
  let sx = 0, sy = 0, sw = src.width, sh = src.height;
  if (crop) { sx = sw * crop[0]; sy = sh * crop[1]; sw *= crop[2]; sh *= crop[3]; }
  const max = 1600, s = Math.min(2, max / Math.max(sw, sh));
  const c = document.createElement('canvas'); c.width = Math.round(sw * s); c.height = Math.round(sh * s);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(src, sx, sy, sw, sh, 0, 0, c.width, c.height);
  const im = ctx.getImageData(0, 0, c.width, c.height), p = im.data;
  const hist = new Uint32Array(256), g = new Uint8ClampedArray(p.length / 4);
  for (let i = 0, j = 0; i < p.length; i += 4, j++) { const v = (p[i] * .299 + p[i + 1] * .587 + p[i + 2] * .114) | 0; g[j] = v; hist[v]++; }
  const total = g.length; let lo = 0, hi = 255, acc = 0;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > total * .02) { lo = v; break; } }
  acc = 0; for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > total * .02) { hi = v; break; } }
  const range = Math.max(1, hi - lo);
  for (let i = 0, j = 0; i < p.length; i += 4, j++) {
    let v = ((g[j] - lo) / range) * 255; v = v < 0 ? 0 : v > 255 ? 255 : v;
    if (invert) v = 255 - v;
    p[i] = p[i + 1] = p[i + 2] = v;
  }
  ctx.putImageData(im, 0, 0); return c;
}
function extractCandidates(data, last) {
  const out = new Map();
  const add = (txt, conf) => {
    const digits = String(txt || '').replace(/\D/g, '');
    if (digits.length < 3 || digits.length > 7) return;
    const n = parseInt(digits, 10);
    let s = (conf ?? 60);
    if (digits.length >= 4 && digits.length <= 6) s += 30;
    if (last != null) {
      const d = n - last;
      if (d >= 0 && d <= 3000) s += 120 - d / 30; else if (d < 0) s -= 80; else s -= 25;
    }
    const prev = out.get(n); if (!prev || prev.s < s) out.set(n, { n, s, conf: conf ?? null });
  };
  const words = data?.words || [];
  if (words.length) words.forEach(w => add(w.text, w.confidence));
  (String(data?.text || '').match(/\d[\d .]{1,9}\d/g) || []).forEach(t => add(t, 55));
  return [...out.values()];
}
async function runOCR(bitmap, last, onStatus) {
  const passes = [
    { label: 'imagem inteira', opt: {} },
    { label: 'imagem invertida', opt: { invert: true } },
    { label: 'centro da imagem', opt: { crop: [.15, .25, .7, .5] } },
    { label: 'centro invertido', opt: { crop: [.15, .25, .7, .5], invert: true } },
  ];
  const worker = await getWorker();
  let all = [];
  for (let i = 0; i < passes.length; i++) {
    onStatus(`Lendo ${passes[i].label} (${i + 1}/${passes.length})…`, (i) / passes.length);
    const { data } = await worker.recognize(prepCanvas(bitmap, passes[i].opt));
    all = all.concat(extractCandidates(data, last));
    const best = all.sort((a, b) => b.s - a.s)[0];
    if (best && last != null && best.n >= last && best.n - last <= 3000 && best.s > 150) break; // plausível: para cedo
  }
  const uniq = new Map();
  for (const c of all.sort((a, b) => b.s - a.s)) if (!uniq.has(c.n)) uniq.set(c.n, c);
  return [...uniq.values()].slice(0, 5);
}

/* ================= Formulário: Trecho ================= */
function openTrip(t, autoCamera) {
  const editing = !!t;
  const last = lastKmEnd(t?.id);
  const lt = latestTrip();
  const draft = { blob: null, removePhoto: false };
  const kmStart = editing ? t.kmStart : (last ?? '');
  const drv = t?.driver || lt?.driver || 'Gabriel';
  const cid = cond(t?.cond || lt?.cond).id;
  const ac = !!(t || lt)?.ac;

  openSheet(`
    <div class="sheet-head"><h2>${editing ? 'Editar trecho' : 'Registrar KM'}</h2><button class="icon-btn" data-close aria-label="Fechar">✕</button></div>
    <div class="photo-box">
      <img id="tPrev" alt="Foto do painel" hidden>
      <div class="photo-btns">
        <label class="btn primary">📷 Foto do odômetro<input type="file" id="tCam" accept="image/*" capture="environment" hidden></label>
        <label class="btn">🖼️ Galeria<input type="file" id="tGal" accept="image/*" hidden></label>
      </div>
      <div class="ocr-status" id="ocrStatus">${editing && t.photoId ? 'Foto salva neste registro.' : 'Enquadre só o odômetro para a leitura automática.'}</div>
      <div class="chips ocr-cands" id="ocrCands"></div>
    </div>
    <label class="field"><span>KM Final (odômetro) — confira antes de salvar</span>
      <input id="tEnd" class="km" inputmode="numeric" autocomplete="off" placeholder="ex.: 87.654" value="${editing ? N0.format(t.kmEnd) : ''}"></label>
    <label class="field"><span>KM Inicial <small>${last != null && !editing ? '· vinculado ao último KM final salvo' : ''}</small></span>
      <input id="tStart" inputmode="numeric" autocomplete="off" placeholder="KM no início do trecho" value="${kmStart !== '' ? N0.format(kmStart) : ''}"></label>
    <div class="info" id="tInfo">Informe o KM final.</div>
    <div class="field"><span>Motorista</span>${segHTML('tDrv', DRIVER_OPTS, drv)}</div>
    <div class="field"><span>Condição do trajeto</span><div class="chips" id="tCond">${S.settings.conditions.map(c =>
      `<button type="button" class="chip ${c.id === cid ? 'on' : ''}" data-cid="${esc(c.id)}">${esc(c.name)} <small>×${N2.format(c.mult)}</small></button>`).join('')}</div></div>
    <label class="switch"><span>❄️ Ar-condicionado ligado<br><small id="tAcHint"></small></span><input type="checkbox" id="tAc" ${ac ? 'checked' : ''}></label>
    <div class="row2">
      <label class="field"><span>Data</span><input id="tDate" type="date" value="${t?.date || today()}"></label>
      <label class="field"><span>Autonomia "KM To 0" <small>(opcional)</small></span><input id="tAuto" inputmode="numeric" placeholder="ex.: 120" value="${Number.isFinite(t?.autonomy) ? t.autonomy : ''}"></label>
    </div>
    <p class="hint">A autonomia do painel serve só como alerta de reserva — nunca entra no rateio.</p>
    <label class="field"><span>Observação <small>(opcional)</small></span><input id="tNote" value="${esc(t?.note || '')}" placeholder="ex.: viagem p/ praia"></label>
    ${editing && t.photoId ? '<button type="button" class="btn sm danger" id="tRmPhoto" style="margin-top:10px">Remover foto</button>' : ''}
    <button class="btn primary big block save" id="tSave">${editing ? 'Salvar alterações' : 'Salvar trecho'}</button>
  `);

  const elEnd = $('#tEnd'), elStart = $('#tStart'), info = $('#tInfo');
  let condId = cid;
  const fmtInput = el => { const n = parseKm(el.value); if (Number.isFinite(n)) el.value = N0.format(n); };

  function update() {
    const cc = cond(condId);
    $('#tAcHint').textContent = `${cc.name}: faz ${N0.format(Math.round((1 - cc.ac) * 100))}% menos km por litro com o ar`;
    const a = parseKm(elStart.value), b = parseKm(elEnd.value), d = segVal($('#tDrv'));
    const autonomy = parseKm($('#tAuto').value);
    let cls = '', msg;
    if (!Number.isFinite(b)) msg = 'Informe o KM final.';
    else if (!Number.isFinite(a)) msg = 'Informe o KM inicial.';
    else if (b <= a) { cls = 'bad'; msg = `KM final precisa ser maior que o inicial (${N0.format(a)}).`; }
    else {
      const r = tripCalc({ kmStart: a, kmEnd: b, cond: condId, ac: $('#tAc').checked, date: $('#tDate').value || today() });
      msg = `Trecho: <b>${fmtKm(r.km)}</b> · ${N2.format(r.kml)} km/L · ~${fmtL(r.L)} · <b>${fmtBRL(r.cost)}</b>`;
      if (d === 'Ambos') msg += `<br>Ambos: ${fmtKm(r.km / 2)} e ${fmtBRL(r.cost / 2)} para cada um`;
      if (r.km > 1500) { cls = 'warn'; msg += '<br>⚠️ Trecho muito longo — confira os números.'; }
    }
    if (!editing && last != null && Number.isFinite(a) && a !== last) msg += `<br><small>KM inicial ajustado (último KM final salvo: ${N0.format(last)}).</small>`;
    if (Number.isFinite(autonomy) && autonomy <= S.settings.reserveKm) { cls = cls || 'warn'; msg += `<br>⚠️ Reserva: painel indica ${fmtKm(autonomy)} até 0.`; }
    info.className = 'info ' + cls; info.innerHTML = msg;
  }
  [elEnd, elStart, $('#tAuto'), $('#tDate')].forEach(el => el.addEventListener('input', update));
  [elEnd, elStart].forEach(el => el.addEventListener('blur', () => fmtInput(el)));
  $('#tAc').addEventListener('change', update);
  bindSeg($('#tDrv'), update);
  $('#tCond').addEventListener('click', e => {
    const b = e.target.closest('[data-cid]'); if (!b) return;
    condId = b.dataset.cid; $$('#tCond .chip').forEach(x => x.classList.toggle('on', x === b)); update();
  });
  update();

  if (editing && t.photoId) DB.get('photos', t.photoId).then(p => {
    if (p?.blob) { const u = URL.createObjectURL(p.blob); closeSheet.url = u; const img = $('#tPrev'); if (img) { img.src = u; img.hidden = false; } }
  });
  $('#tRmPhoto')?.addEventListener('click', e => { draft.removePhoto = true; draft.blob = null; $('#tPrev').hidden = true; e.target.remove(); $('#ocrStatus').textContent = 'A foto será removida ao salvar.'; });

  async function onPhoto(file) {
    if (!file) return;
    const st = $('#ocrStatus'), cands = $('#ocrCands');
    cands.innerHTML = '';
    st.textContent = 'Processando foto…';
    try {
      const bmp = await fileToBitmap(file);
      draft.blob = await makeThumb(bmp); draft.removePhoto = false;
      if (closeSheet.url) URL.revokeObjectURL(closeSheet.url);
      closeSheet.url = URL.createObjectURL(draft.blob);
      const img = $('#tPrev'); img.src = closeSheet.url; img.hidden = false;
      const lastRef = Number.isFinite(parseKm(elStart.value)) ? parseKm(elStart.value) : last;
      ocrProgress = m => { if (m.status && m.progress != null && $('#ocrStatus') && /loading|initializ/i.test(m.status)) st.innerHTML = `Preparando OCR… <progress value="${m.progress}" max="1"></progress>`; };
      const list = await runOCR(bmp, lastRef, (msg, p) => { st.innerHTML = `${msg} <progress value="${p}" max="1"></progress>`; });
      if (!$('#ocrCands')) return; // sheet fechado
      if (list.length) {
        const best = list[0];
        elEnd.value = N0.format(best.n); update();
        st.innerHTML = `Detectado: <b>${N0.format(best.n)}</b> — confira e corrija se preciso.`;
        cands.innerHTML = list.map((c, i) => `<button type="button" class="chip ${i === 0 ? 'on' : ''}" data-n="${c.n}">${N0.format(c.n)}</button>`).join('');
        elEnd.focus(); elEnd.select();
      } else {
        st.textContent = 'Não consegui ler o KM. Digite manualmente.'; elEnd.focus();
      }
    } catch (err) {
      console.warn(err);
      st.textContent = (err?.message || 'Falha no OCR') + ' — digite o KM manualmente.'; elEnd.focus();
    } finally { ocrProgress = null; }
  }
  $('#tCam').addEventListener('change', e => onPhoto(e.target.files[0]));
  $('#tGal').addEventListener('change', e => onPhoto(e.target.files[0]));
  $('#ocrCands').addEventListener('click', e => {
    const b = e.target.closest('[data-n]'); if (!b) return;
    elEnd.value = N0.format(+b.dataset.n); $$('#ocrCands .chip').forEach(x => x.classList.toggle('on', x === b)); update();
  });

  $('#tSave').addEventListener('click', async () => {
    const a = parseKm(elStart.value), b = parseKm(elEnd.value);
    if (!Number.isFinite(b)) return toast('Informe o KM final'), elEnd.focus();
    if (!Number.isFinite(a)) return toast('Informe o KM inicial'), elStart.focus();
    if (b <= a) return toast('KM final deve ser maior que o inicial');
    if (b - a > 1500 && !confirm(`Trecho de ${fmtKm(b - a)}. Confirmar?`)) return;
    const autonomy = parseKm($('#tAuto').value);
    const rec = {
      id: t?.id || uid(), createdAt: t?.createdAt || Date.now(), updatedAt: Date.now(),
      date: $('#tDate').value || today(), kmStart: a, kmEnd: b,
      driver: segVal($('#tDrv')) || 'Gabriel', cond: condId, ac: $('#tAc').checked,
      autonomy: Number.isFinite(autonomy) ? autonomy : null,
      note: $('#tNote').value.trim(), photoId: t?.photoId || null,
    };
    if (draft.removePhoto && rec.photoId) { await DB.del('photos', rec.photoId); rec.photoId = null; }
    if (draft.blob) {
      if (rec.photoId) await DB.del('photos', rec.photoId);
      rec.photoId = uid(); await DB.put('photos', { id: rec.photoId, blob: draft.blob, at: Date.now() });
    }
    await DB.put('trips', rec);
    // Recálculo encadeado: se o KM final mudou, ajusta o KM inicial do trecho seguinte que estava vinculado.
    let chained = false;
    if (editing && t.kmEnd !== b) {
      const next = S.trips.find(x => x.id !== rec.id && x.kmStart === t.kmEnd);
      if (next && next.kmEnd > b) { next.kmStart = b; next.updatedAt = Date.now(); await DB.put('trips', next); chained = true; }
    }
    S.trips = S.trips.filter(x => x.id !== rec.id).concat(rec);
    S.month = monthKey(rec.date);
    closeSheet(); render();
    toast((editing ? 'Trecho atualizado' : `Trecho salvo: ${fmtKm(b - a)}`) + (chained ? ' · próximo trecho ajustado' : ''));
  });

  if (autoCamera) setTimeout(() => $('#tCam')?.click(), 50);
}

/* ================= Formulário: Abastecimento ================= */
function openFuel(f) {
  const editing = !!f;
  const draft = { blob: null, removePhoto: false };
  const price = f?.price ?? currentPrice();
  const payer = f?.payer || 'Ambos';
  const lastOdo = lastKmEnd();

  openSheet(`
    <div class="sheet-head"><h2>${editing ? 'Editar abastecimento' : 'Abastecimento'}</h2><button class="icon-btn" data-close aria-label="Fechar">✕</button></div>
    <div class="row2">
      <label class="field"><span>Valor pago (R$)</span><input id="fVal" class="km" inputmode="decimal" placeholder="0,00" value="${editing ? numStr(f.value) : ''}"></label>
      <label class="field"><span>Preço do litro (R$)</span><input id="fPrice" class="km" inputmode="decimal" value="${numStr(price, Math.round(price * 1000) % 10 ? 3 : 2)}"></label>
    </div>
    <div class="info" id="fInfo">Informe o valor pago.</div>
    <div class="field"><span>Quem pagou</span>${segHTML('fPayer', DRIVER_OPTS, payer)}</div>
    <div id="fSplit" ${payer === 'Ambos' ? '' : 'hidden'}>
      <div class="row2">
        <label class="field"><span>Gabriel pagou (R$)</span><input id="fShareG" inputmode="decimal" value="${editing && f.payer === 'Ambos' ? numStr(fuelShares(f).Gabriel) : ''}" placeholder="metade"></label>
        <label class="field"><span>Márcia pagou (R$)</span><input id="fShareM" inputmode="decimal" disabled placeholder="metade"></label>
      </div>
      <p class="hint">Deixe em branco para dividir meio a meio.</p>
    </div>
    <div class="row2">
      <label class="field"><span>Data</span><input id="fDate" type="date" value="${f?.date || today()}"></label>
      <label class="field"><span>KM no painel <small>(opcional)</small></span><input id="fOdo" inputmode="numeric" placeholder="${lastOdo != null ? N0.format(lastOdo) : ''}" value="${Number.isFinite(f?.odo) ? N0.format(f.odo) : (!editing && lastOdo != null ? N0.format(lastOdo) : '')}"></label>
    </div>
    <label class="switch"><span>Completou o tanque?<br><small>Marque quando encher até desarmar a bomba: é o que permite medir o consumo real.</small></span><input type="checkbox" id="fFull" ${f?.full ? 'checked' : ''}></label>
    <div class="field"><span>Foto do comprovante/painel <small>(opcional)</small></span>
      <div class="photo-box"><img id="fPrev" alt="Comprovante" hidden>
        <div class="photo-btns"><label class="btn">📷 Câmera<input type="file" id="fCam" accept="image/*" capture="environment" hidden></label>
        <label class="btn">🖼️ Galeria<input type="file" id="fGal" accept="image/*" hidden></label></div>
        ${editing && f.photoId ? '<button type="button" class="btn sm danger" id="fRmPhoto" style="margin-top:8px">Remover foto</button>' : ''}
      </div></div>
    <label class="field"><span>Observação <small>(opcional)</small></span><input id="fNote" value="${esc(f?.note || '')}" placeholder="ex.: posto da esquina"></label>
    <button class="btn primary big block save" id="fSave">${editing ? 'Salvar alterações' : 'Salvar abastecimento'}</button>
  `);

  const info = $('#fInfo');
  function update() {
    const v = parseNum($('#fVal').value), p = parseNum($('#fPrice').value);
    if (!(v > 0)) { info.className = 'info'; info.textContent = 'Informe o valor pago.'; return; }
    if (!(p > 0)) { info.className = 'info bad'; info.textContent = 'Informe o preço do litro.'; return; }
    const L = v / p, tank = tankCalc();
    let msg = `Litros abastecidos: <b>${N3.format(L)} L</b> (${fmtBRL(v)} ÷ ${fmtBRL(p)})`;
    const after = (editing ? tank.L - f.liters : tank.L) + L;
    if (after > tank.cap * 1.05) msg += `<br><small>Obs.: a estimativa do tanque passaria de ${N0.format(tank.cap)} L — ajuste o consumo base ou os litros iniciais no perfil se acontecer sempre.</small>`;
    info.className = 'info'; info.innerHTML = msg;
  }
  function splitUpdate() {
    const v = parseNum($('#fVal').value), g = parseNum($('#fShareG').value);
    $('#fShareM').value = v > 0 ? numStr(Number.isFinite(g) ? v - g : v / 2) : '';
    if (!$('#fShareG').value && v > 0) $('#fShareG').placeholder = numStr(v / 2);
  }
  ['#fVal', '#fPrice'].forEach(s => $(s).addEventListener('input', update));
  ['#fVal', '#fShareG'].forEach(s => $(s).addEventListener('input', splitUpdate));
  bindSeg($('#fPayer'), v => { $('#fSplit').hidden = v !== 'Ambos'; splitUpdate(); });
  splitUpdate();
  update();

  if (editing && f.photoId) DB.get('photos', f.photoId).then(p => {
    if (p?.blob) { const u = URL.createObjectURL(p.blob); closeSheet.url = u; const img = $('#fPrev'); if (img) { img.src = u; img.hidden = false; } }
  });
  $('#fRmPhoto')?.addEventListener('click', e => { draft.removePhoto = true; draft.blob = null; $('#fPrev').hidden = true; e.target.remove(); });
  async function onPhoto(file) {
    if (!file) return;
    const bmp = await fileToBitmap(file);
    draft.blob = await makeThumb(bmp); draft.removePhoto = false;
    if (closeSheet.url) URL.revokeObjectURL(closeSheet.url);
    closeSheet.url = URL.createObjectURL(draft.blob);
    const img = $('#fPrev'); img.src = closeSheet.url; img.hidden = false;
  }
  $('#fCam').addEventListener('change', e => onPhoto(e.target.files[0]));
  $('#fGal').addEventListener('change', e => onPhoto(e.target.files[0]));
  $('#fOdo').addEventListener('blur', e => { const n = parseKm(e.target.value); if (Number.isFinite(n)) e.target.value = N0.format(n); });

  $('#fSave').addEventListener('click', async () => {
    const v = parseNum($('#fVal').value), p = parseNum($('#fPrice').value);
    if (!(v > 0)) return toast('Informe o valor pago'), $('#fVal').focus();
    if (!(p > 0)) return toast('Informe o preço do litro'), $('#fPrice').focus();
    const odo = parseKm($('#fOdo').value);
    const payerSel = segVal($('#fPayer')) || 'Ambos';
    let shareG = null;
    if (payerSel === 'Ambos' && $('#fShareG').value.trim()) {
      shareG = parseNum($('#fShareG').value);
      if (!(shareG >= 0 && shareG <= v)) return toast('Parte do Gabriel inválida'), $('#fShareG').focus();
      shareG = Math.round(shareG * 100) / 100;
    }
    const rec = {
      id: f?.id || uid(), createdAt: f?.createdAt || Date.now(), updatedAt: Date.now(),
      date: $('#fDate').value || today(), value: Math.round(v * 100) / 100, price: p,
      liters: v / p, payer: payerSel, shareG, full: $('#fFull').checked,
      odo: Number.isFinite(odo) ? odo : null, note: $('#fNote').value.trim(), photoId: f?.photoId || null,
    };
    if (draft.removePhoto && rec.photoId) { await DB.del('photos', rec.photoId); rec.photoId = null; }
    if (draft.blob) {
      if (rec.photoId) await DB.del('photos', rec.photoId);
      rec.photoId = uid(); await DB.put('photos', { id: rec.photoId, blob: draft.blob, at: Date.now() });
    }
    await DB.put('fuels', rec);
    S.fuels = S.fuels.filter(x => x.id !== rec.id).concat(rec);
    S.month = monthKey(rec.date);
    closeSheet(); render();
    toast(`${editing ? 'Abastecimento atualizado' : 'Abastecimento salvo'}: ${N3.format(rec.liters)} L`);
  });
}

/* ================= Exclusão ================= */
async function delTrip(id) {
  const t = S.trips.find(x => x.id === id); if (!t) return;
  if (!confirm(`Excluir o trecho de ${fmtKm(t.kmEnd - t.kmStart)} (${t.driver}, ${fmtDate(t.date)})? Os acertos serão recalculados.`)) return;
  if (t.photoId) await DB.del('photos', t.photoId);
  await DB.del('trips', id); S.trips = S.trips.filter(x => x.id !== id); render(); toast('Trecho excluído');
}
async function delFuel(id) {
  const f = S.fuels.find(x => x.id === id); if (!f) return;
  if (!confirm(`Excluir o abastecimento de ${fmtBRL(f.value)} (${payerText(f)}, ${fmtDate(f.date)})?`)) return;
  if (f.photoId) await DB.del('photos', f.photoId);
  await DB.del('fuels', id); S.fuels = S.fuels.filter(x => x.id !== id); render(); toast('Abastecimento excluído');
}

/* ================= Exportação / Backup ================= */
async function shareOrDownload(blob, name, title) {
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: title || name }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('Arquivo salvo em Downloads');
}
const blobToDataURL = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b); });

async function exportJSON(withPhotos) {
  const data = { app: 'acerto-fiesta', version: 1, exportedAt: new Date().toISOString(), settings: S.settings, modes: S.modes, settlements: S.settlements, trips: S.trips, fuels: S.fuels, photos: [] };
  if (withPhotos) {
    toast('Preparando backup com fotos…');
    for (const p of await DB.all('photos')) data.photos.push({ id: p.id, data: await blobToDataURL(p.blob) });
  }
  await shareOrDownload(new Blob([JSON.stringify(data, null, withPhotos ? 0 : 1)], { type: 'application/json' }), `acerto-fiesta-${withPhotos ? 'backup' : 'dados'}-${today()}.json`, 'Backup Acerto Fiesta');
}
async function importJSON(file) {
  if (!file) return;
  let data;
  try { data = JSON.parse(await file.text()); } catch { return toast('Arquivo JSON inválido'); }
  if (data?.app !== 'acerto-fiesta' || !Array.isArray(data.trips) || !Array.isArray(data.fuels)) return toast('Este arquivo não é um backup do Acerto Fiesta');
  if (!confirm(`Restaurar backup de ${data.exportedAt ? new Date(data.exportedAt).toLocaleString('pt-BR') : '?'}?\n${data.trips.length} trechos, ${data.fuels.length} abastecimentos.\n\nOs dados atuais deste aparelho serão SUBSTITUÍDOS.`)) return;
  const keepPhotos = !(data.photos || []).length; // backup leve: mantém fotos existentes
  for (const s of ['trips', 'fuels']) await DB.clear(s);
  if (!keepPhotos) await DB.clear('photos');
  for (const t of data.trips) await DB.put('trips', t);
  for (const f of data.fuels) await DB.put('fuels', f);
  for (const p of data.photos || []) { try { await DB.put('photos', { id: p.id, blob: await (await fetch(p.data)).blob(), at: Date.now() }); } catch (_) { } }
  if (data.settings) await DB.put('meta', { key: 'settings', value: { ...DEFAULTS, ...data.settings } });
  await DB.put('meta', { key: 'modes', value: data.modes || {} });
  await DB.put('meta', { key: 'settlements', value: Array.isArray(data.settlements) ? data.settlements : [] });
  await loadAll(); $('#carName').textContent = S.settings.carName; render();
  toast('Backup restaurado ✅');
}

function csvCell(v) { const s = String(v ?? ''); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }
async function exportCSV(scope) {
  const inScope = x => scope === 'all' || monthKey(x.date) === S.month;
  const n2 = v => Number.isFinite(v) ? N2.format(v).replace(/\./g, '') : '';
  const n3 = v => Number.isFinite(v) ? N3.format(v).replace(/\./g, '') : '';
  const rows = [['tipo', 'data', 'motorista_ou_pagador', 'km_inicial', 'km_final', 'km_trecho', 'condicao', 'km_por_litro_est', 'litros', 'preco_litro', 'valor_rs', 'gabriel_rs', 'marcia_rs', 'autonomia_painel', 'tanque_cheio', 'obs']];
  const list = [...S.trips.filter(inScope).map(t => ['t', t]), ...S.fuels.filter(inScope).map(f => ['f', f])].sort((a, b) => byDate(a[1], b[1]));
  for (const [k, x] of list) {
    if (k === 't') {
      const r = tripCalc(x);
      const g = x.driver === 'Gabriel' ? r.cost : x.driver === 'Ambos' ? r.cost / 2 : 0;
      const m = x.driver === 'Márcia' ? r.cost : x.driver === 'Ambos' ? r.cost / 2 : 0;
      rows.push(['trecho', fmtDate(x.date), x.driver, x.kmStart, x.kmEnd, r.km, (r.c?.name || '') + (x.ac ? ' + ar' : ''), n2(r.kml), n3(r.L), n3(r.price), n2(r.cost), n2(g), n2(m), x.autonomy ?? '', '', x.note]);
    } else {
      rows.push(['abastecimento', fmtDate(x.date), x.payer, '', x.odo ?? '', '', '', '', n3(x.liters), n3(x.price), n2(x.value), n2(fuelShares(x).Gabriel), n2(fuelShares(x)['Márcia']), '', x.full ? 'sim' : 'não', x.note]);
    }
  }
  if (scope !== 'all') {
    const c = monthCalc(S.month), ow = oweText(ledger());
    rows.push([]);
    rows.push(['resumo', monthLabel(S.month)]);
    rows.push(['total_km', c.totalKm]); rows.push(['total_gasto', n2(c.spent)]); rows.push(['litros_abastecidos', n3(c.liters)]);
    rows.push(['consumo_real_km_l', n2(c.realKmL)]); rows.push(['consumo_estimado_km_l', n2(c.estKmL)]);
    rows.push(['modo_acerto', c.mode === 'real' ? 'consumo real' : 'estimado']);
    for (const n of DRIVERS) rows.push([`${n}`, `km ${n2(c.d[n].km)}`, `consumo ${n2(c.d[n].cost)}`, `pagou ${n2(c.d[n].paid)}`]);
    rows.push(['saldo_acumulado', ow.main]);
  }
  const csv = '\ufeff' + rows.map(r => r.map(csvCell).join(';')).join('\r\n');
  await shareOrDownload(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `acerto-fiesta-${scope === 'all' ? 'completo' : S.month}.csv`, 'Acerto Fiesta CSV');
}

async function shareSummary() {
  const c = monthCalc(S.month), led = ledger(), ow = oweText(led);
  const lines = [
    `🚗 *Acerto Fiesta — ${monthLabel(S.month)}*`,
    `KM total: ${fmtKm(c.totalKm)}`,
    `Gasto total: ${fmtBRL(c.spent)} (${fmtL(c.liters)})`,
    `Consumo real: ${fmtKmL(c.realKmL)} · estimado: ${fmtKmL(c.estKmL)}`,
    '',
    ...DRIVERS.map(n => `• ${n}: ${fmtKm(c.d[n].km)} · consumo ${fmtBRL(c.d[n].cost)} · pagou ${fmtBRL(c.d[n].paid)}`),
    '',
    `💸 *Saldo acumulado: ${ow.main}*`,
    ow.next ? (S.settings.rule === 'meio' ? `Pix de ${fmtBRL(ow.v)} de ${ow.from} para ${ow.to}` : `⛽ ${ow.from} repõe ${fmtBRL(ow.v)} no próximo abastecimento`) : '',
    `(${S.settings.rule === 'meio' ? 'sobra do tanque dividida 50/50' : 'cada um paga o que rodou'})`,
  ];
  const text = lines.join('\n');
  if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener');
}

/* ================= Eventos globais ================= */
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-act],[data-close],[data-edit-trip],[data-del-trip],[data-edit-fuel],[data-del-fuel],[data-photo],[data-hist],[data-cdel],[data-del-pix]');
  if (!el) return;
  if ('close' in el.dataset) return closeSheet();
  if (el.dataset.editTrip) return openTrip(S.trips.find(x => x.id === el.dataset.editTrip));
  if (el.dataset.delTrip) return delTrip(el.dataset.delTrip);
  if (el.dataset.editFuel) return openFuel(S.fuels.find(x => x.id === el.dataset.editFuel));
  if (el.dataset.delFuel) return delFuel(el.dataset.delFuel);
  if (el.dataset.delPix) {
    const p = S.settlements.find(x => x.id === el.dataset.delPix);
    if (!p || !confirm(`Excluir o Pix de ${fmtBRL(p.value)} (${p.from} → ${p.to})?`)) return;
    S.settlements = S.settlements.filter(x => x.id !== p.id); await saveSettlements(); render(); return toast('Pix excluído');
  }
  if (el.dataset.hist) { histAll = el.dataset.hist === 'all'; return renderHist(); }
  if (el.dataset.photo) { const v = $('#viewer'); $('img', v).src = el.src; v.hidden = false; return; }
  if (el.dataset.cdel) {
    const st = S.settings;
    if (st.conditions.length <= 1) return toast('Mantenha ao menos uma condição');
    const used = S.trips.filter(t => t.cond === el.dataset.cdel).length;
    if (!confirm(used ? `${used} trecho(s) usam esta condição e passarão a usar "${st.conditions.find(c => c.id !== el.dataset.cdel).name}". Remover?` : 'Remover esta condição?')) return;
    st.conditions = st.conditions.filter(c => c.id !== el.dataset.cdel);
    await saveSettings(); return renderPerfil();
  }
  switch (el.dataset.act) {
    case 'trip': return openTrip(null, false);
    case 'fuel': return openFuel(null);
    case 'share-summary': return shareSummary();
    case 'pix': {
      const ow = oweText(ledger()); if (!ow.next) return;
      const raw = prompt(`Valor do Pix de ${ow.from} para ${ow.to} (R$):`, numStr(ow.v));
      if (raw == null) return;
      const v = parseNum(raw);
      if (!(v > 0)) return toast('Valor inválido');
      S.settlements.push({ id: uid(), createdAt: Date.now(), date: today(), from: ow.from, to: ow.to, value: Math.round(v * 100) / 100, note: '' });
      await saveSettlements(); render(); return toast(`Pix de ${fmtBRL(v)} registrado`);
    }
    case 'csv-month': return exportCSV('month');
    case 'csv-all': return exportCSV('all');
    case 'json-full': return exportJSON(true);
    case 'json-light': return exportJSON(false);
    case 'cond-add':
      S.settings.conditions.push({ id: uid(), name: 'Nova condição', mult: 1, ac: 0.92 });
      await saveSettings(); return renderPerfil();
    case 'ocr-warm': {
      const st = $('#warmStatus'); el.disabled = true;
      ocrProgress = m => { if (m.progress != null) st.innerHTML = `${esc(m.status)} <progress value="${m.progress}" max="1"></progress>`; };
      try { st.textContent = 'Baixando OCR…'; await getWorker(); st.textContent = '✅ OCR pronto para uso offline.'; }
      catch (err) { st.textContent = '❌ ' + err.message; el.disabled = false; }
      finally { ocrProgress = null; }
      return;
    }
    case 'install':
      if (installEvt) { installEvt.prompt(); await installEvt.userChoice; installEvt = null; renderPerfil(); }
      return;
    case 'wipe':
      if (!confirm('Apagar TODOS os trechos, abastecimentos e fotos deste aparelho? Isso não pode ser desfeito (faça um backup antes).')) return;
      for (const s of ['trips', 'fuels', 'photos', 'meta']) await DB.clear(s);
      await loadAll(); render(); return toast('Dados apagados');
  }
});
$('#viewer').addEventListener('click', () => { $('#viewer').hidden = true; });
$$('.bottomnav [data-view]').forEach(b => b.addEventListener('click', () => setView(b.dataset.view)));
$('#navCam').addEventListener('click', () => openTrip(null, true));
$('#navFuel').addEventListener('click', () => openFuel(null));
$('#mPrev').addEventListener('click', () => { S.month = shiftMonth(S.month, -1); render(); });
$('#mNext').addEventListener('click', () => { S.month = shiftMonth(S.month, 1); render(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (!$('#viewer').hidden) $('#viewer').hidden = true; else if (!$('#sheet').hidden) closeSheet(); } });
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (S.view === 'perfil') renderPerfil(); });

/* ================= Boot ================= */
(async function boot() {
  try {
    await DB.open();
    await loadAll();
    $('#carName').textContent = S.settings.carName;
    render();
    navigator.storage?.persist?.();
  } catch (err) {
    console.error(err);
    $('#view-dash').innerHTML = `<div class="empty">Não foi possível abrir o banco local (IndexedDB).<br>${esc(err.message)}</div>`;
  }
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    // Atualização automática: quando uma versão nova é instalada, recarrega uma vez.
    const hadController = !!navigator.serviceWorker.controller;
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloading) return;
      reloading = true;
      if ($('#sheet').hidden) location.reload(); else toast('Nova versão instalada — reabra o app para usar', 4000);
    });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
      reg.update().catch(() => {});
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
    }).catch(err => console.warn('SW', err));
  }
})();
