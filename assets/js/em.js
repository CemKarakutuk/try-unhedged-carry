/* EM gecelik faiz farkları — grafik ve tablolar
 * Veri: data/em_spreads.json (scripts/update_em.py), data/em_status.json (scripts/fetch_em.py)
 * Fark = EM faizi (sürekli bileşik, 365) − fonlama faizi (aynı esas), yüzde puan.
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
  const nf = (x, d = 2) => (x == null || !isFinite(x)) ? "–"
    : x.toLocaleString(isEN() ? "en-US" : "tr-TR", { minimumFractionDigits: d, maximumFractionDigits: d });
  const pp = (x) => (x == null || !isFinite(x)) ? "–" : (x < 0 ? "−" : "") + nf(Math.abs(x)) + L(" puan", " pp");
  const pr = (x) => (x == null || !isFinite(x)) ? "–" : isEN() ? (x < 0 ? "−" : "") + nf(Math.abs(x)) + "%" : (x < 0 ? "−%" : "%") + nf(Math.abs(x));
  const fdate = (s) => !s ? "–" : isEN()
    ? +s.slice(8, 10) + " " + MONTHS_EN[+s.slice(5, 7) - 1] + " " + s.slice(0, 4)
    : s.slice(8, 10) + "." + s.slice(5, 7) + "." + s.slice(0, 4);
  const esc = (s) => String(s).replace(/[&<>"]/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m]));
  const S = { d: null, st: null };
  const sel = (id) => document.querySelector(`#${id} [aria-checked=true]`).dataset.c;

  function spreadArrays(e, f) {
    const E = S.d.em[e], F = S.d.funding[f], n = S.d.dates.length;
    const mkt = new Array(n).fill(null), pol = new Array(n).fill(null);
    for (let i = 0; i < n; i++) {
      const a = E.cc[i], b = F.cc[i];
      if (a == null || b == null) continue;
      const v = Math.round((a - b) * 1e4) / 1e4;
      if (E.src[i] === "m") mkt[i] = v; else if (E.src[i] === "p") pol[i] = v;
    }
    // join the two dashed/solid pieces visually at the switch points
    for (let i = 1; i < n; i++) {
      if (pol[i] != null && mkt[i - 1] != null) pol[i - 1] = mkt[i - 1];
      if (mkt[i] != null && pol[i - 1] != null && pol[i] == null) pol[i] = mkt[i];
    }
    return { mkt, pol };
  }

  function draw() {
    const e = sel("emSeg"), f = sel("fSeg"), D = S.d, E = D.em[e], F = D.funding[f];
    const { mkt, pol } = spreadArrays(e, f);
    const ink = css("--ink"), rule = css("--rule"), grid = css("--grid-minor") || "#e2e5e8";
    const traces = [];
    const connected = !!E.first;                 // market series available at all?
    if (connected) traces.push({ x: D.dates, y: mkt, type: "scatter", mode: "lines", name: L("Fark", "Spread"),
      line: { color: css("--accent"), width: 1.8 }, connectgaps: false,
      hovertemplate: `%{x|%d.%m.%Y}<br>${L("Fark", "Spread")}: %{y:.2f} ${L("puan", "pp")}<extra></extra>` });
    if (pol.some((v) => v != null)) {
      traces.push({ x: D.dates, y: pol, type: "scatter", mode: "lines", name: L("Fark (politika faizi, BIS)", "Spread (policy rate, BIS)"),
        line: { color: css("--accent"), width: 1.6, dash: "dash" }, opacity: 0.75, connectgaps: false,
        hovertemplate: `%{x|%d.%m.%Y}<br>${L("Fark (politika faizi)", "Spread (policy rate)")}: %{y:.2f}<extra></extra>` });
    }
    if ($("showLegs").checked) {
      traces.push({ x: D.dates, y: E.cc, type: "scatter", mode: "lines", name: `${e} · ${E.rate}`,
        line: { color: css("--tl") || "#7a4fa3", width: 1.2 }, hovertemplate: `%{y:.2f}%<extra>${e}</extra>` });
      traces.push({ x: D.dates, y: F.cc, type: "scatter", mode: "lines", name: `${f} · ${F.rate}`,
        line: { color: css("--fx") || "#8a939c", width: 1.2 }, hovertemplate: `%{y:.2f}%<extra>${f}</extra>` });
    }
    if ($("showPolicy").checked && E.policyCc && (connected || $("showLegs").checked)) {
      const legs = $("showLegs").checked;
      // with both rates shown: the policy rate itself; otherwise: policy rate minus the funding rate
      const y = E.policyCc.map((v, i) => (v == null ? null : legs ? v : (F.cc[i] == null ? null : Math.round((v - F.cc[i]) * 1e4) / 1e4)));
      traces.push({ x: D.dates, y, type: "scatter", mode: "lines",
        name: legs ? L(`${e} politika faizi (BIS)`, `${e} policy rate (BIS)`) : L(`Politika faizi − ${F.rate} (BIS)`, `Policy rate − ${F.rate} (BIS)`),
        line: { color: css("--real") || "#e67e22", width: 1.1, dash: "dot" }, hovertemplate: `%{y:.2f}<extra>BIS</extra>` });
    }
    const layout = {
      paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "rgba(0,0,0,0)",
      font: { family: css("--sans") || "IBM Plex Sans, sans-serif", color: ink, size: 12.5 },
      margin: { l: 58, r: 18, t: 34, b: 40 }, hovermode: "x unified",
      hoverlabel: { bgcolor: "#ffffff", bordercolor: rule, font: { color: ink, size: 12.5 } },
      legend: { orientation: "h", x: 0, y: 1.08, font: { color: ink, size: 12.5 } },
      xaxis: { type: "date", gridcolor: grid, linecolor: rule, showspikes: false },
      yaxis: { gridcolor: grid, zeroline: true, zerolinecolor: css("--muted"), zerolinewidth: 1, ticksuffix: "",
        title: { text: $("showLegs").checked ? L("% / puan", "% / pp") : L("Fark (yüzde puan)", "Spread (percentage points)"),
          font: { color: css("--muted"), size: 12 } } },
    };
    Plotly.react($("emChart"), traces, layout, { responsive: true, displaylogo: false,
      modeBarButtonsToRemove: ["select2d", "lasso2d", "autoScale2d"], locale: isEN() ? "en" : "tr" });
    const emName = connected ? E.rate : L("politika faizi (BIS)", "policy rate (BIS)");
    $("chartTitle").textContent = `${e} ${emName} − ${f} ${F.rate}`;
    $("caption").textContent = connected ? L(
      `${E.provider} ${E.rate} (${E.conv_tr}) eksi ${F.rate}; ikisi de sürekli bileşik, 365 gün esasına çevrildi.`,
      `${E.provider} ${E.rate} (${E.conv_en}) minus ${F.rate}; both converted to continuously compounded, 365-day basis.`) : L(
      `${E.rate} henüz bağlı değil. Yerine BIS politika faizi (${E.conv_tr}) eksi ${F.rate} gösterilir; bu bir piyasa gecelik faizi değildir.`,
      `${E.rate} is not connected yet. The BIS policy rate (${E.conv_en}) minus ${F.rate} is shown instead; it is not a market overnight rate.`);
    stats(mkt, pol, e);
  }

  function stats(mkt, pol, e) {
    const D = S.d, n = D.dates.length;
    const v = (i) => (mkt[i] != null ? mkt[i] : pol[i]);
    let last = -1;
    for (let i = n - 1; i >= 0; i--) if (v(i) != null) { last = i; break; }
    if (last < 0) { $("stats").innerHTML = `<div class="row">${L("Veri yok.", "No data.")}</div>`; return; }
    const cut = D.dates[last].replace(/^(\d{4})/, (y) => String(+y - 1));
    let sum1 = 0, c1 = 0, sumA = 0, cA = 0, mn = Infinity, mx = -Infinity, imn = -1, imx = -1;
    for (let i = 0; i <= last; i++) {
      const x = mkt[i];                       // statistics use market fixings only
      if (x == null) continue;
      sumA += x; cA++;
      if (D.dates[i] > cut) { sum1 += x; c1++; }
      if (x < mn) { mn = x; imn = i; }
      if (x > mx) { mx = x; imx = i; }
    }
    const polNote = mkt[last] == null ? ` <span class="ctl-hint">(${L("politika faizi, BIS", "policy rate, BIS")})</span>` : "";
    $("stats").innerHTML = `
      <div class="row"><span class="k">${L("Son", "Latest")} (${fdate(D.dates[last])})</span><b>${pp(v(last))}</b>${polNote}</div>
      <div class="row"><span class="k">${L("Son 12 ay ortalaması", "Last 12-month average")}</span><b>${c1 ? pp(sum1 / c1) : "–"}</b></div>
      <div class="row"><span class="k">${L("2019'dan bu yana ortalama", "Average since 2019")}</span><b>${cA ? pp(sumA / cA) : "–"}</b></div>
      <div class="row"><span class="k">${L("En düşük / en yüksek", "Minimum / maximum")}</span><b>${imn >= 0 ? pp(mn) + " (" + fdate(D.dates[imn]) + ")" : "–"}</b><b>${imx >= 0 ? pp(mx) + " (" + fdate(D.dates[imx]) + ")" : "–"}</b></div>
      ${cA ? "" : `<div class="row ctl-hint">${L("Bu para birimi için piyasa faizi henüz bağlı değil; istatistikler hesaplanmadı.", "The market rate for this currency is not connected yet; no statistics computed.")}</div>`}`;
  }

  function latestTable() {
    const D = S.d, n = D.dates.length, F = ["USD", "EUR", "GBP", "JPY"];
    const lastIdx = (arr) => { for (let i = n - 1; i >= 0; i--) if (arr[i] != null) return i; return -1; };
    let h = `<thead><tr><th>${L("Para birimi", "Currency")}</th><th>${L("Gecelik faiz", "Overnight rate")}</th><th>${L("Kote", "Quoted")}</th><th>${L("Tarih", "Date")}</th>`;
    for (const f of F) h += `<th>− ${esc(D.funding[f].rate)}</th>`;
    h += "</tr></thead><tbody>";
    for (const [e, E] of Object.entries(D.em)) {
      const i = lastIdx(E.cc);
      const flag = i >= 0 && E.src[i] === "p" ? ` <span class="ctl-hint">BIS</span>` : "";
      h += `<tr><td>${e} · ${esc(E.rate)}${flag}</td><td>${i >= 0 ? pr(E.cc[i]) : "–"}</td><td>${i >= 0 ? pr(E.native[i]) : "–"}</td><td>${i >= 0 ? fdate(D.dates[i]) : "–"}</td>`;
      for (const f of F) {
        const fc = D.funding[f].cc;
        let j = -1;                                   // latest day on which both rates exist
        for (let k = i; k >= 0; k--) if (E.cc[k] != null && fc[k] != null) { j = k; break; }
        h += `<td>${j >= 0 ? pp(E.cc[j] - fc[j]) + ` <span class="ctl-hint">${fdate(D.dates[j]).replace(/ \d{4}$|\.\d{4}$/, "")}</span>` : "–"}</td>`;
      }
      h += "</tr>";
    }
    $("latestTable").innerHTML = h + "</tbody>";
    $("latestCap").textContent = L(
      "Faiz sütunları o para biriminin son faiz gününe aittir. Her fark, iki faizin de bulunduğu son günü kullanır (küçük yazılan tarih); fonlama faizleri bir iş günü gecikmeyle yayımlanır. Faizler sürekli bileşik, 365 gün esasında; “Kote” sütunu yayımlanan değerdir.",
      "Rate columns refer to that currency's latest rate date. Each spread uses the latest day on which both rates exist (small date); funding rates are published with a one-business-day lag. Rates are continuously compounded on a 365-day basis; the “Quoted” column is the published value.");
  }

  function convTable() {
    const D = S.d;
    let h = `<thead><tr><th>${L("Faiz", "Rate")}</th><th>${L("Kaynak", "Source")}</th><th>${L("Esas", "Convention")}</th><th>${L("İlk / son gözlem", "First / last observation")}</th></tr></thead><tbody>`;
    for (const [e, E] of Object.entries(D.em)) {
      let extra = "";
      if (E.splice) extra = L(` (${fdate(E.splice.date)} öncesi ${E.splice.before_tr})`, ` (${E.splice.before_en} before ${fdate(E.splice.date)})`);
      h += `<tr><td>${e} · ${esc(E.rate)}${esc(extra)}</td><td>${esc(E.provider)}</td><td>${esc(isEN() ? E.conv_en : E.conv_tr)}</td><td>${E.first ? fdate(E.first) + " – " + fdate(E.last) : L("bağlı değil (BIS politika faizi)", "not connected (BIS policy rate)")}</td></tr>`;
    }
    for (const [f, F] of Object.entries(D.funding)) {
      h += `<tr><td>${f} · ${esc(F.rate)}</td><td>${L("ana çalışmanın verisi", "main study's data")}</td><td>${L("basit faiz", "simple")}, ACT/${F.basis}</td><td>${L("son", "last")} ${fdate(F.last)}</td></tr>`;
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
      h += `<tr><td>${esc(s.key)}</td><td>${esc(s.provider)}</td><td class="${cls}">${esc(lab[s.status] || s.status)}</td><td>${fdate(lasts[lasts.length - 1])}</td><td class="flag" style="white-space:normal;text-align:left">${s.status === "ok" ? "" : esc(s.message || "")}</td></tr>`;
    }
    $("statusTable").innerHTML = h + "</tbody>";
  }

  function downloadChart() {
    const e = sel("emSeg"), f = sel("fSeg"), D = S.d, E = D.em[e], F = D.funding[f];
    const rows = [["date", `${e}_${E.rate}_quoted_pct`, `${e}_cc365_pct`, `${f}_${F.rate}_cc365_pct`, "spread_pp", "em_source"].join(",")];
    for (let i = 0; i < D.dates.length; i++) {
      const a = E.cc[i], b = F.cc[i];
      rows.push([D.dates[i], E.native[i] ?? "", a ?? "", b ?? "", a != null && b != null ? (a - b).toFixed(4) : "",
        { m: "market", p: "bis_policy", "-": "" }[E.src[i]]].join(","));
    }
    const blob = new Blob([rows.join("\n") + "\n"], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `em_spread_${e}_${f}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function applyLanguage() {
    document.documentElement.lang = LANG;
    $("langBtn").textContent = isEN() ? "Türkçe" : "English";
    if (!S.d) return;
    $("metaLine").textContent = L(
      `Veri: ${fdate(S.d.meta.start)} – ${fdate(S.d.meta.end)} · Esas: ${S.d.meta.basis_tr}`,
      `Data: ${fdate(S.d.meta.start)} – ${fdate(S.d.meta.end)} · Basis: ${S.d.meta.basis_en}`);
    draw(); latestTable(); convTable(); statusTable();
  }

  function segInit(id) {
    $(id).addEventListener("click", (ev) => {
      const b = ev.target.closest("button[role=radio]");
      if (!b) return;
      for (const x of $(id).querySelectorAll("button")) x.setAttribute("aria-checked", String(x === b));
      draw();
    });
  }

  async function init() {
    $("langBtn").addEventListener("click", () => { LANG = isEN() ? "tr" : "en"; safeSet("tlref-lang", LANG); applyLanguage(); });
    segInit("emSeg"); segInit("fSeg");
    $("showLegs").addEventListener("change", draw);
    $("showPolicy").addEventListener("change", draw);
    $("dlChart").addEventListener("click", downloadChart);
    document.documentElement.lang = LANG;
    try {
      const [d, st] = await Promise.all([
        fetch("data/em_spreads.json", { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }),
        fetch("data/em_status.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ]);
      S.d = d; S.st = st;
      applyLanguage();
    } catch (err) {
      $("metaLine").textContent = L("Veri yüklenemedi.", "Data could not be loaded.");
      $("emChart").innerHTML = `<p class="chart-msg">${L("Veri yüklenemedi.", "Data could not be loaded.")}</p>`;
    }
  }
  init();
})();
