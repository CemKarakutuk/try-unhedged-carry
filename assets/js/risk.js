/* TRY ve gelişmekte olan piyasalar: carry riski
 * Veri: data/em_carry.json (scripts/update_em.py). Her para birimi ve fonlama dövizi için değerleme
 * günlerinde birikim endeksi (idx), EUR başına kur (fx) ve o gün geçerli gecelik faiz (rates, % yıllık).
 *
 *   CVR_t = (hedef faiz_t − fonlama faizi_t − marj) / σ_63(t)
 *   σ_w(t) = son w işlem gününün çapraz kur (hedef / fonlama) günlük log değişimlerinin std'si · √252
 *   Breakeven: n günlük pozisyonda R = S0/S1 · gC − gF' < 0  ⇔  S1/S0 − 1 > gC/gF' − 1 (breakeven değer kaybı)
 */
(() => {
  "use strict";
  const params = new URLSearchParams(location.search);
  const safeGet = (k) => { try { return localStorage.getItem(k); } catch (_) { return null; } };
  const safeSet = (k, v) => { try { localStorage.setItem(k, v); } catch (_) { /* gizli mod */ } };
  let LANG = (params.get("lang") || safeGet("tlref-lang") || "tr") === "en" ? "en" : "tr";
  const isEN = () => LANG === "en";
  const L = (tr, en) => (isEN() ? en : tr);
  const $ = (id) => document.getElementById(id);
  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  const MONTHS_TR = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
  const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const nf = (x, d = 0) => (x == null || !isFinite(x)) ? "–"
    : x.toLocaleString(isEN() ? "en-US" : "tr-TR", { minimumFractionDigits: d, maximumFractionDigits: d });
  const pct = (x, d = 1) => (x == null || !isFinite(x)) ? "–"
    : isEN() ? (x < 0 ? "−" : "") + nf(Math.abs(x * 100), d) + "%" : (x < 0 ? "−%" : "%") + nf(Math.abs(x * 100), d);
  const ppt = (x, d = 1) => (x == null || !isFinite(x)) ? "–" : (x < 0 ? "−" : "") + nf(Math.abs(x), d) + L(" puan", " pp");
  const num = (x, d = 2) => (x == null || !isFinite(x)) ? "–" : (x < 0 ? "−" : "") + nf(Math.abs(x), d);
  const fdate = (s) => !s ? "–" : isEN()
    ? +s.slice(8, 10) + " " + MONTHS_EN[+s.slice(5, 7) - 1] + " " + s.slice(0, 4)
    : s.slice(8, 10) + "." + s.slice(5, 7) + "." + s.slice(0, 4);
  const esc = (s) => String(s).replace(/[&<>"]/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m]));
  const dayDiff = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
  const addDays = (s, n) => new Date(Date.parse(s) + n * 864e5).toISOString().slice(0, 10);
  const cls = (x) => (x == null || !isFinite(x) ? "" : x < 0 ? "neg" : x > 0 ? "pos" : "");

  // Renk ve sıra EM sayfasıyla aynı: önce TRY, sonra alfabetik.
  const COLOR = { TRY: "#2474b0", BRL: "#1b9e4b", COP: "#00a0a0", CZK: "#7f7f7f", HUF: "#8c5a2b", IDR: "#7a8b00", INR: "#c2185b",
    MXN: "#6a3fb5", PLN: "#d62728", ZAR: "#ef8a00" };
  const FLAG_SVG = {
    BRL: '<rect width="30" height="20" fill="#009c3b"/><path d="M15 2.5 27.5 10 15 17.5 2.5 10z" fill="#ffdf00"/><circle cx="15" cy="10" r="4.6" fill="#002776"/>',
    COP: '<rect width="30" height="10" fill="#fcd116"/><rect y="10" width="30" height="5" fill="#003893"/><rect y="15" width="30" height="5" fill="#ce1126"/>',
    CZK: '<rect width="30" height="10" fill="#fff"/><rect y="10" width="30" height="10" fill="#d7141a"/><path d="M0 0 15 10 0 20z" fill="#11457e"/>',
    HUF: '<rect width="30" height="6.67" fill="#cd2a3e"/><rect y="6.67" width="30" height="6.67" fill="#fff"/><rect y="13.33" width="30" height="6.67" fill="#436f4d"/>',
    IDR: '<rect width="30" height="10" fill="#ce1126"/><rect y="10" width="30" height="10" fill="#fff"/>',
    INR: '<rect width="30" height="6.67" fill="#ff9933"/><rect y="6.67" width="30" height="6.67" fill="#fff"/><rect y="13.33" width="30" height="6.67" fill="#138808"/><circle cx="15" cy="10" r="2.5" fill="none" stroke="#000080" stroke-width=".9"/>',
    MXN: '<rect width="10" height="20" fill="#006847"/><rect x="10" width="10" height="20" fill="#fff"/><rect x="20" width="10" height="20" fill="#ce1126"/><circle cx="15" cy="10" r="2" fill="#8c6a2b"/>',
    PLN: '<rect width="30" height="10" fill="#fff"/><rect y="10" width="30" height="10" fill="#dc143c"/>',
    TRY: '<rect width="30" height="20" fill="#e30a17"/><circle cx="11" cy="10" r="5" fill="#fff"/><circle cx="12.25" cy="10" r="4" fill="#e30a17"/>' +
      '<path d="M15.2 10 16.83 9.44 16.86 7.72 17.89 9.1 19.54 8.59 18.55 10 19.54 11.41 17.89 10.9 16.86 12.28 16.83 10.56z" fill="#fff"/>',
    ZAR: '<rect width="30" height="10" fill="#e03c31"/><rect y="10" width="30" height="10" fill="#001489"/>' +
      '<path d="M0 0 13 10 0 20M13 10H30" stroke="#fff" stroke-width="6.6" fill="none"/><path d="M0 0 13 10 0 20M13 10H30" stroke="#007749" stroke-width="4" fill="none"/>' +
      '<path d="M0 2.6 9.6 10 0 17.4z" fill="#ffb612"/><path d="M0 4.4 7.3 10 0 15.6z" fill="#000"/>',
  };
  const flag = (c) => FLAG_SVG[c] ? `<svg class="flag" viewBox="0 0 30 20" aria-hidden="true">${FLAG_SVG[c]}</svg>` : "";
  const FUND = ["USD", "EUR", "GBP", "JPY"];
  // İlk açılışta bütün para birimleri seçili (ısı haritası tam görünsün)
  const CVR_WIN = 63, ANN = Math.sqrt(252);

  const S = { d: null, N: 0, range: null, cache: {}, syncing: false };
  const sel = (id) => document.querySelector(`#${id} [aria-checked=true]`).dataset.c;
  const has = (c) => S.d.cur[c] && S.d.cur[c].idx.some((v) => v != null);
  const allCurs = () => Object.keys(COLOR).filter(has);
  const chosen = () => allCurs().filter((c) => { const b = $("ck_" + c); return b && b.checked; });
  const cfg = () => ({
    f: sel("fSeg"), m: (parseFloat($("margin").value) || 0) / 100,          // marj, yüzde puan
    win: parseInt(sel("winSeg"), 10) || 63,
    days: Math.max(1, Math.min(2500, Math.round(parseFloat($("days").value) || 365))),
    curs: chosen(),
  });
  const fullRange = () => [S.d.dates[0], S.d.dates[S.N - 1]];
  const range = () => S.range || fullRange();

  // ── Hesap ─────────────────────────────────────────────────────────────
  /* Hedef c, fonlama f: çapraz kur (f başına c) ve günlük log değişimi */
  function pair(c, f) {
    const key = `p|${c}|${f}`;
    if (S.cache[key]) return S.cache[key];
    const C = S.d.cur[c], F = S.d.funding[f], N = S.N;
    const s = new Array(N).fill(null), lr = new Array(N).fill(null);
    for (let i = 0; i < N; i++) if (C.fx[i] != null && F.fx[i] != null) s[i] = C.fx[i] / F.fx[i];
    for (let i = 1; i < N; i++) if (s[i] != null && s[i - 1] != null) lr[i] = Math.log(s[i] / s[i - 1]);
    return (S.cache[key] = { C, F, s, lr });
  }
  /* Kayan pencere yıllık volatilite: son w değerleme günü (en az %90'ı dolu) */
  function vol(c, f, w) {
    const key = `v|${c}|${f}|${w}`;
    if (S.cache[key]) return S.cache[key];
    const lr = pair(c, f).lr, N = S.N, out = new Array(N).fill(null);
    let n = 0, sum = 0, sq = 0;
    for (let i = 0; i < N; i++) {
      const x = lr[i];
      if (x != null) { n++; sum += x; sq += x * x; }
      if (i >= w) { const y = lr[i - w]; if (y != null) { n--; sum -= y; sq -= y * y; } }
      if (i >= w - 1 && n > 1 && n >= Math.ceil(w * 0.9)) out[i] = Math.sqrt(Math.max((sq - sum * sum / n) / (n - 1), 0)) * ANN;
    }
    return (S.cache[key] = out);
  }
  /* CVR ve bileşenleri, her değerleme günü için */
  function cvr(c, f, m) {
    const key = `c|${c}|${f}|${m}`;
    if (S.cache[key]) return S.cache[key];
    const P = pair(c, f), v = vol(c, f, CVR_WIN), out = new Array(S.N).fill(null);
    const rc = P.C.rates, rf = P.F.rates;
    if (rc && rf) for (let i = 0; i < S.N; i++) {
      if (rc[i] == null || rf[i] == null || v[i] == null || v[i] <= 0) continue;
      const carry = rc[i] - rf[i] - m;                                      // yüzde puan
      out[i] = { y: carry / (v[i] * 100), carry, vol: v[i], rc: rc[i], rf: rf[i], pol: P.C.pol[i] === "1" };
    }
    return (S.cache[key] = out);
  }
  /* n günlük pozisyonlar: breakeven ve gerçekleşen kur değişimi (açılış günü [lo, hi]) */
  function breakeven(c, f, m, n, lo, hi) {
    const P = pair(c, f), D = S.d.dates, C = P.C, F = P.F, rows = [];
    let j = 1;
    for (let i = 0; i < S.N - 1; i++) {
      if (D[i] < lo || D[i] > hi) continue;
      const target = addDays(D[i], n);
      j = Math.max(j, i + 1);
      while (j < S.N && D[j] < target) j++;
      if (j >= S.N) break;
      if ([P.s[i], P.s[j], C.idx[i], C.idx[j], F.idx[i], F.idx[j]].some((v) => v == null)) continue;
      const gc = C.idx[j] / C.idx[i], gf = F.idx[j] / F.idx[i] + m / 100 * dayDiff(D[i], D[j]) / F.basis;
      rows.push({ i, j, be: gc / gf - 1, dep: P.s[j] / P.s[i] - 1 });
    }
    return rows;
  }
  const median = (v) => { if (!v.length) return null; const s = [...v].sort((a, b) => a - b), k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };

  // ── Grafikler ─────────────────────────────────────────────────────────
  function registerLocale() {
    Plotly.register({ moduleType: "locale", name: "tr", dictionary: {}, format: {
      days: ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"],
      shortDays: ["Paz", "Pzt", "Sal", "Çar", "Per", "Cum", "Cmt"],
      months: ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"],
      shortMonths: MONTHS_TR, date: "%d.%m.%Y", decimal: ",", thousands: ".",
    } });
  }
  const plotConfig = () => ({ responsive: true, displaylogo: false, locale: isEN() ? "en" : "tr", displayModeBar: window.innerWidth >= 700 ? "hover" : false,
    modeBarButtonsToRemove: ["lasso2d", "select2d", "autoScale2d", "zoomIn2d", "zoomOut2d"] });
  const narrow = () => window.innerWidth < 700;
  function baseLayout(ytitle) {
    const ink = css("--ink"), rule = css("--rule");
    return {
      paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "rgba(0,0,0,0)",
      font: { family: css("--sans") || "IBM Plex Sans, sans-serif", color: ink, size: 12.5 },
      margin: { l: 58, r: 18, t: narrow() ? 50 : 40, b: narrow() ? 64 : 44 }, hovermode: "x unified", dragmode: "zoom",
      hoverlabel: { bgcolor: "#ffffff", bordercolor: rule, font: { color: ink, size: 12.5 } },
      legend: narrow() ? { orientation: "h", x: 0, y: -0.12, yanchor: "top" } : { orientation: "h", x: 1, xanchor: "right", y: 1.02, yanchor: "bottom" },
      xaxis: { type: "date", showgrid: true, gridcolor: css("--grid"), griddash: "dot", linecolor: css("--ink-2"), tickcolor: rule,
        hoverformat: L("%d.%m.%Y", "%d %b %Y") },
      yaxis: { fixedrange: true, showgrid: true, gridcolor: css("--grid"), griddash: "dot", zerolinecolor: ink, zerolinewidth: 1.2,
        title: { text: ytitle, font: { color: css("--muted"), size: 12 } } },
    };
  }
  /* Değeri olan noktalar düz, politika faizli noktalar kesikli (birleşim noktasında değen iki iz) */
  function splitTraces(c, ys, pols, hov, name) {
    const D = S.d.dates, mx = [], my = [], px = [], py = [];
    let prev = null;
    for (let i = 0; i < S.N; i++) {
      const y = ys[i], p = !!pols[i];
      if (y == null) { mx.push(D[i]); my.push(null); px.push(D[i]); py.push(null); prev = null; continue; }
      const join = prev !== null && prev !== p;
      mx.push(D[i]); my.push(!p || join ? y : null);
      px.push(D[i]); py.push(p || join ? y : null);
      prev = p;
    }
    const width = c === "TRY" ? 2.4 : 1.6, out = [];
    if (my.some((v) => v != null)) out.push({ x: mx, y: my, name, legendgroup: c, type: "scatter", mode: "lines", line: { color: COLOR[c], width }, connectgaps: false, hovertemplate: hov });
    if (py.some((v) => v != null)) out.push({ x: px, y: py, name: `${name} (${L("politika faizi", "policy rate")})`, legendgroup: c, type: "scatter", mode: "lines",
      line: { color: COLOR[c], width, dash: "dash" }, connectgaps: false, hovertemplate: hov });
    return out;
  }
  function yRange(traces, lo, hi, zero) {
    let mn = zero ? 0 : Infinity, mx = zero ? 0 : -Infinity;
    for (const t of traces) t.x.forEach((d, i) => { const v = t.y[i]; if (v != null && d >= lo && d <= hi) { if (v < mn) mn = v; if (v > mx) mx = v; } });
    if (!isFinite(mn)) return [-1, 1];
    const pad = Math.max((mx - mn) * 0.08, 0.05);
    return [mn - pad, mx + pad];
  }
  function msg(gd, text) {
    if (gd.data) {                      // çizili grafik silinmez, boş çizilip ortasına mesaj yazılır
      Plotly.react(gd, [], { paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "rgba(0,0,0,0)", xaxis: { visible: false }, yaxis: { visible: false },
        annotations: [{ text, showarrow: false, xref: "paper", yref: "paper", x: 0.5, y: 0.5, font: { color: css("--muted"), size: 14 } }] },
        plotConfig());
      gd.__traces = null;
      return;
    }
    gd.innerHTML = `<p class="chart-msg">${text}</p>`;
  }

  function renderCvrChart() {
    const k = cfg(), gd = $("cvrChart"), [lo, hi] = range();
    const mTxt = k.m ? L(`, marj +${nf(k.m * 100)} bps`, `, margin +${nf(k.m * 100)} bps`) : "";
    $("cvrTitle").textContent = L(`Carry-to-volatility: ${k.f} fonlama${mTxt}`, `Carry-to-volatility: ${k.f} funding${mTxt}`);
    if (!S.hasRates) return msg(gd, L("Günlük faiz verisi bir sonraki EM veri güncellemesinde gelecek.", "Daily rate data will arrive with the next EM data update."));
    if (!k.curs.length) return msg(gd, L("En az bir para birimi seçin.", "Select at least one currency."));
    const traces = [];
    for (const c of k.curs) {
      const v = cvr(c, k.f, k.m);
      const hov = `${c}: %{y:.2f} <span style="color:#6b7682">(${L("faiz farkı", "carry")} %{customdata[0]}, ${L("63 günlük vol.", "63-day vol")} %{customdata[1]}, ${L("63 günlük kur değişimi", "63-day FX change")} %{customdata[2]})</span><extra></extra>`;
      const ts = splitTraces(c, v.map((p) => (p ? p.y : null)), v.map((p) => p && p.pol), hov, c);
      const sx = pair(c, k.f).s;                       // 63 günlük kur değişimi (pozitif = hedef para birimi değer kaybetti)
      const cd = v.map((p, i) => (p ? [ppt(p.carry, 2), pct(p.vol, 1),
        pct(i >= CVR_WIN && sx[i] != null && sx[i - CVR_WIN] != null ? sx[i] / sx[i - CVR_WIN] - 1 : null, 1)] : null));
      ts.forEach((t) => { t.customdata = cd; });
      traces.push(...ts);
    }
    if (gd.querySelector(".chart-msg")) gd.innerHTML = "";
    const layout = baseLayout(L("Faiz farkı / yıllık kur volatilitesi", "Rate differential / annualised FX volatility"));
    layout.xaxis.range = [lo, hi];
    layout.yaxis.range = yRange(traces, lo, hi, true); layout.yaxis.autorange = false;
    layout.shapes = [{ type: "line", xref: "paper", x0: 0, x1: 1, y0: 1, y1: 1, line: { color: css("--muted"), width: 1, dash: "dot" } }];
    gd.__traces = traces; gd.__zero = true;
    Plotly.react(gd, traces, layout, plotConfig());
    bind(gd);
  }
  function renderVolChart() {
    const k = cfg(), gd = $("volChart"), [lo, hi] = range();
    const wTxt = { 21: L("1 ay", "1 month"), 63: L("3 ay", "3 months"), 252: L("1 yıl", "1 year") }[k.win];
    $("volTitle").textContent = L(`Kur volatilitesi: ${k.f} karşısında, ${wTxt}`, `FX volatility against ${k.f}, ${wTxt}`);
    if (!k.curs.length) return msg(gd, L("En az bir para birimi seçin.", "Select at least one currency."));
    const traces = [];
    for (const c of k.curs) {
      const v = vol(c, k.f, k.win).map((x) => (x == null ? null : x * 100));
      traces.push(...splitTraces(c, v, [], `${c}: %{y:.1f}%<extra></extra>`, c));
    }
    if (gd.querySelector(".chart-msg")) gd.innerHTML = "";
    const layout = baseLayout(L("Yıllıklandırılmış volatilite (%)", "Annualised volatility (%)"));
    layout.xaxis.range = [lo, hi];
    layout.yaxis.range = yRange(traces, lo, hi, true); layout.yaxis.autorange = false;
    gd.__traces = traces; gd.__zero = true;
    Plotly.react(gd, traces, layout, plotConfig());
    bind(gd);
  }
  /* Bir grafikte yakınlaştırma: tarih aralığı bütün sayfada değişir */
  function bind(gd) {
    if (gd.__bound) return;
    gd.__bound = true;
    gd.on("plotly_relayout", (ev) => {
      if (S.syncing || !ev) return;
      if (ev["xaxis.autorange"]) S.range = null;
      else {
        const a = ev["xaxis.range[0]"] != null ? ev["xaxis.range[0]"] : ev["xaxis.range"] && ev["xaxis.range"][0];
        const b = ev["xaxis.range[1]"] != null ? ev["xaxis.range[1]"] : ev["xaxis.range"] && ev["xaxis.range"][1];
        if (a == null || b == null) return;
        S.range = [String(a).slice(0, 10), String(b).slice(0, 10)];
      }
      applyRange();
    });
  }
  async function applyRange() {
    const [lo, hi] = range();
    S.syncing = true;
    try {
      for (const gd of [$("cvrChart"), $("volChart")]) {
        if (!gd.layout || !gd.__traces) continue;
        await Plotly.relayout(gd, { "xaxis.range": [lo, hi], "xaxis.autorange": false, "yaxis.range": yRange(gd.__traces, lo, hi, gd.__zero), "yaxis.autorange": false });
      }
    } finally { S.syncing = false; }
    syncInputs(); renderTables();
  }
  function syncInputs() {
    const [lo0, hi0] = fullRange(), [lo, hi] = range();
    for (const x of [$("dFrom"), $("dTo")]) { x.min = lo0; x.max = hi0; }
    $("dFrom").value = lo < lo0 ? lo0 : lo;
    $("dTo").value = hi > hi0 ? hi0 : hi;
  }

  // ── Isı haritası ──────────────────────────────────────────────────────
  function lastIdx(date) {
    const D = S.d.dates;
    let i = S.N - 1;
    while (i > 0 && D[i] > date) i--;
    return i;
  }
  function renderHeat() {
    const gd = $("heat"), k = cfg();
    if (!S.hasRates) return msg(gd, L("Günlük faiz verisi bir sonraki EM veri güncellemesinde gelecek.", "Daily rate data will arrive with the next EM data update."));
    // sütunlar: yukarıda seçili para birimleri (TRY başta); satırlar: dört fonlama dövizi
    const curs = chosen(), i = +$("hmSlider").value, D = S.d.dates;
    if (!curs.length) {                 // grafik silinmez (Plotly'nin bekleyen kenar boşluğu hesabı hata vermesin), boş çizilir
      Plotly.react(gd, [], { paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "rgba(0,0,0,0)", xaxis: { visible: false }, yaxis: { visible: false },
        annotations: [{ text: L("Isı haritası için en az bir para birimi seçin.", "Select at least one currency for the heatmap."),
          showarrow: false, xref: "paper", yref: "paper", x: 0.5, y: 0.5, font: { color: css("--muted"), size: 14 } }] },
        Object.assign(plotConfig(), { displayModeBar: false }));
      return;
    }
    $("hmLabel").textContent = fdate(D[i]);
    const z = [], text = [], cd = [];
    let lim = 0.5;
    // Kur değişimi (pozitif = hedef para birimi fonlama dövizine karşı değer kaybetti): o işlem günü ve 63 günlük pencere boyunca.
    // Düşük volatilitenin yatay kurdan mı, düzenli değer kaybından mı geldiğini gösterir.
    const fxChg = (c, f) => {
      const s = pair(c, f).s, j = i - CVR_WIN;
      const d1 = i > 0 && s[i] != null && s[i - 1] != null ? s[i] / s[i - 1] - 1 : null;
      const w = j >= 0 && s[i] != null && s[j] != null ? s[i] / s[j] - 1 : null;
      const wa = w == null ? null : Math.pow(1 + w, 365 / Math.max(1, dayDiff(D[j], D[i]))) - 1;
      return [pct(d1, 2), pct(w, 1), pct(wa, 1)];
    };
    for (const f of FUND) {
      const zr = [], tr = [], cr = [];
      for (const c of curs) {
        const p = cvr(c, f, k.m)[i];
        zr.push(p ? p.y : null);
        tr.push(p ? num(p.y) + (p.pol ? "*" : "") : "");
        cr.push(p ? [ppt(p.carry, 2), pct(p.vol, 1), num(p.rc, 2), num(p.rf, 2), p.pol ? L(" · politika faizi", " · policy rate") : "", ...fxChg(c, f)]
          : ["–", "–", "–", "–", "", "–", "–", "–"]);
        if (p && Math.abs(p.y) > lim) lim = Math.abs(p.y);
      }
      z.push(zr); text.push(tr); cd.push(cr);
    }
    lim = Math.min(lim, 1.5);            // TRY gibi uç değerler ölçeği sıkıştırmasın; değer hücrede yazılı
    if (gd.querySelector(".chart-msg")) gd.innerHTML = "";
    const ink = css("--ink");
    const trace = {
      type: "heatmap", x: curs, y: FUND, z, text, customdata: cd, texttemplate: "%{text}", textfont: { size: narrow() ? 11 : 13, color: ink },
      colorscale: [[0, css("--loss")], [0.5, "#f7f7f7"], [1, css("--gain")]], zmid: 0, zmin: -lim, zmax: lim, xgap: 3, ygap: 3,
      hovertemplate: `<b>%{x} / %{y}</b><br>CVR: %{z:.2f}%{customdata[4]}<br>${L("Faiz farkı (marj sonrası)", "Rate differential (after margin)")}: %{customdata[0]}` +
        `<br>%{x} ${L("faizi", "rate")}: %{customdata[2]} · %{y} ${L("faizi", "rate")}: %{customdata[3]}<br>${L("63 günlük kur volatilitesi", "63-day FX volatility")}: %{customdata[1]}` +
        `<br>${L("Kur değişimi: günlük", "FX change: daily")} %{customdata[5]} · ${L("63 günlük", "63-day")} %{customdata[6]} (${L("yıllık", "annualised")} %{customdata[7]})<extra></extra>`,
      colorbar: { title: { text: "CVR", side: "right" }, thickness: 12, len: 0.9 },
    };
    const layout = {
      paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "rgba(0,0,0,0)",
      font: { family: css("--sans") || "IBM Plex Sans, sans-serif", color: ink, size: 12.5 },
      margin: { l: 48, r: 10, t: 34, b: 30 }, xaxis: { side: "top", fixedrange: true }, yaxis: { autorange: "reversed", fixedrange: true },
      hoverlabel: { bgcolor: "#ffffff", bordercolor: css("--rule"), font: { color: ink, size: 12.5 } },
    };
    Plotly.react(gd, [trace], layout, Object.assign(plotConfig(), { displayModeBar: false }));
    if (!gd.__heatBound) {
      gd.__heatBound = true;
      gd.on("plotly_click", (ev) => {
        const p = ev && ev.points && ev.points[0];
        if (!p) return;
        for (const b of $("fSeg").querySelectorAll("button")) b.setAttribute("aria-checked", String(b.dataset.c === p.y));
        const ck = $("ck_" + p.x);
        if (ck) ck.checked = true;
        renderAll();
        $("cvr").scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
    const mTxt = k.m ? L(` · marj +${nf(k.m * 100)} bps`, ` · margin +${nf(k.m * 100)} bps`) : "";
    $("heatNote").textContent = L(`${fdate(D[i])} itibarıyla${mTxt}.`, `As of ${fdate(D[i])}${mTxt}.`);
  }

  /* Oynat: yaklaşık 12 saniyede baştan sona, haftalık adımlarla */
  function startPlay() {
    const sl = $("hmSlider");
    if (+sl.value >= +sl.max) sl.value = sl.min;
    const step = Math.max(1, Math.round((+sl.max - +sl.min) / 400));
    S.play = setInterval(() => {
      const v = Math.min(+sl.max, +sl.value + step);
      sl.value = v; $("hmDate").value = S.d.dates[v]; renderHeat();
      if (v >= +sl.max) stopPlay();
    }, 30);
    $("hmPlay").innerHTML = '<span data-lang="tr">❚❚ Durdur</span><span data-lang="en">❚❚ Pause</span>';
  }
  function stopPlay() {
    if (!S.play) return;
    clearInterval(S.play); S.play = null;
    $("hmPlay").innerHTML = '<span data-lang="tr">▶ Oynat</span><span data-lang="en">▶ Play</span>';
  }

  // ── Tablolar ──────────────────────────────────────────────────────────
  function renderTables() {
    const k = cfg(), D = S.d.dates, [lo, hi] = range();
    const sw = (c) => `<span class="swatch" style="background:${COLOR[c]}"></span> ${flag(c)}${c}`;
    // Breakeven değer kaybı
    let h = `<thead><tr><th>${L("Para birimi", "Currency")}</th><th>${L("Pozisyon", "Positions")}</th><th>${L("Medyan breakeven", "Median breakeven")}</th>` +
      `<th>${L("Medyan kur değişimi", "Median FX change")}</th><th>${L("Breakeven'ı aşan", "Breakeven exceeded")}</th><th>${L("En büyük aşım", "Largest excess")}</th></tr></thead><tbody>`;
    // Kısa vadelerde değerler küçük: iki, %0,1'in altında üç ondalık
    const dpx = (x) => (x != null && Math.abs(x * 100) < 0.1 ? 3 : 2);
    let o0 = null, o1 = null;           // tabloya giren pozisyonların gerçek açılış aralığı (vadesi dolmuş olanlar)
    for (const c of k.curs) {
      const rows = breakeven(c, k.f, k.m, k.days, lo, hi);
      if (!rows.length) continue;
      if (o0 == null || rows[0].i < o0) o0 = rows[0].i;
      if (o1 == null || rows[rows.length - 1].i > o1) o1 = rows[rows.length - 1].i;
      const over = rows.filter((r) => r.dep > r.be);
      let big = null;
      for (const r of rows) if (!big || r.dep - r.be > big.dep - big.be) big = r;
      const ex = big.dep - big.be;
      h += `<tr><td>${sw(c)}</td><td>${nf(rows.length)}</td><td>${(() => { const v = median(rows.map((r) => r.be)); return pct(v, dpx(v)); })()}</td><td>${(() => { const v = median(rows.map((r) => r.dep)); return pct(v, dpx(v)); })()}</td>` +
        `<td class="${over.length / rows.length > 0.5 ? "neg" : ""}">${pct(over.length / rows.length, 0)}</td>` +
        `<td>${ex > 0 ? `<span class="neg">${ppt(ex * 100, dpx(ex))}</span> <span class="note">${fdate(D[big.i])} ${L("açılış", "open")}</span>` : "–"}</td></tr>`;
    }
    $("beTable").innerHTML = h + "</tbody>";
    const a = o0 == null ? lo : D[o0], b = o1 == null ? hi : D[o1];
    $("beNote").textContent = L(
      `${fdate(a)} – ${fdate(b)} arasında açılan ${nf(k.days)} günlük pozisyonlar. Breakeven, faiz kazancını silen kur değer kaybıdır: gC / gF − 1. Breakeven'ı aşan pozisyon zararla kapanır.`,
      `${nf(k.days)}-day positions opened ${fdate(a)} – ${fdate(b)}. The breakeven is the depreciation that wipes out the interest gain: gC / gF − 1. A position beyond it closes at a loss.`);
  }

  // ── Arayüz ────────────────────────────────────────────────────────────
  function renderAll() { renderHeat(); renderCvrChart(); renderVolChart(); syncInputs(); renderTables(); }
  function buildChecks() {
    $("curChecks").innerHTML = allCurs().map((c) =>
      `<label><input type="checkbox" id="ck_${c}" checked> <span class="swatch" style="background:${COLOR[c]}"></span>${flag(c)}${c}</label>`).join("");
    for (const c of allCurs()) $("ck_" + c).addEventListener("change", renderAll);
  }
  function segInit(id) {
    $(id).addEventListener("click", (ev) => {
      const b = ev.target.closest("button[role=radio]");
      if (!b) return;
      for (const x of $(id).querySelectorAll("button")) x.setAttribute("aria-checked", String(x === b));
      renderAll();
    });
  }
  function applyLanguage() {
    document.documentElement.lang = LANG;
    $("langBtn").textContent = isEN() ? "Türkçe" : "English";
    if (!S.d) return;
    const m = S.d.meta;
    $("metaLine").textContent = L(`Değerleme günleri: ${fdate(m.start)} – ${fdate(m.end)} · Kurlar: ${m.fx_tr}`, `Valuation days: ${fdate(m.start)} – ${fdate(m.end)} · FX: ${m.fx_en}`);
    renderAll();
  }
  function applyDates() {
    const [lo0, hi0] = fullRange();
    let a = $("dFrom").value || lo0, b = $("dTo").value || hi0;
    if (a > b) [a, b] = [b, a];
    S.range = a <= lo0 && b >= hi0 ? null : [a, b];
    applyRange();
  }

  async function init() {
    registerLocale();
    $("langBtn").addEventListener("click", () => { LANG = isEN() ? "tr" : "en"; safeSet("tlref-lang", LANG); applyLanguage(); });
    segInit("fSeg"); segInit("winSeg");
    $("margin").addEventListener("change", renderAll);
    // Isı haritası tarihi: tarih kutusu, kaydırıcı ve "Oynat" aynı değerleme günü indeksini paylaşır
    $("hmDate").addEventListener("change", () => { $("hmSlider").value = lastIdx($("hmDate").value || S.d.dates[S.N - 1]); renderHeat(); });
    let raf = 0;
    $("hmSlider").addEventListener("input", () => {
      stopPlay();
      if (raf) return;
      raf = requestAnimationFrame(() => { raf = 0; $("hmDate").value = S.d.dates[+$("hmSlider").value]; renderHeat(); });
    });
    $("hmPlay").addEventListener("click", () => (S.play ? stopPlay() : startPlay()));
    for (const id of ["dFrom", "dTo"]) $(id).addEventListener("change", applyDates);
    $("dAll").addEventListener("click", () => { S.range = null; applyRange(); });
    let t = null;
    $("days").addEventListener("input", () => { clearTimeout(t); t = setTimeout(renderTables, 250); });
    let rt = null;
    window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(renderHeat, 200); });
    document.documentElement.lang = LANG;
    try {
      const d = await fetch("data/em_carry.json", { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); });
      S.d = d; S.N = d.dates.length;
      S.hasRates = !!(d.funding.USD && d.funding.USD.rates);
      const last = d.dates[S.N - 1];
      $("hmDate").min = d.dates[0]; $("hmDate").max = last; $("hmDate").value = last;
      // kaydırıcı: CVR'ın ilk hesaplanabildiği günden (63 günlük pencere dolunca) son güne; yıl başlarında çentik
      const sl = $("hmSlider");
      sl.min = String(CVR_WIN); sl.max = String(S.N - 1); sl.value = String(S.N - 1);
      $("hmYears").innerHTML = d.dates.map((x, i) => (i >= CVR_WIN && (i === 0 || x.slice(0, 4) !== d.dates[i - 1].slice(0, 4)) ? `<option value="${i}"></option>` : "")).join("");
      buildChecks();
      applyLanguage();
    } catch (err) {
      $("metaLine").textContent = L("Veri yüklenemedi.", "Data could not be loaded.");
    }
  }
  init();
})();
