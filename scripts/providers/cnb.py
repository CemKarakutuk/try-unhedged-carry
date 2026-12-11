"""Česká národní banka: CZEONIA (yearly text file, anonymous).

  GET https://www.cnb.cz/en/financial-markets/money-market/czeonia-reference-interest-rate/yearly.txt?calendarYear=YYYY
  -> Date|Volume (CZK mio)|Rate
     02 Jan 2019|58142|0.85
     03 Jan 2019|0|              (no qualifying trades that day: no rate)

CZEONIA is the volume-weighted average rate of unsecured overnight CZK interbank
deposits, percent per year, ACT/360 (CZK money-market convention), dated the trade
day. Before late 2020 some days had no trades and no rate; those rows are skipped,
so the last fixing stays in force (scripts/update_em.py, at most FFILL_LIMIT days).
Without calendarYear the file holds the current year. One request per calendar year.
"""
from __future__ import annotations

import pandas as pd

from . import http

BASE = "https://www.cnb.cz/en/financial-markets/money-market/czeonia-reference-interest-rate/yearly.txt"
DOCS = "https://www.cnb.cz/en/financial-markets/money-market/czeonia-reference-interest-rate/yearly.html"
HEADER = "date|volume (czk mio)|rate"


def parse(text: str) -> pd.DataFrame:
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    if not lines or lines[0].lower() != HEADER:
        raise http.ProviderError("CNB CZEONIA: unexpected file header (not the CZEONIA text file)")
    dates, rates = [], []
    for ln in lines[1:]:
        parts = ln.split("|")
        if len(parts) != 3:
            raise http.ProviderError(f"CNB CZEONIA: malformed row '{ln[:40]}'")
        d = pd.to_datetime(parts[0], format="%d %b %Y", errors="coerce")
        if pd.isna(d):
            raise http.ProviderError(f"CNB CZEONIA: unreadable date '{parts[0][:20]}'")
        v = pd.to_numeric(parts[2], errors="coerce")
        if pd.isna(v):                                        # no trades that day
            continue
        dates.append(d)
        rates.append(float(v))
    out = pd.DataFrame({"rate": rates}, index=pd.DatetimeIndex(dates, name="date"), dtype="float64")
    return out[~out.index.duplicated(keep="last")].sort_index()


def fetch(start: pd.Timestamp, end: pd.Timestamp) -> pd.DataFrame:
    parts = []
    for year in range(start.year, end.year + 1):
        r = http.get(f"{BASE}?calendarYear={year}", {"Accept": "text/plain"}, label="CNB CZEONIA")
        df = parse(r.text())
        if not df.empty and (df.index.year != year).any():
            raise http.ProviderError(f"CNB CZEONIA: file for {year} holds other years")
        parts.append(df)
    out = pd.concat(parts) if parts else pd.DataFrame(columns=["rate"], dtype="float64")
    out = out[(out.index >= start) & (out.index <= end)]
    if out.empty:
        raise http.ProviderError("CNB CZEONIA: no observations in the requested window")
    return out
