"""Emerging-market overnight spread dataset.

Reads the EM overnight rates and FX in data/raw/ (scripts/fetch_em.py) and the
funding rates in data/store/ (SOFR, €STR, SONIA, TONA; scripts/fetch_data.py) and
writes data/em_spreads.json (read by em.html) and data/em_spreads.csv.

Spread = EM overnight rate − funding overnight rate, both first converted to one
basis: continuously compounded, per calendar year of 365 days (% p.a.):

  simple rate r (%) quoted ACT/B   cc = 365 · ln(1 + r / (100·B))      one calendar day of accrual
  Selic (252 business days)        cc = ln(1 + r / 100)                 252 business days ≈ one year

    BRL  Selic                    252 business-day compounding
    MXN  TIIE de Fondeo           ACT/360 (before its first value: Banxico bank funding rate)
    ZAR  ZARONIA / SABOR          ACT/365 (SABOR before the first ZARONIA value)
    COP  IBR overnight, nominal   ACT/360
    HUF  HUFONIA                  ACT/360
    IDR  INDONIA                  ACT/360
    INR  WACR (call money)        ACT/365 (RBI weighted average call rate)
    USD SOFR, EUR €STR ACT/360;  GBP SONIA, JPY TONA ACT/365

Holidays: every series is placed on a calendar-day grid and carried forward from
its OWN last fixing (an overnight rate applies until the next fixing in its own
market), for at most FFILL_LIMIT calendar days and never past its last
observation. A day with no market value within that limit falls back to the BIS
policy rate of that currency and is flagged ("p"); otherwise it stays empty.

FX: ECB reference rates per EUR; USD/GBP/JPY crosses through the euro. COP: TRM
(COP per USD) moved from the day it is valid to the business day it was set
(start of its validity − 1 day), times the ECB USD per EUR rate of that day.

Exit code 1 (and nothing written) if the result fails the plausibility checks.
"""
from __future__ import annotations

import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd

import store

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
STORE = ROOT / "data" / "store"
OUT_JSON = ROOT / "data" / "em_spreads.json"
OUT_CSV = ROOT / "data" / "em_spreads.csv"

START = pd.Timestamp("2019-01-01")
FFILL_LIMIT = 10          # calendar days a fixing may be carried over holidays (e.g. Lebaran, Carnival)

EM = {
    "BRL": {"file": "brl.csv", "rate": "Selic", "basis": 252, "provider": "Banco Central do Brasil",
            "conv_tr": "252 iş günü bileşik", "conv_en": "252 business-day compounding"},
    "MXN": {"file": "mxn.csv", "rate": "TIIE de Fondeo", "basis": 360, "provider": "Banco de México",
            "conv_tr": "basit faiz, ACT/360", "conv_en": "simple, ACT/360"},
    "ZAR": {"file": "zar.csv", "rate": "ZARONIA", "basis": 365, "provider": "South African Reserve Bank",
            "conv_tr": "basit faiz, ACT/365", "conv_en": "simple, ACT/365"},
    "COP": {"file": "cop.csv", "rate": "IBR overnight", "basis": 360, "provider": "Banco de la República",
            "conv_tr": "nominal, ACT/360", "conv_en": "nominal, ACT/360"},
    "HUF": {"file": "huf.csv", "rate": "HUFONIA", "basis": 360, "provider": "Magyar Nemzeti Bank",
            "conv_tr": "basit faiz, ACT/360", "conv_en": "simple, ACT/360"},
    "IDR": {"file": "idr.csv", "rate": "INDONIA", "basis": 360, "provider": "Bank Indonesia",
            "conv_tr": "basit faiz, ACT/360", "conv_en": "simple, ACT/360"},
    "INR": {"file": "inr.csv", "rate": "WACR (call money)", "basis": 365, "provider": "Reserve Bank of India",
            "conv_tr": "basit faiz, ACT/365", "conv_en": "simple, ACT/365"},
}
FUNDING = {
    "USD": {"file": "sofr.csv", "rate": "SOFR", "basis": 360},
    "EUR": {"file": "estr.csv", "rate": "€STR", "basis": 360},
    "GBP": {"file": "sonia.csv", "rate": "SONIA", "basis": 365},
    "JPY": {"file": "tona.csv", "rate": "TONA", "basis": 365},
}
FX_ECB = ["BRL", "MXN", "ZAR", "HUF", "IDR", "INR", "USD", "GBP", "JPY"]


def to_cc(r: pd.Series, basis: int) -> pd.Series:
    """Percent p.a. in the native convention -> continuously compounded ACT/365, percent p.a."""
    if basis == 252:
        return 100.0 * np.log1p(r / 100.0)
    return 100.0 * 365.0 * np.log1p(r / (100.0 * basis))


