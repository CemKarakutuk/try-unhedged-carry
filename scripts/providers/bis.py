"""Bank for International Settlements: central bank policy rates (WS_CBPOL, anonymous SDMX).

  GET https://stats.bis.org/api/v1/data/WS_CBPOL/D.BR+MX+ZA+CO+HU+ID+IN/all?startPeriod=YYYY-MM-DD&format=csv
  -> CSV with REF_AREA, TIME_PERIOD, OBS_VALUE, ...

Daily policy rates in percent (the BIS repeats the rate in force on every day).
Used only as a backup and a plausibility check for the market overnight rates,
never mixed into them silently (the build marks any day that uses it).
"""
from __future__ import annotations

import io

import pandas as pd

from . import http

AREAS = {"BR": "BRL", "MX": "MXN", "ZA": "ZAR", "CO": "COP", "HU": "HUF", "ID": "IDR", "IN": "INR",
         "PL": "PLN", "CZ": "CZK"}
BASE = "https://stats.bis.org/api/v1/data/WS_CBPOL/D.{areas}/all"
DOCS = "https://data.bis.org/topics/CBPOL"


def parse(text: str) -> pd.DataFrame:
    if text.lstrip().startswith("<"):
        raise http.ProviderError("BIS: response is not CSV")
    try:
        df = pd.read_csv(io.StringIO(text), dtype=str)
    except Exception:
        raise http.ProviderError("BIS: CSV could not be parsed")
    if not {"REF_AREA", "TIME_PERIOD", "OBS_VALUE"} <= set(df.columns):
        raise http.ProviderError("BIS: REF_AREA/TIME_PERIOD/OBS_VALUE missing")
    df = df[df["REF_AREA"].isin(AREAS)]
    df = df.assign(date=pd.to_datetime(df["TIME_PERIOD"], format="%Y-%m-%d", errors="coerce"),
                   v=pd.to_numeric(df["OBS_VALUE"], errors="coerce")).dropna(subset=["date", "v"])
    out = df.pivot_table(index="date", columns="REF_AREA", values="v", aggfunc="last")
    out = out.rename(columns=AREAS).astype("float64").sort_index()
    out.columns.name = None
    out.index.name = "date"
    if out.empty:
        raise http.ProviderError("BIS: no observations")
    return out


def fetch(start: pd.Timestamp, end: pd.Timestamp) -> pd.DataFrame:
    url = f"{BASE.format(areas='+'.join(AREAS))}?startPeriod={start:%Y-%m-%d}&endPeriod={end:%Y-%m-%d}&format=csv"
    return parse(http.get(url, {"Accept": "text/csv"}, label="BIS CBPOL", timeout=120).text())
