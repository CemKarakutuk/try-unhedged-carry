"""European Central Bank: euro foreign exchange reference rates (EXR, anonymous SDMX).

  GET https://data-api.ecb.europa.eu/service/data/EXR/D.BRL+MXN+...+JPY.EUR.SP00.A?startPeriod=...&endPeriod=...&format=csvdata

Units of each currency per 1 EUR, set at 14:10 CET on TARGET business days.
Crosses against USD, GBP and JPY are taken through the euro in the build
(X per USD = X per EUR / USD per EUR). COP is not an ECB reference currency;
see providers/banrep.py (TRM) for it.
"""
from __future__ import annotations

import io

import pandas as pd

from . import http

CURRENCIES = ["TRY", "BRL", "MXN", "ZAR", "HUF", "IDR", "INR", "PLN", "CZK", "USD", "GBP", "JPY"]
BASE = "https://data-api.ecb.europa.eu/service/data/EXR/D.{c}.EUR.SP00.A"
DOCS = "https://data.ecb.europa.eu/data/datasets/EXR"


def parse(text: str) -> pd.DataFrame:
    if text.lstrip().startswith("<"):
        raise http.ProviderError("ECB EXR: response is not CSV")
    try:
        df = pd.read_csv(io.StringIO(text), dtype=str)
    except Exception:
        raise http.ProviderError("ECB EXR: CSV could not be parsed")
    need = {"CURRENCY", "CURRENCY_DENOM", "EXR_TYPE", "TIME_PERIOD", "OBS_VALUE"}
    if not need <= set(df.columns):
        raise http.ProviderError("ECB EXR: expected columns missing")
    if not ((df["CURRENCY_DENOM"] == "EUR") & (df["EXR_TYPE"] == "SP00")).all():
        raise http.ProviderError("ECB EXR: unexpected denominator or rate type")
    df = df[df["CURRENCY"].isin(CURRENCIES)]
    df = df.assign(date=pd.to_datetime(df["TIME_PERIOD"], format="%Y-%m-%d", errors="coerce"),
                   v=pd.to_numeric(df["OBS_VALUE"], errors="coerce")).dropna(subset=["date", "v"])
    out = df.pivot_table(index="date", columns="CURRENCY", values="v", aggfunc="last").astype("float64")
    out.columns.name = None
    out.index.name = "date"
    if out.empty:
        raise http.ProviderError("ECB EXR: no observations")
    return out.reindex(columns=[c for c in CURRENCIES if c in out.columns]).sort_index()


def fetch(start: pd.Timestamp, end: pd.Timestamp) -> pd.DataFrame:
    url = f"{BASE.format(c='+'.join(CURRENCIES))}?startPeriod={start:%Y-%m-%d}&endPeriod={end:%Y-%m-%d}&format=csvdata"
    return parse(http.get(url, {"Accept": "text/csv"}, label="ECB EXR", timeout=120).text())
