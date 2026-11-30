"""South African Reserve Bank: ZARONIA and SABOR (SARB Web API, anonymous).

  GET https://custom.resbank.co.za/SarbWebApi/WebIndicators/Shared/GetTimeseriesObservations/{code}/{YYYY-MM-DD}/{YYYY-MM-DD}
  -> [{"Period": "2026-11-27T00:00:00", "Timeseries": "Zaronia",
       "Description": "South African Overnight Index Average (ZARONIA)", "Value": 7.122, ...}, ...]

Codes (found in WebIndicators/CurrentMarketRates; percent per year, ACT/365):
  * MMRD855A  ZARONIA, official from 2 Nov 2022; the SARB API also returns the
              values it published for the observation period from 1 Aug 2022
  * MMRD851A  SABOR (South African Benchmark Overnight Rate on deposits), from
              before 2019; used for the dates before ZARONIA exists
Without the date part the API returns only the last ~25 observations.
Each description is checked so a renumbered code cannot slip in silently.
"""
from __future__ import annotations

import json

import pandas as pd

from . import http

BASE = "https://custom.resbank.co.za/SarbWebApi/WebIndicators/Shared/GetTimeseriesObservations"
DOCS = "https://custom.resbank.co.za/SarbWebApi/Help"
CODES = {"MMRD855A": ("zaronia", "zaronia"), "MMRD851A": ("sabor", "sabor")}   # code: (column, description token)


def parse(text: str, code: str) -> pd.Series:
    col, tok = CODES[code]
    try:
        rows = json.loads(text)
    except json.JSONDecodeError:
        raise http.ProviderError(f"SARB {code}: response is not JSON")
    if not isinstance(rows, list):
        raise http.ProviderError(f"SARB {code}: unexpected payload")
    if not rows:
        return pd.Series(dtype="float64", name=col)
    bad = [r.get("Description") for r in rows if tok not in str(r.get("Description", "")).lower()]
    if bad:
        raise http.ProviderError(f"SARB {code}: description '{bad[0]}' does not mention {tok.upper()}")
    d = pd.to_datetime([str(r.get("Period", ""))[:10] for r in rows], format="%Y-%m-%d", errors="coerce")
    v = pd.to_numeric(pd.Series([r.get("Value") for r in rows]), errors="coerce").values
    s = pd.Series(v, index=d, dtype="float64").dropna()
    s = s[s.index.notna()]
    return s[~s.index.duplicated(keep="last")].sort_index().rename(col)


def fetch(start: pd.Timestamp, end: pd.Timestamp) -> pd.DataFrame:
    cols = []
    for code in CODES:
        url = f"{BASE}/{code}/{start:%Y-%m-%d}/{end:%Y-%m-%d}"
        cols.append(parse(http.get(url, {"Accept": "application/json"}, label=f"SARB {code}").text(), code))
    out = pd.concat(cols, axis=1).sort_index()
    out.index.name = "date"
    if out.dropna(how="all").empty:
        raise http.ProviderError("SARB: no observations in the requested window")
    return out
