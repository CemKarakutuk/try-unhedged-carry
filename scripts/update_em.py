"""TRY vs emerging-market unhedged carry dataset.

Reads the overnight rates and FX in data/raw/ (scripts/fetch_em.py), TLREF and the
funding rates in data/store/ (scripts/fetch_data.py) and writes data/em_carry.json
(read by em.html) and data/em_carry.csv.

The page computes, for every opening day, the gross return of borrowing one unit of
the funding currency F overnight, converting it into the target currency C, earning
C's overnight rate and converting back after n days - the same position as the TRY
study, for TRY and nine other currencies:

    R = S0 / S1 · I_C(t1) / I_C(t0) − I_F(t1) / I_F(t0)        S = units of C per unit of F

Accrual index of each overnight rate, on its OWN fixing dates (the rate of trade date
d_i applies until the next fixing, so holidays of each market are handled by that
market's own calendar):
    simple ACT/B     I(d_{i+1}) = I(d_i) · (1 + r_i/100 · (d_{i+1} − d_i)/B)   (update_data.accrual_index)
    Selic (252 bd)   I(d_{i+1}) = I(d_i) · (1 + r_i/100)^(1/252)               one Brazilian business day per fixing
A valuation day between fixings accrues from the last fixing; at most FFILL_LIMIT
calendar days past a series' last fixing, never further.

    TRY  TLREF                 ACT/365   Borsa İstanbul (CBRT EVDS)
    BRL  Selic                 252 business-day compounding
    MXN  TIIE de Fondeo        ACT/360 (before its first value: Banxico bank funding rate)
    ZAR  ZARONIA / SABOR       ACT/365 (SABOR before the first ZARONIA value)
    COP  IBR overnight         nominal, ACT/360
    HUF  HUFONIA               ACT/360
    IDR  INDONIA               ACT/360
    INR  WACR (call money)     ACT/365
    PLN  WIRON                 ACT/365 (GPW Benchmark; BIS policy rate until the first WIRON value)
    CZK  CZEONIA               ACT/360
    funding: SOFR, €STR ACT/360; SONIA, TONA ACT/365 (as in the TRY study)

Gaps longer than FFILL_LIMIT days after a series has started (and a series that is
not connected at all) use the BIS policy rate as the
fixing; every such day is flagged so the page can mark the positions that use it.

FX: ECB euro reference rates (14:10 CET, TARGET days) for every currency, including
TRY, so all ten legs use one fixing; crosses through the euro. Valuation days are
the ECB fixing days. COP is not an ECB currency: the BanRep TRM (COP per USD) is moved
from the day it is valid to the business day it was set; on Colombian holidays the last
TRM is carried (at most FFILL_LIMIT days). It is then multiplied by the ECB USD rate of
the valuation day.
Note: the TRY study itself uses CBRT buying/selling rates; here TRY uses the ECB mid
rate so that it is computed exactly like the other currencies (no FX spread for any).

Each series also carries "rates": the overnight fixing in force on every valuation day
(percent per year, as published; BIS policy rate where flagged), used by risk.html for
the carry-to-volatility ratio.

Exit code 1 (and nothing written) if the result fails the plausibility checks.
"""
from __future__ import annotations

import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd

import store
import tlref_gaps
from update_data import accrual_index

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
STORE = ROOT / "data" / "store"
OUT_JSON = ROOT / "data" / "em_carry.json"
OUT_CSV = ROOT / "data" / "em_carry.csv"

START = pd.Timestamp("2019-01-01")
FFILL_LIMIT = 10          # calendar days a fixing may be carried over holidays (e.g. Lebaran, Carnival)

CUR = {
    "TRY": {"file": None, "rate": "TLREF", "basis": 365, "provider": "Borsa İstanbul (TCMB EVDS)",
            "conv_tr": "basit faiz, ACT/365", "conv_en": "simple, ACT/365"},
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
    "INR": {"file": "inr.csv", "rate": "WACR", "basis": 365, "provider": "Reserve Bank of India",
            "conv_tr": "basit faiz, ACT/365", "conv_en": "simple, ACT/365"},
    "PLN": {"file": "pln.csv", "rate": "WIRON", "basis": 365, "provider": "GPW Benchmark",
            "conv_tr": "basit faiz, ACT/365", "conv_en": "simple, ACT/365"},
    "CZK": {"file": "czk.csv", "rate": "CZEONIA", "basis": 360, "provider": "Česká národní banka",
            "conv_tr": "basit faiz, ACT/360", "conv_en": "simple, ACT/360"},
}
FUNDING = {
    "USD": {"file": "sofr.csv", "rate": "SOFR", "basis": 360},
    "EUR": {"file": "estr.csv", "rate": "€STR", "basis": 360},
    "GBP": {"file": "sonia.csv", "rate": "SONIA", "basis": 365},
    "JPY": {"file": "tona.csv", "rate": "TONA", "basis": 365},
}
FX_ECB = ["TRY", "BRL", "MXN", "ZAR", "HUF", "IDR", "INR", "PLN", "CZK", "USD", "GBP", "JPY"]


