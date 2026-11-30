"""Banco Central do Brasil: Selic (SGS API, anonymous).

  GET https://api.bcb.gov.br/dados/serie/bcdata.sgs.1178/dados?formato=json
        &dataInicial=DD/MM/YYYY&dataFinal=DD/MM/YYYY
  -> [{"data": "27/11/2026", "valor": "13.65"}, ...]

Series 1178 = "Taxa de juros - Selic anualizada base 252", percent per year,
compounded over 252 Brazilian business days (daily factor (1 + r)^(1/252)).
One value per Brazilian business day, dated the business day it applies to.
The SGS API refuses daily-series windows longer than 10 years, so the request is
split into chunks of at most CHUNK_YEARS years.
"""
from __future__ import annotations

import json

import pandas as pd

from . import http

SERIES = 1178
BASE = f"https://api.bcb.gov.br/dados/serie/bcdata.sgs.{SERIES}/dados"
DOCS = "https://dadosabertos.bcb.gov.br/dataset/1178-taxa-de-juros---selic-anualizada-base-252"
CHUNK_YEARS = 5


def parse(text: str) -> pd.DataFrame:
    try:
        rows = json.loads(text)
    except json.JSONDecodeError:
        raise http.ProviderError("BCB: response is not JSON")
    if not isinstance(rows, list):
        raise http.ProviderError(f"BCB: unexpected payload ({str(rows)[:120]})")
    if not rows:
        return pd.DataFrame(columns=["rate"], index=pd.DatetimeIndex([], name="date"), dtype="float64")
    if not all(isinstance(r, dict) and {"data", "valor"} <= set(r) for r in rows):
        raise http.ProviderError("BCB: rows lack 'data'/'valor'")
    d = pd.to_datetime([r["data"] for r in rows], format="%d/%m/%Y", errors="coerce")
    v = pd.to_numeric(pd.Series([r["valor"] for r in rows]), errors="coerce").values
    s = pd.Series(v, index=d).dropna()
    s = s[s.index.notna()]
    s = s[~s.index.duplicated(keep="last")].sort_index()
    out = s.astype("float64").to_frame("rate")
    out.index.name = "date"
    return out


def chunks(start: pd.Timestamp, end: pd.Timestamp, years: int = CHUNK_YEARS):
    a = pd.Timestamp(start).normalize()
    end = pd.Timestamp(end).normalize()
    while a <= end:
        b = min(a + pd.DateOffset(years=years) - pd.Timedelta(days=1), end)
        yield a, b
        a = b + pd.Timedelta(days=1)


def fetch(start: pd.Timestamp, end: pd.Timestamp) -> pd.DataFrame:
    parts = []
    for a, b in chunks(start, end):
        url = f"{BASE}?formato=json&dataInicial={a:%d/%m/%Y}&dataFinal={b:%d/%m/%Y}"
        parts.append(parse(http.get(url, {"Accept": "application/json"}, label="BCB SGS 1178").text()))
    out = pd.concat(parts).sort_index() if parts else pd.DataFrame()
    out = out[~out.index.duplicated(keep="last")]
    if out.empty:
        raise http.ProviderError("BCB: no observations in the requested window")
    return out
