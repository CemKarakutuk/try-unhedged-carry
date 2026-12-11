"""European Central Bank: €STR (ECB Data Portal API, anonymous, SDMX REST).

  GET https://data-api.ecb.europa.eu/service/data/EST/B.EU000A2X2A25.WT?startPeriod=YYYY-MM-DD&endPeriod=YYYY-MM-DD&format=csvdata
  -> CSV with columns KEY, FREQ, ..., TIME_PERIOD, OBS_VALUE, ...

Series EST.B.EU000A2X2A25.WT = euro short-term rate, volume-weighted trimmed mean,
percent. TIME_PERIOD is the trading day the rate refers to (published at 08:00 CET
on the next TARGET2 business day). Negative values are genuine observations.
The API answers HTTP 404 when the requested window holds no observations.

Before the €STR (trading days 2 Jan – 30 Sep 2019) the series is extended with the ECB's
daily EONIA minus 8.5 basis points:

  GET https://data-api.ecb.europa.eu/service/data/EON/D.EONIA_TO.RATE?startPeriod=...&endPeriod=...&format=csvdata

From 2 October 2019 the ECB computed EONIA as €STR + 8.5 bp, the spread the euro risk-free
rate working group derived from the pre-€STR (EONIA − pre-€STR, 17 Apr 2018 – 16 Apr 2019).
The pre-€STR itself is not in the ECB Data Portal API, so EONIA − 8.5 bp is the official
bridge. Only days before ESTR_START are taken from EONIA; a failing EONIA request never
blocks the €STR update.
"""
from __future__ import annotations

import io

import pandas as pd

from . import http

FLOW, KEY = "EST", "B.EU000A2X2A25.WT"
BASE = f"https://data-api.ecb.europa.eu/service/data/{FLOW}/{KEY}"
EONIA_FLOW, EONIA_KEY = "EON", "D.EONIA_TO.RATE"
EONIA_BASE = f"https://data-api.ecb.europa.eu/service/data/{EONIA_FLOW}/{EONIA_KEY}"
ESTR_START = pd.Timestamp("2019-10-01")
EONIA_SPREAD = 0.085                    # percentage points: EONIA = €STR + 8.5 bp
DOCS = "https://data.ecb.europa.eu/help/api/data"


def parse(text: str, flow: str = FLOW, key: str = KEY) -> pd.DataFrame:
    if text.lstrip().startswith("<"):
        raise http.ProviderError("ECB: response is not CSV")
    try:
        df = pd.read_csv(io.StringIO(text), dtype=str)
    except Exception:
        raise http.ProviderError("ECB: CSV could not be parsed")
    if not {"TIME_PERIOD", "OBS_VALUE"} <= set(df.columns):
        raise http.ProviderError("ECB: TIME_PERIOD/OBS_VALUE columns missing")
    if "KEY" in df.columns and not df["KEY"].astype(str).str.endswith(f"{flow}.{key}").all():
        raise http.ProviderError("ECB: response contains an unexpected series key")
    d = pd.to_datetime(df["TIME_PERIOD"], format="%Y-%m-%d", errors="coerce")
    v = pd.to_numeric(df["OBS_VALUE"], errors="coerce")
    s = pd.Series(v.values, index=d).dropna()
    s = s[s.index.notna()]
    if s.empty:
        raise http.ProviderError("ECB: no observations in response")
    s = s[~s.index.duplicated(keep="last")].sort_index()
    out = s.astype("float64").to_frame("rate")
    out.index.name = "date"
    return out


def fetch_estr(start: pd.Timestamp, end: pd.Timestamp) -> pd.DataFrame:
    url = f"{BASE}?startPeriod={start:%Y-%m-%d}&endPeriod={end:%Y-%m-%d}&format=csvdata"
    r = http.get(url, {"Accept": "text/csv"}, label="ECB €STR")
    return parse(r.text())


def fetch_eonia_bridge(start: pd.Timestamp, end: pd.Timestamp) -> pd.DataFrame:
    """EONIA − 8.5 bp on trading days before ESTR_START (€STR-equivalent level)."""
    end = min(end, ESTR_START - pd.Timedelta(days=1))
    url = f"{EONIA_BASE}?startPeriod={start:%Y-%m-%d}&endPeriod={end:%Y-%m-%d}&format=csvdata"
    r = http.get(url, {"Accept": "text/csv"}, label="ECB EONIA")
    df = parse(r.text(), EONIA_FLOW, EONIA_KEY)
    df = df[df.index < ESTR_START]
    return (df - EONIA_SPREAD).round(4)


def fetch(start: pd.Timestamp, end: pd.Timestamp) -> pd.DataFrame:
    parts = []
    if start < ESTR_START:
        try:
            parts.append(fetch_eonia_bridge(start, end))
        except http.ProviderError as e:                      # the €STR update must not wait for the bridge
            print(f"  ECB EONIA bridge not retrieved: {e}")
    if end >= ESTR_START:
        parts.append(fetch_estr(max(start, ESTR_START), end))
    if not parts:
        raise http.ProviderError("ECB: nothing retrieved")
    out = pd.concat(parts).sort_index()
    out = out[~out.index.duplicated(keep="last")]
    out.index.name = "date"
    return out
