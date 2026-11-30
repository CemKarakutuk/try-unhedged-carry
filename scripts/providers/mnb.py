"""Magyar Nemzeti Bank: HUFONIA (Excel file, anonymous).

  GET https://www.mnb.hu/letoltes/hufonia.xls
  (linked from statisztika.mnb.hu → Monetary policy statistics → HUFONIA)

Legacy .xls workbook (read with xlrd), one sheet per year from 2002 plus an "info"
sheet. Year sheets hold the date in column A, HUFONIA (percent per year) in column
B and turnover in column C, below one or two header rows. HUFONIA is the
turnover-weighted average rate of unsecured interbank overnight HUF deposits,
published 10:30 on the next MNB business day and dated the trade day.
Day count: ACT/360 (HUF money-market convention).
The whole history is downloaded every time (≈0.6 MB); the window is applied locally.
"""
from __future__ import annotations

import io

import pandas as pd

from . import http

URL = "https://www.mnb.hu/letoltes/hufonia.xls"
DOCS = "https://statisztika.mnb.hu/statistical-topics/monetary-policy-statistics/data-related-to-the-set-of-monetary-policy-instruments/hufonia"


def parse(body: bytes) -> pd.DataFrame:
    try:
        sheets = pd.read_excel(io.BytesIO(body), sheet_name=None, header=None, engine="xlrd")
    except Exception as e:
        raise http.ProviderError(f"MNB: workbook could not be read ({type(e).__name__})")
    parts = []
    for name, df in sheets.items():
        if not str(name).strip().isdigit() or df.shape[1] < 2:
            continue
        head = " ".join(str(v) for v in df.iloc[:2, 1].tolist()).lower()
        if not any(t in head for t in ("hufonia", "atlag", "átlag")):
            raise http.ProviderError(f"MNB: sheet {name} column B is '{head}', expected HUFONIA")
        d = pd.to_datetime(df[0].where(df[0].map(lambda x: hasattr(x, "year"))), errors="coerce")
        v = pd.to_numeric(df[1], errors="coerce")
        parts.append(pd.Series(v.values, index=d).dropna())
    if not parts:
        raise http.ProviderError("MNB: no year sheets found")
    s = pd.concat(parts)
    s = s[s.index.notna()]
    s = s[~s.index.duplicated(keep="last")].sort_index()       # e.g. 2011-01-03 appears in two sheets
    out = s.astype("float64").to_frame("rate")
    out.index.name = "date"
    return out


def fetch(start: pd.Timestamp, end: pd.Timestamp) -> pd.DataFrame:
    r = http.get(URL, {"Accept": "application/vnd.ms-excel,*/*"}, label="MNB HUFONIA", timeout=120)
    if r.body[:4] != b"\xd0\xcf\x11\xe0":
        raise http.ProviderError("MNB: download is not a legacy Excel workbook")
    out = parse(r.body)
    out = out[(out.index >= start) & (out.index <= end)]
    if out.empty:
        raise http.ProviderError("MNB: no observations in the requested window")
    return out
