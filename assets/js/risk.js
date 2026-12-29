/* TRY ve gelişmekte olan piyasalar: carry riski
 * Veri: data/em_carry.json (scripts/update_em.py). Her para birimi ve fonlama dövizi için değerleme
 * günlerinde birikim endeksi (idx), EUR başına kur (fx) ve o gün geçerli gecelik faiz (rates, % yıllık).
 *
 *   CVR_t = (hedef faiz_t − fonlama faizi_t − marj) / σ_63(t)
 *   σ_w(t) = son w işlem gününün çapraz kur (hedef / fonlama) günlük log değişimlerinin std'si · √252
 *   Breakeven: n günlük pozisyonda (gF' marjlı, bileşik) R = S0/S1 · gC − gF' < 0  ⇔  S1/S0 − 1 > gC/gF' − 1 (breakeven değer kaybı)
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
  const CACHE = S.cache;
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
  /* Kotasyonlar farklı (ACT/360, ACT/365 basit gecelik; Selic 252 iş günü bileşik): faiz farkından önce hepsi
   * ortak esasa, yıllık sürekli bileşik orana (ACT/365) çevrilir. Kur volatilitesi de logaritmik değişimlerden
   * hesaplandığı için pay ve payda aynı esasta olur.
   *   basit gecelik, esas B:  ρ = 365 · ln(1 + r / B)
   *   Selic (252 iş günü):     ρ = ln(1 + r)
   * Marj fonlama faizine eklenip aynı çevrimden geçer (marj günlük bileşik işler). */
  const ccRate = (r, basis) => (basis === 252 ? 100 * Math.log(1 + r / 100) : 100 * 365 * Math.log(1 + r / 100 / basis));
  function cvr(c, f, m) {
    const key = `c|${c}|${f}|${m}`;
    if (S.cache[key]) return S.cache[key];
    const P = pair(c, f), v = vol(c, f, CVR_WIN), out = new Array(S.N).fill(null);
    const rc = P.C.rates, rf = P.F.rates, bc = P.C.basis, bf = P.F.basis;
    if (rc && rf) for (let i = 0; i < S.N; i++) {
      if (rc[i] == null || rf[i] == null || v[i] == null || v[i] <= 0) continue;
      const carry = ccRate(rc[i], bc) - ccRate(rf[i] + m, bf);              // yüzde puan, ortak esas
      out[i] = { y: carry / (v[i] * 100), carry, vol: v[i], rc: rc[i], rf: rf[i], pol: P.C.pol[i] === "1" };
    }
    return (S.cache[key] = out);
  }
  /* Borçlanma marjı, TRY sayfasıyla aynı kural (app.js fIdx): her değerleme aralığında borç faktörü
   * I_F(t)/I_F(t−1) + marj × gün / B olur; marj her gecelik faize eklenir ve aralıklar boyunca bileşik işler. */
  function fIdxM(f, bps) {
    const F = S.d.funding[f];
    if (!bps) return F.idx;
    const key = `m|${f}|${bps}`;
    if (CACHE[key]) return CACHE[key];
    const D = S.d.dates, out = new Array(S.N).fill(null);
    for (let t = 0; t < S.N; t++) {
      if (F.idx[t] == null) continue;
      out[t] = t > 0 && F.idx[t - 1] != null && out[t - 1] != null
        ? out[t - 1] * (F.idx[t] / F.idx[t - 1] + bps / 1e4 * dayDiff(D[t - 1], D[t]) / F.basis)
        : F.idx[t];
    }
    return (CACHE[key] = out);
  }
  /* n günlük pozisyonlar: breakeven ve gerçekleşen kur değişimi (açılış günü [lo, hi]) */
  function breakeven(c, f, m, n, lo, hi) {
    const P = pair(c, f), D = S.d.dates, C = P.C, FI = fIdxM(f, Math.round(m * 100)), rows = [];
    let j = 1;
    for (let i = 0; i < S.N - 1; i++) {
      if (D[i] < lo || D[i] > hi) continue;
      const target = addDays(D[i], n);
      j = Math.max(j, i + 1);
      while (j < S.N && D[j] < target) j++;
      if (j >= S.N) break;
      if ([P.s[i], P.s[j], C.idx[i], C.idx[j], FI[i], FI[j]].some((v) => v == null)) continue;
      const gc = C.idx[j] / C.idx[i], gf = FI[j] / FI[i];                       // marj bileşik (TRY sayfasıyla aynı)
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
  // Kuyruk riski grafikleri: araç çubuğunda yalnızca PNG indirme. İndirilen görsele başlık ve alt satır
  // (ayarlar, VaR/ES, kaynak) eklenir; sayfadaki grafik değişmez.
  const SITE = "cemkarakutuk.github.io/try-unhedged-carry";
  // Plotly aynı adlı düğmeyi yeniden kullanır; bu yüzden başlık bilgisi kapanışta değil grafik üzerinde (gd.__png) tutulur.
  function pngConfig(gd, name, title, sub) {
    gd.__png = { name, title, sub };
    const btn = { name: "png", title: L("PNG indir", "Download PNG"), icon: Plotly.Icons.camera, click: (gd) => {
      const { name, title, sub } = gd.__png, lay = JSON.parse(JSON.stringify(gd.layout)), top = 62;
      lay.margin = Object.assign({}, lay.margin, { t: (lay.margin.t || 0) + top });
      lay.title = { text: `<b>${title}</b><br><span style="font-size:12px;color:${css("--muted")}">${sub} · ${SITE}</span>`,
        x: 0.01, xanchor: "left", y: 1 - 26 / (gd.offsetHeight + top), yanchor: "top", font: { size: 15, color: css("--ink") } };
      lay.paper_bgcolor = "#ffffff"; lay.plot_bgcolor = "#ffffff";
      Plotly.toImage({ data: gd.data, layout: lay, config: { locale: isEN() ? "en" : "tr" } },
        { format: "png", width: gd.offsetWidth, height: gd.offsetHeight + top, scale: 2 }).then((url) => {
        const a = document.createElement("a");
        a.href = url; a.download = name.replace(/[^\w.-]+/g, "_") + ".png";
        document.body.appendChild(a); a.click(); a.remove();
      });
    } };
    return Object.assign(plotConfig(), { displayModeBar: window.innerWidth >= 700 ? "hover" : false, modeBarButtons: [[btn]] });
  }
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
  // ── CVR değişiminin kaynakları ────────────────────────────────────────
  /* Δln CVR = Δln(faiz farkı) − Δln(vol): h değerleme günü önceki CVR'a göre. Yalnızca iki uçta da faiz farkı pozitifse. */
  function decomp(c, f, m, h) {
    const key = `d|${c}|${f}|${m}|${h}`;
    if (S.cache[key]) return S.cache[key];
    const v = cvr(c, f, m), out = new Array(S.N).fill(null);
    for (let i = h; i < S.N; i++) {
      const a = v[i - h], b = v[i];
      if (!a || !b || a.carry <= 0 || b.carry <= 0) continue;
      const r = Math.log(b.carry / a.carry), w = -Math.log(b.vol / a.vol);   // w: volatilitenin katkısı (düşüş = pozitif)
      out[i] = { r, w, d: r + w };
    }
    return (S.cache[key] = out);
  }
  const volOnly = (p) => !!p && p.d > 0 && p.r < 0;                            // CVR arttı, faiz farkı daraldı
  /* Seçili aralıkta CVR'ın yükseldiği günler ve bunların faiz farkı daralırken olanları */
  function volOnlyShare(ds, lo, hi) {
    const D = S.d.dates;
    let up = 0, vo = 0;
    for (let i = 0; i < S.N; i++) if (ds[i] && D[i] >= lo && D[i] <= hi && ds[i].d > 0) { up++; if (volOnly(ds[i])) vo++; }
    return { up, vo, share: up ? vo / up : null };
  }
  function renderDecomp() {
    const gd = $("decChart"), k = cfg(), D = S.d.dates, [lo, hi] = range(), h = parseInt(sel("decWin"), 10) || 63;
    const c = $("decTarget").value || "TRY", sg = (x) => (x > 0 ? "+" : "") + num(x), arrow = (a, b) => `${a} → ${b}`;
    const wTxt = { 21: L("1 aylık", "1-month"), 63: L("3 aylık", "3-month"), 252: L("1 yıllık", "1-year") }[h];
    // aralığın sonunda (ya da ondan önce) CVR'ın hesaplanabildiği son gün
    const lastValid = (x) => { const v = cvr(x, k.f, k.m); let i = lastIdx(hi); while (i >= 0 && !v[i]) i--; return i >= h && D[i] >= lo ? i : -1; };

    // Kutucuklar ve grafik: tek para birimi
    const ds = decomp(c, k.f, k.m, h), i = lastValid(c), v = cvr(c, k.f, k.m), p = i < 0 ? null : ds[i];
    const tile = (lab, z, sub) => `<div class="kpi"><span class="kpi-l">${lab}</span><b class="kpi-v ${cls(z)}">${z == null ? "–" : sg(z)}</b><span class="kpi-s">${sub}</span></div>`;
    if (i < 0) $("decKpis").innerHTML = "";
    else {
      const a = v[i - h], b = v[i];
      $("decKpis").innerHTML =
        tile("Δln CVR", p && p.d, `CVR ${arrow(num(a && a.y), num(b.y))} · ${fdate(D[i - h])} → ${fdate(D[i])}`) +
        tile(L("Faiz farkı katkısı", "Rate differential contribution"), p && p.r, `${L("faiz farkı", "rate differential")} ${arrow(num(a && a.carry), ppt(b.carry, 2))}`) +
        tile(L("Volatilite katkısı", "Volatility contribution"), p && p.w, `${L("63 günlük volatilite", "63-day volatility")} ${arrow(pct(a && a.vol), pct(b.vol))}`);
    }
    const inR = ds.map((q, n) => (q && D[n] >= lo && D[n] <= hi ? q : null)), n = inR.filter(Boolean).length;
    if (!n) {
      $("decNote").textContent = "";
      return msg(gd, L("Bu aralıkta ayrıştırma yapılamıyor: faiz farkı pozitif değil ya da veri yetersiz.", "No decomposition for this range: the rate differential is not positive or data are insufficient."));
    }
    if (gd.querySelector(".chart-msg")) gd.innerHTML = "";
    const cR = css("--accent"), cV = css("--real"), cY = "rgba(245,200,60,.30)";
    // işaretine göre iki yığın: pozitif katkılar sıfırın üstünde, negatifler altında
    const area = (f, name, color, key, pos, leg) => ({ x: D, y: ds.map((q) => (q ? (pos ? Math.max(f(q), 0) : Math.min(f(q), 0)) : 0)), type: "scatter", mode: "lines",
      stackgroup: pos ? "pos" : "neg", line: { width: 0, color }, fillcolor: color, opacity: 1, name, legendgroup: key, showlegend: leg, hoverinfo: "skip" });
    const rN = L("Faiz farkı katkısı", "Differential contribution"), vN = L("Volatilite katkısı", "Volatility contribution"), rf = (q) => q.r, vf = (q) => q.w;
    const traces = [area(rf, rN, cR, "r", true, true), area(vf, vN, cV, "v", true, true), area(rf, rN, cR, "r", false, false), area(vf, vN, cV, "v", false, false),
      { x: D, y: ds.map((q) => (q ? q.d : null)), type: "scatter", mode: "lines", name: "Δln CVR", line: { color: css("--ink"), width: 1.8 }, connectgaps: false,
        customdata: ds.map((q, j) => (q ? [sg(q.d), sg(q.r), sg(q.w), arrow(num(v[j - h].y), num(v[j].y)), volOnly(q) ? `<br><b>${L("Yalnızca volatilite düşüşü", "Lower volatility only")}</b>` : ""] : null)),
        hovertemplate: `Δln CVR: %{customdata[0]} <span style="color:#6b7682">(CVR %{customdata[3]})</span><br>${rN}: %{customdata[1]}<br>${vN}: %{customdata[2]}%{customdata[4]}<extra></extra>` },
      { x: [null], y: [null], type: "scatter", mode: "markers", marker: { symbol: "square", size: 11, color: cY }, hoverinfo: "skip",
        name: L("Faiz farkı daralırken CVR artışı", "CVR up, differential narrower") }];
    const layout = baseLayout(L(`${wTxt} logaritmik değişim`, `${wTxt} log change`));
    layout.shapes = [];
    for (let a = 0; a < S.N; a++) {
      if (!volOnly(inR[a])) continue;
      let b = a;
      while (b + 1 < S.N && volOnly(inR[b + 1])) b++;
      layout.shapes.push({ type: "rect", xref: "x", yref: "paper", x0: D[a], x1: D[Math.min(b + 1, S.N - 1)], y0: 0, y1: 1, fillcolor: cY, line: { width: 0 }, layer: "below" });
      a = b;
    }
    let mn = 0, mx = 0;
    for (const q of inR) if (q) { mx = Math.max(mx, Math.max(q.r, 0) + Math.max(q.w, 0)); mn = Math.min(mn, Math.min(q.r, 0) + Math.min(q.w, 0)); }
    const pad = Math.max((mx - mn) * 0.06, 0.02);
    layout.xaxis.range = [lo, hi];
    layout.yaxis.range = [mn - pad, mx + pad]; layout.yaxis.autorange = false;
    layout.paper_bgcolor = css("--panel");
    const q = volOnlyShare(ds, lo, hi), mT = k.m ? ` + ${nf(k.m * 100)} bps` : "";
    Plotly.react(gd, traces, layout, pngConfig(gd, `cvr_ayristirma_${c}_${k.f}_${h}g${k.m ? `_m${Math.round(k.m * 100)}` : ""}`,
      L(`${c} CVR değişiminin kaynakları · ${k.f} fonlama${mT} · ${wTxt} değişim`, `What drives changes in ${c} CVR · ${k.f} funding${mT} · ${wTxt} change`),
      `Δln CVR = Δln(${L("faiz farkı", "rate differential")}) − Δln(${L("volatilite", "volatility")})`));
    bind(gd);
    $("decNote").textContent = (q.up ? L(
      `${c}, ${k.f} fonlama: CVR'ın ${wTxt} bazda yükseldiği ${nf(q.up)} günün ${nf(q.vo)} tanesinde (${pct(q.share, 0)}) faiz farkı daralmıştı.`,
      `${c}, ${k.f} funding: on ${nf(q.vo)} of the ${nf(q.up)} days (${pct(q.share, 0)}) when CVR was up on a ${wTxt} basis, the rate differential had narrowed.`) : "") +
      (i >= 0 && (v[i].pol || (v[i - h] && v[i - h].pol)) ? L(" Son değişimde BIS politika faizi kullanılmıştır.", " The latest change uses the BIS policy rate.") : "");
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
    syncInputs(); renderDecomp(); renderTables();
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
      hovertemplate: `<b>%{x} / %{y}</b><br>CVR: %{z:.2f}%{customdata[4]}<br>${L("Faiz farkı (marj sonrası, ortak esas)", "Rate differential (after margin, common basis)")}: %{customdata[0]}` +
        `<br>${L("Kotasyon", "Quoted")}: %{x} %{customdata[2]} · %{y} %{customdata[3]}<br>${L("63 günlük kur volatilitesi", "63-day FX volatility")}: %{customdata[1]}` +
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
    let h = `<thead><tr><th>${L("Para birimi", "Currency")}</th><th>${L("Pozisyon sayısı", "Trades")}</th><th>${L("Medyan breakeven", "Median breakeven")}</th>` +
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
      `${fdate(a)} – ${fdate(b)} arasında açılan ${nf(k.days)} günlük pozisyonlar. Breakeven, faiz kazancını silen kur değer kaybıdır: gC / gF − 1. Breakeven'ı aşan pozisyon zararla kapanır. Marj gecelik fonlama faizine eklenir ve borçla birlikte günlük bileşik işler.`,
      `${nf(k.days)}-day trades opened ${fdate(a)} – ${fdate(b)}. The breakeven is the depreciation that wipes out the interest gain: gC / gF − 1. A trade beyond it closes at a loss. The margin is added to the overnight funding rate and compounds daily with the debt.`);
    renderTail();
  }


  // ── Getiri dağılımı ve kuyruk riski: %95 VaR, %95 ES, vade içi en kötü K/Z (MAE) ──
  const EM8 = ["BRL", "HUF", "IDR", "INR", "MXN", "PLN", "TRY", "ZAR"];       // Bloomberg EM-8 carry sepeti
  /* i günü açılan pozisyonun t günündeki değeri (borçlanılan tutara göre getiri), marj bileşik */
  function mtm(c, f, FI, i, t) {
    const P = pair(c, f), C = P.C;
    if (P.s[i] == null || P.s[t] == null || C.idx[i] == null || C.idx[t] == null || FI[i] == null || FI[t] == null) return null;
    return P.s[i] / P.s[t] * (C.idx[t] / C.idx[i]) - FI[t] / FI[i];
  }
  /* Açılış günü [lo, hi] olan, vadesi dolmuş n günlük pozisyonlar: kapanış getirisi ve vade içi en kötü değer */
  function tailRows(target, f, bps, n, lo, hi) {
    const key = `t|${target}|${f}|${bps}|${n}|${lo}|${hi}`;
    if (S.cache[key]) return S.cache[key];
    const D = S.d.dates, FI = fIdxM(f, bps), members = target === "EM8" ? EM8 : [target], rows = [];
    let j = 1;
    for (let i = 0; i < S.N - 1; i++) {
      if (D[i] < lo || D[i] > hi) continue;
      const end = addDays(D[i], n);
      j = Math.max(j, i + 1);
      while (j < S.N && D[j] < end) j++;
      if (j >= S.N) break;
      let worst = 0, ok = true, r = null;
      for (let t = i + 1; t <= j && ok; t++) {
        let sum = 0;
        for (const c of members) { const v = mtm(c, f, FI, i, t); if (v == null) { ok = false; break; } sum += v; }
        if (!ok) break;
        const v = sum / members.length;
        if (v < worst) worst = v;
        if (t === j) r = v;
      }
      if (ok && r != null) rows.push({ i, j, r, mae: worst, n: dayDiff(D[i], D[j]) });
    }
    return (S.cache[key] = rows);
  }

  /* Yıllıklandırma her vadede açık: kısa vadede uç değerler büyür; histogram ve ECDF ekseni
     yüzdeliklere göre çizilir (sol %0,5; sağ %99,5; 365 günden kısa vadede yıllıklandırılmışta %95), uçlar kenar kutularında toplanır. */
  const annOn = () => sel("tailAnnSeg") === "ann";
  const annVal = (ann) => (p) => (ann ? (1 + p.r > 0 ? Math.pow(1 + p.r, 365 / p.n) - 1 : -1) : p.r);
  const qtl = (v, q) => v[Math.min(v.length - 1, Math.max(0, Math.floor(q * (v.length - 1))))];   // v sıralı
  const pctAxis = { ticksuffix: "%", exponentformat: "none", separatethousands: true };
  /* Yalnızca kapanış getirileri (MAE'siz, hızlı): kümülatif dağılım görünümü için */
  function finalRows(target, f, bps, n, lo, hi) {
    const key = `fr|${target}|${f}|${bps}|${n}|${lo}|${hi}`;
    if (S.cache[key]) return S.cache[key];
    const D = S.d.dates, FI = fIdxM(f, bps), members = target === "EM8" ? EM8 : [target], rows = [];
    let j = 1;
    for (let i = 0; i < S.N - 1; i++) {
      if (D[i] < lo || D[i] > hi) continue;
      const end = addDays(D[i], n);
      j = Math.max(j, i + 1);
      while (j < S.N && D[j] < end) j++;
      if (j >= S.N) break;
      let sum = 0, ok = true;
      for (const c of members) { const v = mtm(c, f, FI, i, j); if (v == null) { ok = false; break; } sum += v; }
      if (ok) rows.push({ i, j, r: sum / members.length, n: dayDiff(D[i], D[j]) });
    }
    return (S.cache[key] = rows);
  }
  /* Kümülatif dağılım (ECDF): seçili para birimleri ve EM-8 sepeti aynı grafikte; −%20 ve 0 eşiklerinde paylar tabloda */
  function renderEcdf() {
    const k = cfg(), D = S.d.dates, [lo, hi] = range(), gd = $("tailChart"), ann = annOn(k), val = annVal(ann);
    const bps = Math.round(k.m * 100), TH = (Number($("tailTh").value) || -20) / 100, thTxt = pct(TH, 0);
    const list = [...k.curs, "EM8"], traces = [];
    let h = `<thead><tr><th>${L("Para birimi", "Currency")}</th><th>${L("Pozisyon sayısı", "Trades")}</th><th>${L("Sıfırın altında", "Below zero")}</th>` +
      `<th>${L(`${thTxt} altında`, `Below ${thTxt}`)}</th><th>${L("Medyan", "Median")}</th></tr></thead><tbody>`;
    let o0 = null, o1 = null, xlo = Infinity, xhi = -Infinity;
    for (const c of list) {
      const rows = finalRows(c, k.f, bps, k.days, lo, hi);
      if (rows.length < 20) continue;
      if (o0 == null || rows[0].i < o0) o0 = rows[0].i;
      if (o1 == null || rows[rows.length - 1].i > o1) o1 = rows[rows.length - 1].i;
      const v = rows.map(val).sort((a, b) => a - b), n = v.length;
      xlo = Math.min(xlo, qtl(v, 0.005)); xhi = Math.max(xhi, qtl(v, ann && k.days < 365 ? 0.95 : 0.995));
      const below = (t) => { let a = 0, b = n; while (a < b) { const m = (a + b) >> 1; if (v[m] < t) a = m + 1; else b = m; } return a / n; };
      const isB = c === "EM8", label = isB ? L("EM-8 sepeti", "EM-8 basket") : c;
      traces.push({ x: v.map((x) => x * 100), y: v.map((_, q) => ((q + 1) / n) * 100), type: "scatter", mode: "lines", name: label,
        line: { color: isB ? css("--ink") : COLOR[c], width: c === "TRY" ? 2.6 : isB ? 2.2 : 1.6, shape: "hv", dash: isB ? "dash" : "solid" },
        hovertemplate: L(`${label}<br>getirisi ≤ %%{x:.1f} olan pozisyonlar: %%{y:.0f}<extra></extra>`, `${label}: %{y:.0f}% of trades ≤ %{x:.1f}%<extra></extra>`) });
      h += `<tr><td>${isB ? label : `<span class="swatch" style="background:${COLOR[c]}"></span> ${flag(c)}${c}`}</td><td>${nf(n)}</td>` +
        `<td class="${below(0) > 0.5 ? "neg" : ""}">${pct(below(0), 0)}</td><td>${pct(below(TH), 0)}</td><td class="${cls(v[n >> 1])}">${pct(v[n >> 1])}</td></tr>`;
    }
    $("ecdfTable").innerHTML = h + "</tbody>";
    if (!traces.length) return msg(gd, L("Bu aralık ve vade için yeterli tamamlanmış pozisyon yok.", "Not enough completed trades for this range and holding period."));
    if (gd.querySelector(".chart-msg")) gd.innerHTML = "";
    const layout = baseLayout(L("Bu getirinin altında kalan pozisyonların payı (%)", "Share of trades at or below this return (%)"));
    Object.assign(layout, { hovermode: "closest", dragmode: false, showlegend: true,
      legend: { orientation: "h", x: 1, xanchor: "right", y: 1.02, yanchor: "bottom", font: { size: 12, color: css("--ink-2") }, bgcolor: "rgba(0,0,0,0)" } });
    layout.margin.t = 56;
    // eksen uç %0,5'leri dışarıda bırakır (tablodaki paylar tüm pozisyonlarla hesaplanır)
    const a0 = Math.min(xlo * 100, TH * 100, 0), b0 = Math.max(xhi * 100, 0), pad = (b0 - a0) * 0.03;
    layout.xaxis = { showgrid: true, gridcolor: css("--grid"), griddash: "dot", zeroline: false, ...pctAxis, range: [ann ? Math.max(a0 - pad, -102) : a0 - pad, b0 + pad], fixedrange: true, linecolor: css("--ink-2"),
      title: { text: ann ? L("Yıllıklandırılmış getiri", "Annualised return") : L(`${nf(k.days)} günlük getiri`, `${nf(k.days)}-day return`), font: { color: css("--muted"), size: 12 } } };
    layout.yaxis.range = [0, 100]; layout.yaxis.autorange = false; layout.yaxis.ticksuffix = "%";
    layout.shapes = [0, TH * 100].map((x) => ({ type: "line", xref: "x", yref: "paper", x0: x, x1: x, y0: 0, y1: 1,
      line: { color: x === 0 ? css("--ink") : css("--loss"), width: 1.2, dash: x === 0 ? "solid" : "dash" } }));
    layout.annotations = [{ x: TH * 100, y: 0.97, xref: "x", yref: "paper", xanchor: "right", yanchor: "top", xshift: -4, showarrow: false,
      text: thTxt, bgcolor: css("--panel"), borderpad: 2, font: { color: css("--loss"), size: 12 } }];
    layout.paper_bgcolor = css("--panel");   // PNG şeffaf olmasın
    const mT = k.m ? ` + ${nf(k.m * 100)} bps` : "";
    Plotly.react(gd, traces, layout, pngConfig(gd, `carry_kumulatif_dagilim_${k.f}_${k.days}g${k.m ? `_m${Math.round(k.m * 100)}` : ""}${ann ? "_yillik" : ""}`,
      L(`Carry getirilerinin kümülatif dağılımı · ${k.f} fonlama${mT} · ${nf(k.days)} gün${ann ? " · yıllıklandırılmış" : ""}`,
        `Cumulative distribution of carry returns · ${k.f} funding${mT} · ${nf(k.days)} days${ann ? " · annualised" : ""}`),
      L(`${fdate(D[o0])} – ${fdate(D[o1])} açılış`, `opened ${fdate(D[o0])} – ${fdate(D[o1])}`)));
    const mTxt = k.m ? L(`, marj +${nf(k.m * 100)} bps`, `, margin +${nf(k.m * 100)} bps`) : "";
    $("tailNote").textContent = L(
      `${k.f} fonlama${mTxt}, ${fdate(D[o0])} – ${fdate(D[o1])} arasında açılan tamamlanmış ${nf(k.days)} günlük pozisyonlar${ann ? ", yıllıklandırılmış" : ""}. Bir çizginin belirli bir getirideki yüksekliği, pozisyonların o getiri ya da altında kapanan payıdır. Para birimleri yukarıdaki seçimden gelir; EM-8 sepeti kesikli çizgi.`,
      `${k.f} funding${mTxt}, completed ${nf(k.days)}-day trades opened ${fdate(D[o0])} – ${fdate(D[o1])}${ann ? ", annualised" : ""}. The height of a line at a given return is the share of trades that closed at or below it. Currencies follow the selection above; the EM-8 basket is dashed.`);
  }
  function renderTail() {
    const ecdf = sel("tailView") === "ecdf";
    $("tailTargetBox").hidden = ecdf; $("tailKpiBox").hidden = ecdf; $("ecdfBox").hidden = !ecdf; $("tailThBox").hidden = !ecdf;
    if (ecdf) return renderEcdf();
    const k = cfg(), D = S.d.dates, [lo, hi] = range(), gd = $("tailChart");
    // yıllıklandırılmış: (1 + R)^(365 / gün) − 1, gerçek açılış–kapanış gün sayısıyla (VaR, ES ve histogram); MAE dönem bazında kalır
    const target = $("tailTarget").value || "TRY", ann = annOn(k), val = annVal(ann);
    const rows = tailRows(target, k.f, Math.round(k.m * 100), k.days, lo, hi);
    const name = target === "EM8" ? L("EM-8 sepeti", "EM-8 basket") : target;
    if (rows.length < 20) {
      $("tailKpis").innerHTML = "";
      $("tailNote").textContent = "";
      return msg(gd, L("Bu aralık ve vade için yeterli tamamlanmış pozisyon yok.", "Not enough completed trades for this range and holding period."));
    }
    const rs = rows.map(val).sort((a, b) => a - b);
    const kq = Math.max(1, Math.ceil(0.05 * rs.length));                   // en kötü %5'lik dilimdeki pozisyon sayısı
    const varq = rs[kq - 1], es = rs.slice(0, kq).reduce((a, b) => a + b, 0) / kq;
    let w = rows[0];
    for (const p of rows) if (p.mae < w.mae) w = p;
    const maes = rows.map((p) => p.mae).sort((a, b) => a - b), medMae = maes[maes.length >> 1];
    const hurtWinners = rows.filter((p) => p.r > 0 && p.mae < 0).length / Math.max(1, rows.filter((p) => p.r > 0).length);
    const annTxt = ann ? L(" · yıllıklandırılmış", " · annualised") : "";
    const tile = (lab, v, sub) => `<div class="kpi"><span class="kpi-l">${lab}</span><b class="kpi-v${v < 0 ? " neg" : v > 0 ? " pos" : ""}">${pct(v)}</b><span class="kpi-s">${sub}</span></div>`;
    $("tailKpis").innerHTML =
      tile(L("%95 VaR getiri eşiği", "95% VaR return threshold"), varq, L(`${nf(rows.length)} pozisyonun en kötü %5'i (${nf(kq)} pozisyon) bu eşikte veya altında${annTxt}`, `worst 5% of ${nf(rows.length)} trades (${nf(kq)}) at or below this${annTxt}`)) +
      tile(L("%95 Expected Shortfall", "95% expected shortfall"), es, L(`en kötü ${nf(kq)} pozisyonun ortalaması${annTxt}`, `average of the worst ${nf(kq)} trades${annTxt}`)) +
      tile(L("Vade içi en kötü K/Z (MAE)", "Worst interim P/L (MAE)"), w.mae,
        L(`${fdate(D[w.i])} açılış, kapanış ${pct(w.r)} · medyan MAE ${pct(medMae)} · dönem bazında`, `opened ${fdate(D[w.i])}, closed ${pct(w.r)} · median MAE ${pct(medMae)} · period basis`));
    if (gd.querySelector(".chart-msg")) gd.innerHTML = "";
    // Kutular elle: sıfır her zaman bir kutu sınırı, böylece hiçbir kutu kayıp ve kazancı karıştırmaz.
    // Kayıp kutuları kırmızı (VaR'ın altındaki kuyruk koyu kırmızı), kazanç kutuları yeşil.
    // Uç değerler: kutu aralığı %0,5 – %99,5 yüzdelikleri (ES dahil); dışarıdakiler kenar kutularında toplanır
    const xs = rows.map((p) => val(p) * 100), xsS = [...xs].sort((a, b) => a - b);
    // yıllıklandırılmışta kazanç kuyruğu kısa vadede çok uzar (5 günde +%5 → yıllık +%3.000'ün üstü): sağ sınır %95 yüzdeliği
    const lo0 = Math.min(qtl(xsS, 0.005), es * 100, 0), hi0 = Math.max(qtl(xsS, ann && k.days < 365 ? 0.95 : 0.995), 0);
    const raw = (hi0 - lo0) / 70, mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const size = [1, 2, 2.5, 5, 10].map((f) => f * mag).find((v) => v >= raw) || raw;
    const start = Math.floor(lo0 / size) * size, nb = Math.max(1, Math.ceil((hi0 - start) / size + 1e-9));
    const cnt = new Array(nb).fill(0);
    for (const x of xs) cnt[Math.min(nb - 1, Math.max(0, Math.floor((x - start) / size)))]++;
    const nLo = xs.filter((x) => x < start).length, nHi = xs.filter((x) => x >= start + nb * size).length;
    const ctr = cnt.map((_, b) => start + (b + 0.5) * size);
    const vq = varq * 100, lossC = css("--loss"), gainC = css("--gain"), tailC = "#9b1c1c";
    const col = ctr.map((c) => (c >= 0 ? gainC : c + size / 2 <= vq + 1e-9 ? tailC : lossC));
    const rng = ctr.map((c, b) => b === 0 && nLo ? `≤ ${pct((c + size / 2) / 100)}` : b === nb - 1 && nHi ? `≥ ${pct((c - size / 2) / 100)}` : `${pct((c - size / 2) / 100)} – ${pct((c + size / 2) / 100)}`);
    const layout = baseLayout(L("Pozisyon sayısı", "Number of trades"));
    Object.assign(layout, { hovermode: "closest", showlegend: false, dragmode: false });
    layout.margin.t = 76;   // üstte iki şerit: seçim düğmeleri + zarar/kâr payı, altında VaR/ES etiketleri
    layout.xaxis = { showgrid: false, ticks: "outside", ticklen: 4, tickcolor: css("--rule"), linecolor: css("--ink-2"), zeroline: true, zerolinecolor: css("--ink"), zerolinewidth: 1.4, fixedrange: true,
      ...pctAxis, title: { text: ann ? L("Yıllıklandırılmış getiri", "Annualised return") : L(`${nf(k.days)} günlük getiri`, `${nf(k.days)}-day return`), font: { color: css("--muted"), size: 12 } } };
    layout.yaxis.range = undefined; layout.yaxis.autorange = true;
    const lossShare = xs.filter((x) => x < 0).length / xs.length;
    layout.shapes = [
      { type: "line", xref: "x", yref: "paper", x0: vq, x1: vq, y0: 0, y1: 1.07, line: { color: tailC, width: 1.6, dash: "dash" } },
      { type: "line", xref: "x", yref: "paper", x0: es * 100, x1: es * 100, y0: 0, y1: 1.07, line: { color: tailC, width: 1.6, dash: "dot" } },
    ];
    layout.annotations = [
      { x: vq, y: 1, xref: "x", yref: "paper", yanchor: "bottom", xanchor: "left", xshift: 2, yshift: 2, showarrow: false, text: `VaR ${pct(varq)}`, font: { color: tailC, size: 12 } },
      { x: es * 100, y: 1, xref: "x", yref: "paper", yanchor: "bottom", xanchor: "right", xshift: -2, yshift: 2, showarrow: false, text: `ES ${pct(es)}`, font: { color: tailC, size: 12 } },
      { x: 1, y: 1, xref: "paper", yref: "paper", xanchor: "right", yanchor: "bottom", yshift: 30, showarrow: false, align: "right",
        text: `<span style="color:${lossC}">■</span> ${L("Zarar", "Loss")} ${pct(lossShare, 0)}   <span style="color:${gainC}">■</span> ${L("Kâr", "Profit")} ${pct(1 - lossShare, 0)}`,
        font: { color: css("--ink-2"), size: 12 } },
    ];
    Plotly.react(gd, [{ type: "bar", x: ctr, y: cnt, width: size * 0.7, marker: { color: col, opacity: 0.9, line: { width: 0 } }, customdata: rng,
      hovertemplate: `%{customdata}<br>${L("pozisyon", "trades")}: %{y}<extra></extra>` }],
      Object.assign(layout, { paper_bgcolor: css("--panel") }),
      pngConfig(gd, `carry_getiri_dagilimi_${target}_${k.f}_${k.days}g${k.m ? `_m${Math.round(k.m * 100)}` : ""}${ann ? "_yillik" : ""}`,
        L(`${name} carry getirisi dağılımı · ${k.f} fonlama${k.m ? ` + ${nf(k.m * 100)} bps` : ""} · ${nf(k.days)} gün${ann ? " · yıllıklandırılmış" : ""}`,
          `${name} carry return distribution · ${k.f} funding${k.m ? ` + ${nf(k.m * 100)} bps` : ""} · ${nf(k.days)} days${ann ? " · annualised" : ""}`),
        L(`${nf(rows.length)} pozisyon, ${fdate(D[rows[0].i])} – ${fdate(D[rows[rows.length - 1].i])} açılış · %95 VaR ${pct(varq)} · %95 ES ${pct(es)}`,
          `${nf(rows.length)} trades opened ${fdate(D[rows[0].i])} – ${fdate(D[rows[rows.length - 1].i])} · 95% VaR ${pct(varq)} · 95% ES ${pct(es)}`)));
    const mTxt = k.m ? L(`, marj +${nf(k.m * 100)} bps`, `, margin +${nf(k.m * 100)} bps`) : "";
    // kenar kutuları: dışarıda kalan pozisyonlar ilk/son kutuda (VaR ve ES tüm pozisyonlarla hesaplanır)
    // kenar kutusu, aralığı dışındakilerle birlikte o kutunun bütün pozisyonlarını taşır (hover etiketiyle aynı sınır)
    const eLo = pct((start + size) / 100), eHi = pct((start + (nb - 1) * size) / 100), cLo = cnt[0], cHi = cnt[nb - 1];
    const edgeTr = [nLo ? `ilk kutu ${eLo} ve altındaki ${nf(cLo)} pozisyonu` : "", nHi ? `son kutu ${eHi} ve üstündeki ${nf(cHi)} pozisyonu` : ""].filter(Boolean).join(", ");
    const edgeEn = [nLo ? `the first bin holds the ${nf(cLo)} trades at or below ${eLo}` : "", nHi ? `the last bin holds the ${nf(cHi)} trades at or above ${eHi}` : ""].filter(Boolean).join("; ");
    $("tailNote").textContent = L(
      `${name}, ${k.f} fonlama${mTxt}: ${fdate(D[rows[0].i])} – ${fdate(D[rows[rows.length - 1].i])} arasında açılan ${nf(rows.length)} tamamlanmış ${nf(k.days)} günlük pozisyon. Kârla kapanan pozisyonların %${nf(hurtWinners * 100)}'i vade içinde bir noktada zarardaydı.${edgeTr ? ` Grafikte ${edgeTr} içerir; VaR ve ES bütün pozisyonlarla hesaplanır.` : ""}`,
      `${name}, ${k.f} funding${mTxt}: ${nf(rows.length)} completed ${nf(k.days)}-day trades opened ${fdate(D[rows[0].i])} – ${fdate(D[rows[rows.length - 1].i])}. ${nf(hurtWinners * 100)}% of the trades that closed with a profit were at a loss at some point during their life.${edgeEn ? ` In the chart ${edgeEn}; VaR and ES use all trades.` : ""}`);
  }

  // ── Arayüz ────────────────────────────────────────────────────────────
  function renderAll() { renderHeat(); renderCvrChart(); renderDecomp(); renderVolChart(); syncInputs(); renderTables(); }
  function buildTailTargets() {
    const sel = $("tailTarget"), cur = sel.value || "TRY";
    sel.innerHTML = `<option value="EM8">${L("EM-8 sepeti (eşit ağırlıklı)", "EM-8 basket (equally weighted)")}</option>` +
      allCurs().map((c) => `<option value="${c}">${c}</option>`).join("");
    sel.value = cur;
    const dt = $("decTarget"), dc = dt.value || "TRY";
    dt.innerHTML = allCurs().map((c) => `<option value="${c}">${c}</option>`).join("");
    dt.value = dc;
  }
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
    buildTailTargets();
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
    $("decTarget").addEventListener("change", renderDecomp);
    $("decWin").addEventListener("click", (ev) => {
      const b = ev.target.closest("button[role=radio]");
      if (!b) return;
      for (const x of $("decWin").querySelectorAll("button")) x.setAttribute("aria-checked", String(x === b));
      renderDecomp();
    });
    $("tailTarget").addEventListener("change", renderTail);
    $("tailTh").addEventListener("change", renderTail);
    $("tailView").addEventListener("click", (ev) => {
      const b = ev.target.closest("button[role=radio]");
      if (!b) return;
      for (const x of $("tailView").querySelectorAll("button")) x.setAttribute("aria-checked", String(x === b));
      renderTail();
    });
    $("tailAnnSeg").addEventListener("click", (ev) => {
      const b = ev.target.closest("button[role=radio]");
      if (!b) return;
      for (const x of $("tailAnnSeg").querySelectorAll("button")) x.setAttribute("aria-checked", String(x === b));
      renderTail();
    });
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