def read_raw(name: str, cols: list[str] | None = None) -> pd.DataFrame:
    p = RAW / name
    return store.read(p, cols) if p.exists() else store.read(p, cols or [])


def market_series(ccy: str) -> tuple[pd.Series, dict]:
    """Market overnight rate in native units on its own fixing dates, plus notes."""
    note = {}
    if ccy == "TRY":
        s = store.read(STORE / "evds_tlref.csv", ["TP_BISTTLREF_ORAN"])["TP_BISTTLREF_ORAN"].dropna()
        return tlref_gaps.fill(s), note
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
        note["splice"] = {"date": z.index[0].strftime("%Y-%m-%d"), "before_tr": "SABOR", "before_en": "SABOR"}
        return s, note
    if CUR[ccy]["file"] is None:                      # policy rate only
        return pd.Series(dtype="float64", index=pd.DatetimeIndex([], name="date")), note
    return read_raw(CUR[ccy]["file"], ["rate"])["rate"].dropna(), note


def with_policy_fallback(m: pd.Series, pol: pd.Series, basis: int) -> tuple[pd.Series, pd.Series]:
    """Market fixings, plus BIS policy-rate fixings on days that no market fixing covers
    within FFILL_LIMIT days (after the market series has started, or everywhere if the
    market series is missing). Returns (fixings, is_policy flag on the fixing dates)."""
    m = m[m.index >= START - pd.Timedelta(days=FFILL_LIMIT)].sort_index()
    pol = pol.dropna()
    pol = pol[pol.index >= START]
    if basis == 252:                              # Selic accrues per business day: weekdays only
        pol = pol[pol.index.dayofweek < 5]
    if m.empty:
        return pol.astype("float64"), pd.Series(True, index=pol.index)
    covered = pd.Series(1.0, index=m.index).reindex(m.index.union(pol.index)).ffill(limit=FFILL_LIMIT)
    covered = covered.reindex(pol.index).fillna(0.0).astype(bool)
    gap = pol[(~covered) & (pol.index > m.index[0])]
    fix = pd.concat([m, gap]).sort_index()
    flag = pd.Series(False, index=m.index).reindex(fix.index, fill_value=False)
    flag[gap.index] = True
    return fix.astype("float64"), flag


def index_at(fix: pd.Series, basis: int, at: pd.DatetimeIndex) -> pd.Series:
    """Accrual index on valuation days; empty before the first and > FFILL_LIMIT days after the last fixing."""
    fix = fix.dropna()
    fix = fix[~fix.index.duplicated(keep="last")].sort_index()
    if fix.empty:
        return pd.Series(np.nan, index=at)
    if basis == 252:
        lvl = np.cumprod(np.concatenate([[1.0], (1 + fix.values[:-1] / 100) ** (1 / 252)]))
        k = fix.index.searchsorted(at, side="right") - 1
        out = np.full(len(at), np.nan)
        ok = k >= 0
        step = np.where(at[ok] > fix.index[k[ok]], (1 + fix.values[k[ok]] / 100) ** (1 / 252), 1.0)
        out[ok] = lvl[k[ok]] * step
        idx = pd.Series(out, index=at)
    else:
        idx = accrual_index(fix, basis, at)
    idx[at > fix.index[-1] + pd.Timedelta(days=FFILL_LIMIT)] = np.nan
    return idx / idx.dropna().iloc[0] if idx.notna().any() else idx


def trm_by_trade_date(trm: pd.Series) -> pd.Series:
    """TRM valid on day t is set on the previous business day: shift each validity block
    (run of equal values on consecutive days) to the day before it starts."""
    trm = trm.dropna().sort_index()
    if trm.empty:
        return trm
    new_block = (trm != trm.shift()) | (trm.index.to_series().diff() != pd.Timedelta(days=1))
    starts = trm[new_block]
    out = pd.Series(starts.values, index=starts.index - pd.Timedelta(days=1))
    return out[out.index >= START - pd.Timedelta(days=FFILL_LIMIT)]


def carried(s: pd.Series, at: pd.DatetimeIndex) -> pd.Series:
    """Value in force on each day of `at` (own calendar), at most FFILL_LIMIT days old."""
    s = s.dropna().sort_index()
    if s.empty:
        return pd.Series(np.nan, index=at)
    out = s.reindex(s.index.union(at)).ffill(limit=FFILL_LIMIT).reindex(at)
    out[at > s.index[-1] + pd.Timedelta(days=FFILL_LIMIT)] = np.nan
    return out


def r(v, nd):
    return None if v is None or pd.isna(v) else float(f"{float(v):.{nd}g}")


