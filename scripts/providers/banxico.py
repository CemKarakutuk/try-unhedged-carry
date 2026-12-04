"""Banco de México: TIIE de Fondeo (SIE API, token required).

  GET https://www.banxico.org.mx/SieAPIRest/service/v1/series/{ids}/datos/{YYYY-MM-DD}/{YYYY-MM-DD}
      header  Bmx-Token: <token>
  -> {"bmx": {"series": [{"idSerie": "SF331451", "titulo": "...",
                          "datos": [{"fecha": "27/11/2026", "dato": "7.25"}, ...]}]}}

Series (percent per year, simple interest, ACT/360):
  * SF331451  TIIE de Fondeo a un día hábil bancario  -> column "tiie_fondeo"
  * SF43773   Tasa de fondeo bancario (CA51 "Bancario") -> column "fondeo_bancario"
    (same overnight bank-funding operations; used where TIIE de Fondeo has no value)

The series codes are checked against the titles the API returns: every returned
title must mention "fondeo", otherwise the run stops instead of storing a wrong
series. The token comes from the BANXICO_TOKEN environment variable (GitHub
secret); it is sent only in the Bmx-Token header and masked in every message.
Values "N/E" (no data) are treated as missing.
"""
from __future__ import annotations

import json
import os
import unicodedata

import pandas as pd

from . import http

SERIES = {"SF331451": "tiie_fondeo", "SF43773": "fondeo_bancario"}
BASE = "https://www.banxico.org.mx/SieAPIRest/service/v1/series"
DOCS = "https://www.banxico.org.mx/SieAPIRest/service/v1/"
TITLE_TOKEN = "fondeo"


def _plain(s: str) -> str:
    return unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()


def token() -> str:
    t = os.environ.get("BANXICO_TOKEN", "").strip()
    if not t:
        raise http.ProviderError("Banxico: BANXICO_TOKEN is not set (GitHub secret / local env)")
    http.register_secret(t)
    return t


def parse(text: str) -> tuple[pd.DataFrame, dict]:
    try:
        payload = json.loads(text)
    except json.JSONDecodeError:
        raise http.ProviderError("Banxico: response is not JSON")
    if "error" in payload:
        raise http.ProviderError(f"Banxico: {payload['error'].get('mensaje', 'error')}")
    series = (payload.get("bmx") or {}).get("series")
    if not isinstance(series, list) or not series:
        raise http.ProviderError("Banxico: no series in response")
    cols, titles = {}, {}
    for s in series:
        sid = s.get("idSerie")
        if sid not in SERIES:
            raise http.ProviderError(f"Banxico: unexpected series {sid}")
        title = s.get("titulo", "")
        titles[sid] = title
        if TITLE_TOKEN not in _plain(title):
            raise http.ProviderError(f"Banxico: series {sid} is titled '{title}', not a funding ('fondeo') rate")
        rows = s.get("datos") or []
        d = pd.to_datetime([r.get("fecha") for r in rows], format="%d/%m/%Y", errors="coerce")
        v = pd.to_numeric(pd.Series([str(r.get("dato", "")).replace(",", "") for r in rows]), errors="coerce").values
        x = pd.Series(v, index=d, dtype="float64").dropna()
        x = x[x.index.notna()]
        cols[SERIES[sid]] = x[~x.index.duplicated(keep="last")]
    out = pd.DataFrame(cols).sort_index()
    out.index.name = "date"
    if out.dropna(how="all").empty:
        raise http.ProviderError("Banxico: no observations in the requested window")
    return out, titles


def fetch(start: pd.Timestamp, end: pd.Timestamp) -> pd.DataFrame:
    tok = token()
    ids = ",".join(SERIES)
    url = f"{BASE}/{ids}/datos/{start:%Y-%m-%d}/{end:%Y-%m-%d}"
    r = http.get(url, {"Bmx-Token": tok, "Accept": "application/json"}, label="Banxico SIE")
    out, titles = parse(r.text())
    print("  Banxico titles: " + "; ".join(f"{k}={v}" for k, v in titles.items()))
    return out