def on_grid(s: pd.Series, grid: pd.DatetimeIndex, limit: int = FFILL_LIMIT) -> pd.Series:
    """Carry each fixing forward on the calendar grid, never past the series' last observation."""
    s = s.dropna()
    s = s[~s.index.duplicated(keep="last")].sort_index()
    if s.empty:
        return pd.Series(np.nan, index=grid)
    out = s.reindex(grid.union(s.index)).ffill(limit=limit).reindex(grid)
    out[out.index > s.index[-1]] = np.nan
    return out


def read_raw(name: str, cols: list[str] | None = None) -> pd.DataFrame:
    p = RAW / name
    return store.read(p, cols) if p.exists() else store.read(p, cols or [])


def market_series(ccy: str) -> tuple[pd.Series, dict]:
    """Market overnight rate in native units on its own fixing dates, plus notes."""
    note = {}
    if ccy == "MXN":
        df = read_raw("mxn.csv", ["tiie_fondeo", "fondeo_bancario"])
        t, f = df["tiie_fondeo"].dropna(), df["fondeo_bancario"].dropna()
        s = pd.concat([f[f.index < t.index[0]], t]) if not t.empty else f
        if not t.empty and not f.empty and f.index[0] < t.index[0]:
            note["splice"] = {"date": t.index[0].strftime("%Y-%m-%d"),
                              "before_tr": "Banxico banka fonlama faizi", "before_en": "Banxico bank funding rate"}
        return s, note
    if ccy == "ZAR":
        df = read_raw("zar.csv", ["zaronia", "sabor"])
        z, b = df["zaronia"].dropna(), df["sabor"].dropna()
        if z.empty:
            return b, note
        s = pd.concat([b[b.index < z.index[0]], z])
        both = pd.concat([z, b], axis=1, join="inner")
        note["splice"] = {"date": z.index[0].strftime("%Y-%m-%d"), "before_tr": "SABOR", "before_en": "SABOR",
                          "overlap_days": int(len(both)),
                          "mean_zaronia_minus_sabor_pp": round(float((both.iloc[:, 0] - both.iloc[:, 1]).mean()), 4)
                          if len(both) else None}
        return s, note
    return read_raw(EM[ccy]["file"], ["rate"])["rate"].dropna(), note


def trm_by_trade_date(trm: pd.Series) -> pd.Series:
    """TRM valid on day t is set on the previous business day: shift each validity block
    (run of equal values on consecutive days) to the day before it starts."""
    trm = trm.dropna().sort_index()
    if trm.empty:
        return trm
    new_block = (trm != trm.shift()) | (trm.index.to_series().diff() != pd.Timedelta(days=1))
    starts = trm[new_block]
    out = pd.Series(starts.values, index=starts.index - pd.Timedelta(days=1))
    return out[out.index >= START - pd.Timedelta(days=1)]