def build() -> tuple[dict, pd.DataFrame, list[str], list[str]]:
    warnings, errors = [], []
    bis = read_raw("bis_cbpol.csv")
    fx = read_raw("fx_ecb.csv", FX_ECB)
    days = fx.dropna(how="all").index
    days = days[days >= START]
    if len(days) < 1500:
        return {}, pd.DataFrame(), [], [f"only {len(days)} ECB fixing days"]
    csv = pd.DataFrame(index=days)
    csv.index.name = "date"

    out_c = {}
    for c, spec in CUR.items():
        m, note = market_series(c)
        pol = bis[c] if c in bis else pd.Series(dtype="float64", index=pd.DatetimeIndex([]))
        fix, flag = with_policy_fallback(m, pol, spec["basis"])
        idx = index_at(fix, spec["basis"], days)
        rate_day = carried(fix, days)                                           # fixing in force, % p.a.
        pol_day = carried(flag.astype(float), days).fillna(0.0) > 0.5          # fixing in force is a policy rate
        if c == "COP":
            trm = trm_by_trade_date(read_raw("cop_trm.csv", ["trm"])["trm"])
            # Carry COP per USD, then convert at that day's ECB rate: carrying COP per EUR
            # would turn a EUR/USD move on a Colombian holiday into a false peso move.
            per_eur = carried(trm, days) * fx["USD"].reindex(days)
        else:
            per_eur = fx[c].reindex(days)
        n_pol = int((pol_day & idx.notna()).sum())
        if n_pol:
            warnings.append(f"{c}: {n_pol} valuation day(s) accrue at the BIS policy rate")
        if not m.empty:
            both = pd.concat([m, pol], axis=1, sort=True).dropna()
            far = (both.iloc[:, 0] - both.iloc[:, 1]).abs() > 3.0
            if len(both) and far.mean() > 0.02:
                warnings.append(f"{c}: market rate differs from the policy rate by >3 pp on {int(far.sum())} of {len(both)} days")
        if idx.notna().any():
            g = (idx / idx.shift()).dropna()
            if (g <= 0.999).any() or (g > 1.02).any():
                errors.append(f"{c}: implausible accrual between valuation days")
        if (per_eur.dropna() <= 0).any():
            errors.append(f"{c}: non-positive FX")
        out_c[c] = {
            "rate": spec["rate"], "provider": spec["provider"], "basis": spec["basis"],
            "conv_tr": spec["conv_tr"], "conv_en": spec["conv_en"], **note,
            "first": m.index[0].strftime("%Y-%m-%d") if not m.empty else None,
            "last": m.index[-1].strftime("%Y-%m-%d") if not m.empty else None,
            "lastRate": r(m.iloc[-1], 6) if not m.empty else None,
            "policyDays": n_pol,
            "idx": [r(v, 12) for v in idx],
            "fx": [r(v, 8) for v in per_eur],
            "rates": [r(v, 5) for v in rate_day],
            "pol": "".join("1" if p and not pd.isna(i) else "0" for p, i in zip(pol_day, idx)),
        }
        csv[f"{c}_index"], csv[f"{c}_per_EUR"], csv[f"{c}_policy_rate_used"] = idx, per_eur, pol_day.astype(int)

    out_f = {}
    for f, spec in FUNDING.items():
        s = store.read(STORE / spec["file"], ["rate"])["rate"].dropna()
        idx = index_at(s, spec["basis"], days)
        rate_day = carried(s, days)
        per_eur = pd.Series(1.0, index=days) if f == "EUR" else fx[f].reindex(days)
        out_f[f] = {"rate": spec["rate"], "basis": spec["basis"],
                    "first": s.index[0].strftime("%Y-%m-%d") if not s.empty else None,
                    "last": s.index[-1].strftime("%Y-%m-%d") if not s.empty else None,
                    "idx": [r(v, 12) for v in idx], "fx": [r(v, 8) for v in per_eur],
                    "rates": [r(v, 5) for v in rate_day]}
        csv[f"{f}_index"], csv[f"{f}_per_EUR"] = idx, per_eur
        if s.empty:
            errors.append(f"funding {f}: no data")

    for c in ("TRY", "BRL", "ZAR", "COP", "HUF", "IDR", "INR"):
        if out_c[c]["first"] is None or out_c[c]["first"] > "2019-01-10":
            errors.append(f"{c}: market data must start in early January 2019 (first = {out_c[c]['first']})")

    js = {
        "meta": {
            "generated": datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
            "start": days[0].strftime("%Y-%m-%d"), "end": days[-1].strftime("%Y-%m-%d"),
            "ffillLimitDays": FFILL_LIMIT, "fx_tr": "ECB referans kurları (14:10 CET)",
            "fx_en": "ECB reference rates (14:10 CET)", "warnings": warnings,
        },
        "dates": list(days.strftime("%Y-%m-%d")),
        "cur": out_c, "funding": out_f,
    }
    return js, csv, warnings, errors


def main() -> int:
    js, csv, warnings, errors = build()
    for w in warnings:
        print(f"warning: {w}")
    if errors:
        for e in errors:
            print(f"::error::{e}")
        print("EM carry dataset NOT written (previous file kept).")
        return 1
    ch_j = store.write_json_if_changed(OUT_JSON, js, volatile=("generated",), ensure_ascii=False, separators=(",", ":"))
    ch_c = store.write_if_changed(OUT_CSV, csv.to_csv(float_format="%.12g", lineterminator="\n"))
    print(f"em_carry: {len(js['dates'])} valuation days {js['meta']['start']} .. {js['meta']['end']}"
          f"{' (json updated)' if ch_j else ''}{' (csv updated)' if ch_c else ''}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
