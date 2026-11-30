"""Banco de la República (Colombia): IBR overnight and TRM.

Primary source: the JSON service behind BanRep's SUAMECA statistics portal
(anonymous; the portal itself has no documented API, so this may change):

  GET https://suameca.banrep.gov.co/estadisticas-economicas-back/rest/estadisticaEconomicaRestService/consultaInformacionSerie?idSerie={id}
  -> [{"id": 241, "nombre": "...", "unidad": "...", "data": [[epoch_ms, value], ...], ...}]

  * idSerie 241: "Indicador Bancario de Referencia (IBR) overnight, nominal",
                 unit "Tasa nominal, base 360" -> percent, simple, ACT/360
  * idSerie 1:   "Tasa Representativa del Mercado (TRM)", COP per USD, one value per
                 calendar day dated the day it is VALID ("vigencia"). The TRM valid
                 on day t is computed from the previous business day's trades.

The full history is returned on every call (≈0.3 MB for IBR, ≈0.7 MB for TRM);
the window is applied locally. Timestamps are midnight in Bogotá (UTC-5).
Name and unit are checked so a renumbered series cannot slip in silently.

Fallback for the TRM: Frankfurter v2, provider BANREP (anonymous), which lists the
same TRM on the dates a new value becomes valid. Those rows are expanded to one
row per calendar day up to the next listed date, so both routes store the same
"valid on" calendar series.
"""
from __future__ import annotations

import json
from datetime import timedelta, timezone

import pandas as pd

from . import http

SUAMECA = ("https://suameca.banrep.gov.co/estadisticas-economicas-back/rest/"
           "estadisticaEconomicaRestService/consultaInformacionSerie?idSerie={id}")
FRANKFURTER = "https://api.frankfurter.dev/v2/rates?providers=BANREP&base=USD&quotes=COP&from={a}&to={b}"
DOCS = "https://suameca.banrep.gov.co/estadisticas-economicas/"
BOGOTA = timezone(timedelta(hours=-5))
IBR = {"id": 241, "col": "rate", "name": ("ibr", "overnight", "nominal"), "unit": "base 360"}
TRM = {"id": 1, "col": "trm", "name": ("trm",), "unit": "cop/usd"}


def parse_suameca(text: str, spec: dict) -> pd.Series:
    try:
        payload = json.loads(text)
    except json.JSONDecodeError:
        raise http.ProviderError("BanRep: response is not JSON")
    if not isinstance(payload, list) or len(payload) != 1 or not isinstance(payload[0], dict):
        raise http.ProviderError("BanRep: unexpected payload")
    x = payload[0]
    name, unit = str(x.get("nombre", "")).lower(), str(x.get("unidad", "")).lower()
    if x.get("id") != spec["id"] or not all(t in name for t in spec["name"]) or spec["unit"] not in unit:
        raise http.ProviderError(f"BanRep: series {x.get('id')} is '{x.get('nombre')}' ({x.get('unidad')}), "
                                 f"expected {spec['name']} / {spec['unit']}")
    rows = x.get("data")
    if not isinstance(rows, list) or not rows:
        raise http.ProviderError(f"BanRep: series {spec['id']} has no data")
    d = [pd.Timestamp.fromtimestamp(t / 1000, tz=BOGOTA).tz_localize(None).normalize()
         if isinstance(t, (int, float)) else pd.NaT for t, _ in rows]
    v = pd.to_numeric(pd.Series([r[1] for r in rows]), errors="coerce").values
    s = pd.Series(v, index=pd.DatetimeIndex(d), dtype="float64").dropna()
    s = s[s.index.notna()]
    s = s[~s.index.duplicated(keep="last")].sort_index().rename(spec["col"])
    s.index.name = "date"
    return s


def _window(s: pd.Series, start, end) -> pd.DataFrame:
    s = s[(s.index >= pd.Timestamp(start)) & (s.index <= pd.Timestamp(end))]
    if s.empty:
        raise http.ProviderError("BanRep: no observations in the requested window")
    return s.to_frame()


def fetch_ibr(start: pd.Timestamp, end: pd.Timestamp) -> pd.DataFrame:
    r = http.get(SUAMECA.format(id=IBR["id"]), {"Accept": "application/json"}, label="BanRep IBR", timeout=120)
    return _window(parse_suameca(r.text(), IBR), start, end)


def parse_frankfurter(text: str, end: pd.Timestamp) -> pd.Series:
    try:
        rows = json.loads(text)
    except json.JSONDecodeError:
        raise http.ProviderError("Frankfurter: response is not JSON")
    if not isinstance(rows, list) or not rows:
        raise http.ProviderError("Frankfurter: no rows")
    if any(r.get("base") != "USD" or r.get("quote") != "COP" for r in rows):
        raise http.ProviderError("Frankfurter: unexpected currency pair")
    d = pd.to_datetime([r.get("date") for r in rows], format="%Y-%m-%d", errors="coerce")
    v = pd.to_numeric(pd.Series([r.get("rate") for r in rows]), errors="coerce").values
    s = pd.Series(v, index=d, dtype="float64").dropna().sort_index()
    s = s[~s.index.duplicated(keep="last")]
    # each listed value is valid until the day before the next listed date
    starts = list(s.index) + [None]
    parts = []
    for i, a in enumerate(s.index):
        b = starts[i + 1] - pd.Timedelta(days=1) if starts[i + 1] is not None else a
        parts.append(pd.Series(s.iloc[i], index=pd.date_range(a, b, freq="D")))
    out = pd.concat(parts).rename("trm")
    out.index.name = "date"
    return out


def fetch_trm(start: pd.Timestamp, end: pd.Timestamp) -> pd.DataFrame:
    try:
        r = http.get(SUAMECA.format(id=TRM["id"]), {"Accept": "application/json"}, label="BanRep TRM", timeout=120)
        return _window(parse_suameca(r.text(), TRM), start, end)
    except http.ProviderError as e:
        print(f"  BanRep TRM failed ({e}); trying Frankfurter BANREP")
    # start a few days early so the first block is not cut
    url = FRANKFURTER.format(a=f"{start - pd.Timedelta(days=10):%Y-%m-%d}", b=f"{end:%Y-%m-%d}")
    r = http.get(url, {"Accept": "application/json"}, label="Frankfurter BANREP")
    return _window(parse_frankfurter(r.text(), end), start, end)