def build() -> tuple[dict, pd.DataFrame, list[str], list[str]]:
    warnings, errors = [], []
    bis = read_raw("bis_cbpol.csv")
    em_raw, em_notes = {}, {}
    for c in EM:
        s, note = market_series(c)
        em_raw[c], em_notes[c] = s, note
    fund_raw = {c: store.read(STORE / f["file"], ["rate"])["rate"].dropna() for c, f in FUNDING.items()}
    fx = read_raw("fx_ecb.csv", FX_ECB)
    trm = read_raw("cop_trm.csv", ["trm"])["trm"]

    lasts = [s.index[-1] for s in em_raw.values() if not s.empty]
    if not lasts:
        return {}, pd.DataFrame(), [], ["no EM market data at all"]
    end = max(lasts)
    grid = pd.date_range(START, end, freq="D")
    n = len(grid)

    out_em, csv = {}, {"date": grid.strftime("%Y-%m-%d")}
    for c, spec in EM.items():
        m = on_grid(em_raw[c], grid)
        pol = on_grid(bis[c], grid) if c in bis else pd.Series(np.nan, index=grid)
        use_pol = m.isna() & pol.notna()
        if not em_raw[c].empty:                     # fallback fills gaps, not the time before the market series
            use_pol &= grid >= em_raw[c].index[0]
        native = m.where(~use_pol, pol)
        cc = to_cc(native, spec["basis"])
        src = np.where(m.notna(), "m", np.where(use_pol, "p", "-"))
        n_pol = int(use_pol.sum())
        if n_pol:
            warnings.append(f"{c}: {n_pol} day(s) use the BIS policy rate (no market fixing within {FFILL_LIMIT} days)")
        # plausibility: market rate vs policy rate
        both = pd.concat([m, pol], axis=1).dropna()
        if len(both):
            far = (both.iloc[:, 0] - both.iloc[:, 1]).abs() > 3.0
            if far.mean() > 0.02:
                warnings.append(f"{c}: market overnight rate differs from the policy rate by >3 pp on "
                                f"{int(far.sum())} of {len(both)} days")
        if cc.notna().any() and ((cc < -5) | (cc > 150)).any():
            errors.append(f"{c}: normalised rate outside [-5, 150]")
        first_m = em_raw[c].index[0].strftime("%Y-%m-%d") if not em_raw[c].empty else None
        last_m = em_raw[c].index[-1].strftime("%Y-%m-%d") if not em_raw[c].empty else None
        out_em[c] = {
            "rate": spec["rate"], "provider": spec["provider"], "basis": spec["basis"],
            "conv_tr": spec["conv_tr"], "conv_en": spec["conv_en"],
            "first": first_m, "last": last_m, "policyDays": n_pol, **em_notes[c],
            "native": [None if pd.isna(v) else round(float(v), 4) for v in native],
            "cc": [None if pd.isna(v) else round(float(v), 4) for v in cc],
            "src": "".join(src),
            "policyCc": [None if pd.isna(v) else round(float(v), 4) for v in to_cc(pol, spec["basis"])],
        }
        csv[f"{c}_native"] = native.values
        csv[f"{c}_cc"] = cc.values
        csv[f"{c}_src"] = src

    out_f = {}
    for c, spec in FUNDING.items():
        s = on_grid(fund_raw[c], grid)
        cc = to_cc(s, spec["basis"])
        out_f[c] = {"rate": spec["rate"], "basis": spec["basis"],
                    "last": fund_raw[c].index[-1].strftime("%Y-%m-%d") if not fund_raw[c].empty else None,
                    "cc": [None if pd.isna(v) else round(float(v), 4) for v in cc]}
        csv[f"{c}_cc"] = cc.values

    for e in EM:
        for f in FUNDING:
            csv[f"spread_{e}_{f}"] = pd.Series(csv[f"{e}_cc"]) - pd.Series(csv[f"{f}_cc"])

    fx_eur = {}
    for c in FX_ECB:
        fx_eur[c] = on_grid(fx[c], grid) if c in fx else pd.Series(np.nan, index=grid)
    cop_trade = trm_by_trade_date(trm)
    usd_eur_trade = fx["USD"].reindex(cop_trade.index) if "USD" in fx else pd.Series(dtype="float64")
    fx_eur["COP"] = on_grid((cop_trade * usd_eur_trade).dropna(), grid)
    for c, s in fx_eur.items():
        csv[f"{c}_per_EUR"] = s.values
        if s.notna().any() and (s.dropna() <= 0).any():
            errors.append(f"FX {c}: non-positive rate")

    # coverage requirements
    for c in ("BRL", "ZAR", "COP", "HUF", "IDR"):
        if out_em[c]["first"] is None or out_em[c]["first"] > "2019-01-10":
            errors.append(f"{c}: market data must start in early January 2019 (first = {out_em[c]['first']})")
    for c in ("USD", "EUR", "GBP", "JPY"):
        if out_f[c]["last"] is None:
            errors.append(f"funding {c}: no data")

    js = {
        "meta": {
            "generated": datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
            "start": grid[0].strftime("%Y-%m-%d"), "end": grid[-1].strftime("%Y-%m-%d"),
            "ffillLimitDays": FFILL_LIMIT,
            "basis_tr": "Sürekli bileşik, 365 gün, yıllık %", "basis_en": "Continuously compounded, 365-day year, % p.a.",
            "warnings": warnings,
        },
        "dates": list(grid.strftime("%Y-%m-%d")),
        "em": out_em, "funding": out_f,
        "fxEur": {c: [None if pd.isna(v) else float(f"{v:.6g}") for v in s] for c, s in fx_eur.items()},
    }
    for k, v in js["em"].items():
        if len(v["cc"]) != n or len(v["src"]) != n:
            errors.append(f"{k}: array length mismatch")
    return js, pd.DataFrame(csv), warnings, errors


def main() -> int:
    js, csv, warnings, errors = build()
    for w in warnings:
        print(f"warning: {w}")
    if errors:
        for e in errors:
            print(f"::error::{e}")
        print("EM spread dataset NOT written (previous file kept).")
        return 1
    ch_j = store.write_json_if_changed(OUT_JSON, js, volatile=("generated",), ensure_ascii=False, separators=(",", ":"))
    ch_c = store.write_if_changed(OUT_CSV, csv.to_csv(index=False, float_format="%.6g", lineterminator="\n"))
    print(f"em_spreads: {len(js['dates'])} days {js['meta']['start']} .. {js['meta']['end']}"
          f"{' (json updated)' if ch_j else ''}{' (csv updated)' if ch_c else ''}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
