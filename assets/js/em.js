/* TRY ve gelişmekte olan piyasalar: unhedged carry karşılaştırması
 * Veri: data/em_carry.json (scripts/update_em.py), data/em_status.json (scripts/fetch_em.py)
 * Pozisyon (ana çalışmayla aynı): 1 birim fonlama dövizi borç → C'ye çevir → C gecelik faiziyle değerlendir → geri çevir.
 *   R = S(t0)/S(t1) · I_C(t1)/I_C(t0) − I_F(t1)/I_F(t0),  S = F başına C (ECB referans kurları, euro üzerinden çapraz)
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
  const ppt = (x, d = 1) => (x == null || !isFinite(x)) ? "–" : (x < 0 ? "−" : "") + nf(Math.abs(x * 100), d) + L(" puan", " pp");
  const fdate = (s) => !s ? "–" : isEN()
    ? +s.slice(8, 10) + " " + MONTHS_EN[+s.slice(5, 7) - 1] + " " + s.slice(0, 4)
    : s.slice(8, 10) + "." + s.slice(5, 7) + "." + s.slice(0, 4);
  const esc = (s) => String(s).replace(/[&<>"]/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m]));
  const dayDiff = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
  const addDays = (s, n) => new Date(Date.parse(s) + n * 864e5).toISOString().slice(0, 10);
  const annualize = (r, n) => (r == null || n <= 0 || 1 + r <= 0) ? null : Math.pow(1 + r, 365 / n) - 1;

  // Renk para birimine sabit bağlıdır (seçim değişse de değişmez); TRY sitenin ana mavisi.
  // Varsayılan dörtlü (TRY, BRL, ZAR, INR) birbirinden en uzak tonlarda: mavi, yeşil, turuncu, mürdüm.
  // PLN kırmızı, CZK gri: mevcut sekiz tondan ve koyu antrasit rezerv çizgisinden ayrışır.
  const COLOR = { TRY: "#2474b0", BRL: "#1b9e4b", MXN: "#6a3fb5", ZAR: "#ef8a00", COP: "#00a0a0", HUF: "#8c5a2b", IDR: "#7a8b00", INR: "#c2185b",
    PLN: "#d62728", CZK: "#7f7f7f" };
  const DEFAULT = ["TRY", "BRL", "ZAR", "INR"];
  const CITY = { USD: ["New York'tan", "New York"], EUR: ["Frankfurt'tan", "Frankfurt"], GBP: ["Londra'dan", "London"], JPY: ["Tokyo'dan", "Tokyo"] };

  const S = { d: null, st: null, res: null, N: 0, rows: {}, keepZoom: false, range: null };  // range: seçili açılış aralığı [lo, hi] ya da tüm dönem için null
  // TCMB rezervleri (ana çalışmanın data/reserves.json'u), sağ eksen; para birimi renkleriyle karışmasın diye
  // koyu antrasit ve kalın çizilir.
  const RES_COLOR = "#1c2530";
  const resSer = () => {
    const sel = $("resSeries"), ser = S.res && S.res.series;
    if (!ser) return null;
    const key = sel && ser[sel.value] ? sel.value : (ser.net ? "net" : Object.keys(ser)[0]);
    const r = ser[key];
    return r && r.dates && r.dates.length ? Object.assign({ key }, r) : null;
  };
  const sel = (id) => document.querySelector(`#${id} [aria-checked=true]`).dataset.c;
  const chosen = () => Object.keys(COLOR).filter((c) => { const b = $("ck_" + c); return b && b.checked; });
  const cfg = () => ({
    f: sel("fSeg"), mode: sel("modeSeg"),
    days: Math.max(1, Math.min(2500, Math.round(parseFloat($("days").value) || 365))),
    curs: chosen(), ann: sel("annSeg") === "ann",
    showRes: !!($("showRes") && $("showRes").checked && resSer()),
  });

  // ── Hesap ─────────────────────────────────────────────────────────────
  function exitIdx(i, n, from) {
    const D = S.d.dates, target = addDays(D[i], n);
    let j = Math.max(from, i + 1);
    while (j < S.N && D[j] < target) j++;
    return j < S.N ? j : null;
  }
  /* c para birimine, f dövizinde borçlanarak n gün: açılış günü i için satır */
  function compute(c, f, n) {
    const C = S.d.cur[c], F = S.d.funding[f], D = S.d.dates;
    const pre = [0];                                       // politika faizi kullanılan gün sayısı (önek toplamı)
    for (let i = 0; i < S.N; i++) pre.push(pre[i] + (C.pol[i] === "1" ? 1 : 0));
    const out = new Array(S.N).fill(null);
    let j = 1;
    for (let i = 0; i < S.N - 1; i++) {
      j = exitIdx(i, n, j);
      if (j == null) break;
      const a = [C.idx[i], C.idx[j], F.idx[i], F.idx[j], C.fx[i], C.fx[j], F.fx[i], F.fx[j]];
      if (a.some((v) => v == null)) continue;
      const s0 = C.fx[i] / F.fx[i], s1 = C.fx[j] / F.fx[j];          // F başına C
      const gc = C.idx[j] / C.idx[i], gf = F.idx[j] / F.idx[i];
      const r = s0 / s1 * gc - gf, m = dayDiff(D[i], D[j]);
      out[i] = { i, j, n: m, r, ann: annualize(r, m), fx: s1 / s0 - 1, gc: gc - 1, gf: gf - 1, pol: pre[j + 1] - pre[i] > 0,
        gcA: annualize(gc - 1, m), fxA: annualize(s1 / s0 - 1, m) };
    }
    return out;
  }
  function computeAll(k) {
    S.rows = {};
    for (const c of new Set([...k.curs, "TRY"])) S.rows[c] = compute(c, k.f, k.days);
  }
  /* Grafikte çizilen değer (getiri ya da TRY − C farkı), yüzde */
  /* Seçili ölçü: dönem getirisi ya da yıllıklandırılmış getiri */
  const M = (k, p) => (k.ann ? p.ann : p.r);
  function value(k, c, i) {
    const p = S.rows[c][i];
    if (!p) return null;
    if (k.mode === "ret") return M(k, p) == null ? null : { y: M(k, p) * 100, pol: p.pol, p };
    const t = S.rows.TRY[i];
    return t && M(k, t) != null && M(k, p) != null ? { y: (M(k, t) - M(k, p)) * 100, pol: p.pol || t.pol, p } : null;
  }
  const series = (k) => (k.mode === "ret" ? k.curs : k.curs.filter((c) => c !== "TRY"));

  // ── Grafik ────────────────────────────────────────────────────────────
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

  function render() {
    const k = cfg(), D = S.d.dates, F = S.d.funding[k.f], gd = $("mainChart");
    computeAll(k);
    const list = series(k);
    const annTr = k.ann ? " (yıllıklandırılmış)" : "", annEn = k.ann ? " (annualised)" : "";
    $("chartTitle").textContent = k.mode === "ret"
      ? L(`Carry trade getirisi${annTr}: ${nf(k.days)} günlük vade, ${k.f} fonlama`, `Carry trade return${annEn}: ${nf(k.days)}-day holding period, ${k.f} funding`)
      : L(`TRY getirisi eksi diğer para birimleri${annTr}: ${nf(k.days)} günlük vade, ${k.f} fonlama`, `TRY return minus other currencies${annEn}: ${nf(k.days)}-day holding period, ${k.f} funding`);
    const traces = [];
    let any = false;
    for (const c of list) {
      const mx = [], my = [], mc = [], px = [], py = [], pc = [];
      let prevPol = null;
      for (let i = 0; i < S.N; i++) {
        const v = value(k, c, i);
        if (!v) { mx.push(D[i]); my.push(null); mc.push(null); px.push(D[i]); py.push(null); pc.push(null); prevPol = null; continue; }
        any = true;
        const cd = [pct(k.ann ? v.p.r : v.p.ann, 1), pct(v.p.fx, 1)];
        // kesikli (politika faizi) ve düz parçalar birleşim noktasında birbirine değsin
        const solid = !v.pol, joinPrev = prevPol !== null && prevPol !== v.pol;
        mx.push(D[i]); my.push(solid || joinPrev ? v.y : null); mc.push(cd);
        px.push(D[i]); py.push(!solid || joinPrev ? v.y : null); pc.push(cd);
        prevPol = v.pol;
      }
      const name = k.mode === "ret" ? c : `TRY − ${c}`;
      const hov = k.mode === "ret"
        ? `${c}: %{y:.1f}% <span style="color:#6b7682">(${k.ann ? L(`${nf(k.days)} günlük`, `${nf(k.days)}-day`) : L("yıllık", "ann.")} %{customdata[0]}, ${L("kur", "FX")} %{customdata[1]})</span><extra></extra>`
        : `TRY − ${c}: %{y:.1f} ${L("puan", "pp")}<extra></extra>`;
      const width = c === "TRY" ? 2.4 : 1.6;
      const hasSolid = my.some((v) => v != null), hasPol = py.some((v) => v != null);
      if (hasSolid) traces.push({ x: mx, y: my, customdata: mc, name, legendgroup: c, type: "scatter", mode: "lines",
        line: { color: COLOR[c], width }, connectgaps: false, hovertemplate: hov });
      if (hasPol) traces.push({ x: px, y: py, customdata: pc, name: `${name} (${L("politika faizi, BIS", "policy rate, BIS")})`,
        legendgroup: c, type: "scatter", mode: "lines", line: { color: COLOR[c], width, dash: "dash" }, connectgaps: false,
        hovertemplate: hov.replace("<extra>", ` · ${L("politika faizi", "policy rate")}<extra>`) });
    }
    if (!any) {
      Plotly.purge(gd); gd.__bound = false;
      gd.innerHTML = `<p class="chart-msg">${list.length ? L("Bu gün sayısı için veri dönemi yeterince uzun değil. Daha kısa bir vade girin.", "The data period is not long enough for this number of days. Enter a shorter holding period.")
        : L("En az bir para birimi seçin" + (k.mode === "diff" ? " (TRY dışında)." : "."), "Select at least one currency" + (k.mode === "diff" ? " (other than TRY)." : "."))}</p>`;
      $("statTable").innerHTML = ""; $("statNote").textContent = ""; $("mainCaption").textContent = "";
      return;
    }
    if (gd.querySelector(".chart-msg")) gd.innerHTML = "";
    S.trData = traces.slice();
    const [x0, x1] = fullRange(k);
    if (k.showRes) {
      const R = resSer(), rx = [], ry = [], rc = [], est = R.kind === "estimate";
      R.dates.forEach((d, i) => { if (d >= x0 && R.values[i] != null) { rx.push(d); ry.push(R.values[i]); rc.push(fdate(d)); } });
      traces.push({ x: rx, y: ry, yaxis: "y2", customdata: rc, type: "scatter", mode: "lines",
        name: `<b>${L("TCMB rezervi (sağ eksen)", "CBRT reserves (right axis)")}</b>`,
        line: { color: RES_COLOR, width: 2.8, dash: est ? "8px,3px" : "solid" },
        hovertemplate: `${esc(L(R.label_tr, R.label_en))}: %{y:,.1f} ${L("mlr $", "bn $")} (%{customdata})<extra></extra>` });
    }
    const ink = css("--ink"), rule = css("--rule"), narrow = window.innerWidth < 700;
    const layout = {
      paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "rgba(0,0,0,0)",
      font: { family: css("--sans") || "IBM Plex Sans, sans-serif", color: ink, size: 12.5 },
      margin: { l: 58, r: k.showRes ? 62 : 18, t: narrow ? 50 : 52, b: narrow ? (k.showRes ? 84 : 64) : 44 }, hovermode: "x unified", dragmode: "zoom",
      hoverlabel: { bgcolor: "#ffffff", bordercolor: rule, font: { color: ink, size: 12.5 } },
      // köşedeki dönem/yıllık seçicisine yer açmak için gösterge sağda; dar ekranda grafiğin altında
      legend: narrow ? { orientation: "h", x: 0, y: -0.1, yanchor: "top", font: { color: ink, size: 12 } }
        : { orientation: "h", x: 1, xanchor: "right", y: 1.02, yanchor: "bottom", font: { color: ink, size: 12.5 } },
      xaxis: { type: "date", showgrid: true, gridcolor: css("--grid"), griddash: "dot", linecolor: css("--ink-2"), tickcolor: rule,
        hoverformat: L("%d.%m.%Y açılış", "Open: %d %b %Y"), dtick: narrow ? "M24" : "M12", tickformat: "%Y", ticklabelmode: "period" },
      // Yakınlaştırma yalnızca tarih ekseninde; y ekseni görünen aralığa göre yeniden ölçeklenir (ana çalışmadaki gibi)
      yaxis: { fixedrange: true, showgrid: true, gridcolor: css("--grid"), griddash: "dot", zerolinecolor: ink, zerolinewidth: 1.2,
        range: yRange(x0, x1), autorange: false,
        title: { text: k.mode === "ret"
          ? (k.ann ? L("Yıllıklandırılmış getiri (%)", "Annualised return (%)") : L(`${nf(k.days)} günlük getiri (%)`, `${nf(k.days)}-day return (%)`))
          : (k.ann ? L("TRY − diğer, yıllıklandırılmış (puan)", "TRY − other, annualised (pp)") : L("TRY getirisi − diğer (yüzde puan)", "TRY return − other (percentage points)")),
          font: { color: css("--muted"), size: 12 } } },
    };
    if (k.showRes) {
      layout.yaxis2 = { overlaying: "y", side: "right", fixedrange: true, showgrid: false, zeroline: false,
        range: y2Range(x0, x1), autorange: false, tickfont: { color: RES_COLOR, size: 12.5 },
        title: { text: `<b>${L("Rezerv (milyar USD)", "Reserves (USD bn)")}</b>`, font: { color: RES_COLOR, size: 12.5 } } };
    }
    const prevRange = gd.layout && gd.layout.xaxis && gd.layout.xaxis.autorange !== true && gd.layout.xaxis.range;
    if (S.range) layout.xaxis.range = S.range.slice();          // seçili tarih aralığı her yeniden çizimde korunur
    else if (prevRange && S.keepZoom) layout.xaxis.range = prevRange.slice();
    Plotly.react(gd, traces, layout, plotConfig());
    if (!gd.__bound) { gd.on("plotly_relayout", onRelayout); gd.__bound = true; }
    if (layout.xaxis.range) rescaleY();
    const [frTr, frEn] = CITY[k.f];
    $("mainCaption").textContent = isEN()
      ? `Figure 1. Gross return of borrowing ${k.f} overnight at ${F.rate} in ${frEn}, converting into each currency and earning its overnight reference rate, held for ${nf(k.days)} days (in ${k.f}, %, ${k.ann ? "annualised: (1 + R)^(365/days) − 1" : "not annualised"})${k.mode === "diff" ? "; shown as the TRY return minus the other currency's return" : ""}. ECB mid rates, no FX spread. Each point shows the position opened on that day.`
      : `Şekil 1. ${frTr} ${F.rate} ile gecelik ${k.f} borçlanıp her para birimine çevrilen ve o para biriminin gecelik referans faiziyle değerlendirilen pozisyonun ${nf(k.days)} günlük brüt getirisi (${k.f} bazında, %, ${k.ann ? "yıllıklandırılmış: (1 + R)^(365/gün) − 1" : "yıllıklandırılmamış"})${k.mode === "diff" ? "; TRY getirisi eksi diğer para biriminin getirisi olarak" : ""}. ECB orta kurları, kur makası yok. Her nokta, o gün açılan pozisyonu gösterir.`;
    updateStats();
    syncRange();
  }

  /* Grafikte değeri olan ilk ve son açılış günü (rezerv çizgisi hariç) */
  function openRange(k) {
    const D = S.d.dates;
    let lo = null, hi = null;
    for (const c of series(k)) for (let i = 0; i < S.N; i++) if (value(k, c, i)) { if (lo == null || D[i] < lo) lo = D[i]; if (hi == null || D[i] > hi) hi = D[i]; }
    return [lo, hi];
  }
  function fullRange(k) {
    let [lo, hi] = openRange(k);
    if (k.showRes && hi != null) { const rd = resSer().dates, last = rd[rd.length - 1]; if (last > hi) hi = last; }
    return [lo, hi];
  }
  /* Görünen aralıktaki rezerv değerlerine göre sağ eksen sınırları */
  function y2Range(lo, hi) {
    const R = resSer();
    let mn = Infinity, mx = -Infinity;
    if (R) R.dates.forEach((d, i) => { const v = R.values[i]; if (v != null && d >= lo && d <= hi) { mn = Math.min(mn, v); mx = Math.max(mx, v); } });
    if (!isFinite(mn)) return [0, 1];
    const pad = Math.max((mx - mn) * 0.08, 0.5);
    return [mn - pad, mx + pad];
  }
  function yRange(lo, hi) {
    let mn = Infinity, mx = -Infinity;
    for (const t of S.trData || []) t.x.forEach((d, i) => {
      const v = t.y[i];
      if (v == null || d < lo || d > hi) return;
      if (v < mn) mn = v; if (v > mx) mx = v;
    });
    if (!isFinite(mn)) return [-1, 1];
    const pad = Math.max((mx - mn) * 0.08, 0.05);
    return [mn - pad, mx + pad];
  }
  function visible() {
    const gd = $("mainChart"), xa = gd.layout && gd.layout.xaxis;
    const full = !xa || !xa.range || xa.autorange === true;
    const [lo, hi] = fullRange(cfg());
    return full ? [lo, hi] : [String(xa.range[0]).slice(0, 10), String(xa.range[1]).slice(0, 10)];
  }
  function rescaleY() {
    const gd = $("mainChart");
    if (!gd.layout) return;
    const [lo, hi] = visible();
    const days = dayDiff(lo, hi), narrow = window.innerWidth < 700;
    const xt = days > (narrow ? 1300 : 900) ? { "xaxis.dtick": narrow ? "M24" : "M12", "xaxis.tickformat": "%Y", "xaxis.ticklabelmode": "period" }
      : days > (narrow ? 500 : 300) ? { "xaxis.dtick": "M3", "xaxis.tickformat": "%b %Y", "xaxis.ticklabelmode": "instant" }
      : { "xaxis.dtick": "M1", "xaxis.tickformat": "%b %Y", "xaxis.ticklabelmode": "instant" };
    const y2 = cfg().showRes ? { "yaxis2.range": y2Range(lo, hi), "yaxis2.autorange": false } : {};
    Plotly.relayout(gd, Object.assign({ "yaxis.range": yRange(lo, hi), "yaxis.autorange": false }, y2, xt));
  }
  function onRelayout(ev) {
    // Kendi y ekseni güncellemelerimiz de bu olayı tetikler; yalnızca tarih aralığı değişince ölçekle
    const xKeys = Object.keys(ev || {}).some((key) => key.startsWith("xaxis.range") || key === "xaxis.autorange");
    if (!xKeys) return;
    if (ev["xaxis.autorange"]) S.range = null;
    else {
      const a = ev["xaxis.range[0]"] != null ? ev["xaxis.range[0]"] : ev["xaxis.range"] && ev["xaxis.range"][0];
      const b = ev["xaxis.range[1]"] != null ? ev["xaxis.range[1]"] : ev["xaxis.range"] && ev["xaxis.range"][1];
      if (a != null && b != null) S.range = [String(a).slice(0, 10), String(b).slice(0, 10)];
    }
    rescaleY();
    updateStats();
    syncRange();
  }

  // ── Tarih aralığı seçimi ──────────────────────────────────────────────
  /* Giriş kutularını seçili (ya da tüm) aralığa ve geçerli sınırlara getirir */
  function syncRange() {
    const [lo, hi] = openRange(cfg()), a = $("dFrom"), b = $("dTo");
    if (!lo) return;
    for (const x of [a, b]) { x.min = lo; x.max = hi; }
    const [v0, v1] = S.range || [lo, hi];
    a.value = v0 < lo ? lo : v0 > hi ? hi : v0;
    b.value = v1 > hi ? hi : v1 < lo ? lo : v1;
  }
  function applyRange() {
    const gd = $("mainChart"), [lo, hi] = openRange(cfg());
    if (!lo || !gd.layout) return;
    let a = $("dFrom").value || lo, b = $("dTo").value || hi;
    if (a > b) [a, b] = [b, a];
    if (a <= lo && b >= hi) { resetRange(); return; }
    S.range = [a, b];
    Plotly.relayout(gd, { "xaxis.range": [a, b], "xaxis.autorange": false });
  }
  function resetRange() {
    S.range = null;
    const gd = $("mainChart");
    if (gd.layout) Plotly.relayout(gd, { "xaxis.autorange": true });
    else syncRange();
  }

  // ── İstatistik tablosu (görünen aralık) ─────────────────────────────────
  function describe(vals) {
    const v = vals.filter((x) => x != null && isFinite(x));
    if (!v.length) return null;
    const s = [...v].sort((a, b) => a - b), m = s.length >> 1;
    return { n: v.length, pos: v.filter((x) => x > 0).length / v.length, med: s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2,
      mean: v.reduce((a, b) => a + b, 0) / v.length, min: s[0], max: s[s.length - 1] };
  }
  function updateStats() {
    const k = cfg(), D = S.d.dates, [lo, hi] = visible();
    const inR = (i) => D[i] >= lo && D[i] <= hi;
    const diff = k.mode === "diff";
    const head = diff
      ? [L("TRY − para birimi", "TRY − currency"), L("TRY önde (gün)", "TRY ahead (days)"), L("Medyan fark", "Median gap"), L("Ortalama fark", "Mean gap"), L("En düşük", "Min"), L("En yüksek", "Max")]
      : [L("Para birimi", "Currency"), L("Pozitif", "Positive"), L("Medyan", "Median"), L("Ortalama", "Mean"), L("En düşük", "Min"), L("En yüksek", "Max"),
        L("Ort. faiz getirisi", "Mean interest leg"), L("Ort. kur değişimi", "Mean FX change"), L("TRY'yi geçtiği gün", "Days above TRY")];
    let h = `<thead><tr>${head.map((t) => `<th>${t}</th>`).join("")}</tr></thead><tbody>`;
    let nOpen = 0;
    for (const c of series(k)) {
      const rows = S.rows[c].filter((p) => p && inR(p.i));
      if (!rows.length) continue;
      nOpen = Math.max(nOpen, rows.length);
      const sw = `<span class="swatch" style="background:${COLOR[c]}"></span>`;
      const pol = rows.some((p) => p.pol) ? ` <span class="note">${L("BIS politika faizi içerir", "includes BIS policy rate")}</span>` : "";
      if (diff) {
        const g = rows.map((p) => { const t = S.rows.TRY[p.i]; return t && M(k, t) != null && M(k, p) != null ? M(k, t) - M(k, p) : null; });
        const st = describe(g);
        if (!st) continue;
        h += `<tr><td>${sw} TRY − ${c}${pol}</td><td>${pct(st.pos, 0)}</td><td>${ppt(st.med)}</td><td>${ppt(st.mean)}</td><td>${ppt(st.min)}</td><td>${ppt(st.max)}</td></tr>`;
      } else {
        const st = describe(rows.map((p) => M(k, p)));
        if (!st) continue;
        const gc = describe(rows.map((p) => (k.ann ? p.gcA : p.gc))), fx = describe(rows.map((p) => (k.ann ? p.fxA : p.fx)));
        const beat = c === "TRY" ? null : describe(rows.map((p) => (S.rows.TRY[p.i] ? (p.r > S.rows.TRY[p.i].r ? 1 : 0) : null)));
        h += `<tr><td>${sw} ${c} · ${esc(S.d.cur[c].rate)}${pol}</td><td>${pct(st.pos, 0)}</td><td>${pct(st.med)}</td><td>${pct(st.mean)}</td>` +
          `<td>${pct(st.min)}</td><td>${pct(st.max)}</td><td>${pct(gc && gc.mean)}</td><td>${pct(fx && fx.mean)}</td><td>${beat ? pct(beat.mean, 0) : "–"}</td></tr>`;
      }
    }
    $("statTable").innerHTML = h + "</tbody>";
    $("statNote").textContent = L(
      `Seçili aralık: ${fdate(lo)} – ${fdate(hi)} açılışlı ${nf(nOpen)} pozisyon. ${diff ? "“TRY önde” TRY getirisinin daha yüksek olduğu açılış günlerinin payıdır." : "Faiz getirisi hedef para biriminde vade boyunca biriken faizdir; kur değişimi pozitifse para birimi fonlama dövizine karşı değer kaybetmiştir."}${k.ann ? " Bütün getiri sütunları yıllıklandırılmıştır." : ""}`,
      `Selected range: ${nf(nOpen)} positions opened ${fdate(lo)} – ${fdate(hi)}. ${diff ? "“TRY ahead” is the share of opening days on which the TRY return was higher." : "The interest leg is the interest earned in the target currency over the holding period; a positive FX change means the currency lost value against the funding currency."}${k.ann ? " All return columns are annualised." : ""}`);
  }

  // ── Tablolar ──────────────────────────────────────────────────────────
  function convTable() {
    const D = S.d;
    let h = `<thead><tr><th>${L("Faiz", "Rate")}</th><th>${L("Kaynak", "Source")}</th><th>${L("Esas", "Convention")}</th><th>${L("İlk / son gözlem", "First / last observation")}</th></tr></thead><tbody>`;
    for (const [c, C] of Object.entries(D.cur)) {
      let extra = "";
      if (C.splice) extra = L(` (${fdate(C.splice.date)} öncesi ${C.splice.before_tr})`, ` (${C.splice.before_en} before ${fdate(C.splice.date)})`);
      h += `<tr><td>${c} · ${esc(C.rate)}${esc(extra)}</td><td>${esc(C.provider)}</td><td>${esc(isEN() ? C.conv_en : C.conv_tr)}</td><td>${C.first ? fdate(C.first) + " – " + fdate(C.last) : L("bağlı değil (BIS politika faizi)", "not connected (BIS policy rate)")}</td></tr>`;
    }
    for (const [f, F] of Object.entries(D.funding)) {
      h += `<tr><td>${f} · ${esc(F.rate)}</td><td>${L("ana çalışmanın verisi", "main study's data")}</td><td>${L("basit faiz", "simple")}, ACT/${F.basis}</td><td>${fdate(F.first)} – ${fdate(F.last)}</td></tr>`;
    }
    $("convTable").innerHTML = h + "</tbody>";
  }
  function statusTable() {
    const st = S.st;
    if (!st || !st.sources) { $("dataStatus").hidden = true; return; }
    const lab = { ok: L("güncel", "ok"), unavailable: L("alınamadı", "unavailable"), validation_failed: L("doğrulanamadı", "failed validation") };
    let h = `<thead><tr><th>${L("Veri seti", "Dataset")}</th><th>${L("Kaynak", "Source")}</th><th>${L("Son deneme", "Last attempt")}</th><th>${L("Son gözlem", "Latest observation")}</th><th>${L("Not", "Note")}</th></tr></thead><tbody>`;
    for (const s of st.sources) {
      const lasts = Object.values(s.coverage || {}).map((c) => c.last).filter(Boolean).sort();
      const cls = s.status === "ok" ? "status-ok" : "status-bad";
      h += `<tr><td>${esc(s.key)}</td><td>${esc(s.provider)}</td><td class="${cls}">${esc(lab[s.status] || s.status)}</td><td>${fdate(lasts[lasts.length - 1])}</td><td style="white-space:normal;text-align:left">${s.status === "ok" ? "" : esc(s.message || "")}</td></tr>`;
    }
    $("statusTable").innerHTML = h + "</tbody>";
  }

  function download() {
    const k = cfg(), D = S.d.dates, cols = ["open_date"];
    const [lo, hi] = S.range ? visible() : ["", "9999"];                 // seçili aralık varsa yalnızca o açılış günleri
    const list = series(k);
    for (const c of list) cols.push(...(k.mode === "ret" ? [`${c}_return`, `${c}_annualised`, `${c}_fx_change`, `${c}_policy_rate_used`] : [`TRY_minus_${c}_pp`]));
    const rows = [cols.join(",")];
    for (let i = 0; i < S.N; i++) {
      if (D[i] < lo || D[i] > hi) continue;
      const cells = [D[i]];
      let has = false;
      for (const c of list) {
        const v = value(k, c, i);
        if (v) has = true;
        if (k.mode === "ret") cells.push(v ? v.p.r.toFixed(6) : "", v && v.p.ann != null ? v.p.ann.toFixed(6) : "", v ? v.p.fx.toFixed(6) : "", v ? (v.pol ? 1 : 0) : "");
        else cells.push(v ? v.y.toFixed(4) : "");
      }
      if (has) rows.push(cells.join(","));
    }
    const blob = new Blob([rows.join("\n") + "\n"], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `carry_${k.mode === "ret" ? "returns" : "try_gap"}_${k.f}_${k.days}d${S.range ? `_${lo}_${hi}` : ""}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ── Arayüz ────────────────────────────────────────────────────────────
  function buildChecks() {
    // Henüz verisi gelmemiş para birimi (ör. yeni eklenen kaynak ilk çalışmadan önce) listelenmez
    const has = (c) => S.d.cur[c] && S.d.cur[c].idx.some((v) => v != null);
    $("curChecks").innerHTML = Object.keys(COLOR).filter(has).map((c) =>
      `<label><input type="checkbox" id="ck_${c}"${DEFAULT.includes(c) ? " checked" : ""}> <span class="swatch" style="background:${COLOR[c]}"></span>${c}</label>`).join("");
    for (const c of Object.keys(COLOR)) { const b = $("ck_" + c); if (b) b.addEventListener("change", () => { S.keepZoom = true; render(); S.keepZoom = false; }); }
  }
  /* Rezerv seçeneği: reserves.json'daki seriler (tahmin serisi yalnızca ana çalışmada yayımlandıysa gelir) */
  function renderResOptions() {
    const sel = $("resSeries"), box = $("resPick");
    const ser = (S.res && S.res.series) || {};
    const keys = ["gross", "net", "netExSwapEst"].filter((k) => ser[k] && ser[k].dates && ser[k].dates.length);
    if (!keys.length) { box.hidden = true; $("showRes").disabled = true; $("showRes").checked = false; return; }
    const cur = sel.value || safeGet("tlref-res") || "net";
    sel.innerHTML = keys.map((k) => `<option value="${k}">${esc(L(ser[k].label_tr, ser[k].label_en))}</option>`).join("");
    sel.value = keys.includes(cur) ? cur : (keys.includes("net") ? "net" : keys[0]);
    box.hidden = !$("showRes").checked;
    $("resDisclosure").hidden = !ser.netExSwapEst;
  }
  function applyLanguage() {
    document.documentElement.lang = LANG;
    $("langBtn").textContent = isEN() ? "Türkçe" : "English";
    if (!S.d) return;
    const m = S.d.meta, tl = S.d.cur.TRY;
    $("metaLine").textContent = L(
      `Değerleme günleri: ${fdate(m.start)} – ${fdate(m.end)} · Kurlar: ${m.fx_tr} · Son TLREF: ${fdate(tl.last)}`,
      `Valuation days: ${fdate(m.start)} – ${fdate(m.end)} · FX: ${m.fx_en} · Latest TLREF: ${fdate(tl.last)}`);
    renderResOptions();
    S.keepZoom = true; render(); S.keepZoom = false;
    convTable(); statusTable();
  }
  function segInit(id, after) {
    $(id).addEventListener("click", (ev) => {
      const b = ev.target.closest("button[role=radio]");
      if (!b) return;
      for (const x of $(id).querySelectorAll("button")) x.setAttribute("aria-checked", String(x === b));
      if (after) after();
      S.keepZoom = true; render(); S.keepZoom = false;
    });
  }

  async function init() {
    registerLocale();
    $("langBtn").addEventListener("click", () => { LANG = isEN() ? "tr" : "en"; safeSet("tlref-lang", LANG); applyLanguage(); });
    segInit("fSeg");
    segInit("modeSeg");
    segInit("annSeg");
    let t = null;
    $("days").addEventListener("input", () => { clearTimeout(t); t = setTimeout(render, 250); });
    $("dlMain").addEventListener("click", download);
    for (const id of ["dFrom", "dTo"]) $(id).addEventListener("change", applyRange);
    $("dAll").addEventListener("click", resetRange);
    $("showRes").addEventListener("change", () => { $("resPick").hidden = !$("showRes").checked; S.keepZoom = true; render(); S.keepZoom = false; });
    $("resSeries").addEventListener("change", () => { safeSet("tlref-res", $("resSeries").value); S.keepZoom = true; render(); S.keepZoom = false; });
    document.documentElement.lang = LANG;
    try {
      // Rezerv dosyası isteğe bağlıdır: yüklenemezse seçenek kapanır, carry grafiği etkilenmez
      const opt = (url) => fetch(url, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      const [d, st, res] = await Promise.all([
        fetch("data/em_carry.json", { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }),
        opt("data/em_status.json"), opt("data/reserves.json"),
      ]);
      S.d = d; S.st = st; S.N = d.dates.length;
      S.res = res && res.series && res.series.net ? res : null;
      buildChecks();
      applyLanguage();
    } catch (err) {
      $("metaLine").textContent = L("Veri yüklenemedi.", "Data could not be loaded.");
      $("mainChart").innerHTML = `<p class="chart-msg">${L("Veri yüklenemedi.", "Data could not be loaded.")}</p>`;
    }
  }
  init();
})();
