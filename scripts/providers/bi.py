"""Bank Indonesia: INDONIA (web page with a month-range filter, anonymous).

  https://www.bi.go.id/en/statistik/indikator/Historis-Compounded-IndONIA-Index.aspx
  (bi.go.id/en/statistik/indikator/indonia.aspx redirects here)

There is no API. The page is an ASP.NET form: a GET yields the form state
(__VIEWSTATE etc.), a POST with "From/To Date" as MM/YYYY returns HTML tables:
  table 1: Publication Date | INDONIA (%)
  table 2: Publication Date | Compounded INDONIA 30/90/180/360 days | INDONIA Index
INDONIA is percent per year, ACT/360: the INDONIA Index grows by
(1 + INDONIA_t * days / 36000) from date t to the next date (checked in tests).
Requests are made one calendar year at a time. Fragile by nature: any layout
change makes the parser stop with an error and the last valid data are kept.
"""
from __future__ import annotations

import html
import re
import urllib.parse

import pandas as pd

from . import http

URL = "https://www.bi.go.id/en/statistik/indikator/Historis-Compounded-IndONIA-Index.aspx"
DOCS = "https://www.bi.go.id/en/statistik/indikator/indonia.aspx"
FIELD = "ctl00$PlaceHolderMain$g_f2e9b24b_3422_4563_9e4a_0f108e569fd4$ctl00$"


def form_state(page: str) -> dict:
    form = {}
    for m in re.finditer(r"<input[^>]*>", page):
        tag = m.group(0)
        n = re.search(r'name="([^"]+)"', tag)
        t = re.search(r'type="([^"]+)"', tag)
        v = re.search(r'value="([^"]*)"', tag)
        if n and (t is None or t.group(1).lower() in ("hidden", "text")):
            form[html.unescape(n.group(1))] = html.unescape(v.group(1)) if v else ""
    if "__VIEWSTATE" not in form:
        raise http.ProviderError("BI: form state (__VIEWSTATE) not found; page layout changed?")
    keys = [k for k in form if k.endswith("dtBulanFrom")]
    if not keys:
        raise http.ProviderError("BI: date filter field not found; page layout changed?")
    return form


def _tables(page: str):
    for tb in re.findall(r"<table.*?</table>", page, re.S):
        rows = []
        for tr in re.findall(r"<tr.*?</tr>", tb, re.S):
            rows.append([re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", c))).strip()
                         for c in re.findall(r"<t[hd][^>]*>(.*?)</t[hd]>", tr, re.S)])
        yield rows


def parse(page: str) -> pd.DataFrame:
    for rows in _tables(page):
        if rows and len(rows[0]) >= 2 and rows[0][0].lower().startswith("publication date") \
                and rows[0][1].replace(" ", "").upper() == "INDONIA(%)":
            data = [r for r in rows[1:] if len(r) >= 2 and re.match(r"^\d{1,2} \w{3} \d{4}$", r[0])]
            d = pd.to_datetime([r[0] for r in data], format="%d %b %Y", errors="coerce")
            v = pd.to_numeric(pd.Series([r[1].replace(",", "") for r in data]), errors="coerce").values
            s = pd.Series(v, index=d, dtype="float64").dropna()
            s = s[s.index.notna()]
            out = s[~s.index.duplicated(keep="last")].sort_index().to_frame("rate")
            out.index.name = "date"
            return out
    raise http.ProviderError("BI: INDONIA table not found; page layout changed?")


def parse_index(page: str) -> pd.Series:
    """INDONIA Index column of the second table (used by tests to verify ACT/360)."""
    for rows in _tables(page):
        if rows and rows[0] and rows[0][0].lower().startswith("publication date") and "INDONIA Index" in rows[0]:
            data = [r for r in rows[2:] if len(r) >= 6 and re.match(r"^\d{1,2} \w{3} \d{4}$", r[0])]
            d = pd.to_datetime([r[0] for r in data], format="%d %b %Y")
            return pd.Series(pd.to_numeric([r[5] for r in data]), index=d).sort_index()
    raise http.ProviderError("BI: INDONIA Index table not found")


def fetch_page(start: pd.Timestamp, end: pd.Timestamp) -> str:
    first = http.get(URL, {"Accept": "text/html"}, label="BI INDONIA form").text()
    form = form_state(first)
    form[FIELD + "dtBulanFrom"] = f"{start:%m/%Y}"
    form[FIELD + "dtBulanTo"] = f"{end:%m/%Y}"
    form[FIELD + "ButtonFilter"] = "Submit"
    body = urllib.parse.urlencode(form).encode()
    return http.get(URL, {"Accept": "text/html", "Content-Type": "application/x-www-form-urlencoded"},
                    label="BI INDONIA", data=body, timeout=120).text()


def fetch(start: pd.Timestamp, end: pd.Timestamp) -> pd.DataFrame:
    parts = []
    for y in range(start.year, end.year + 1):
        a = max(pd.Timestamp(year=y, month=1, day=1), start)
        b = min(pd.Timestamp(year=y, month=12, day=31), end)
        part = parse(fetch_page(a, b))
        parts.append(part[(part.index >= a.replace(day=1)) & (part.index <= b)])
    out = pd.concat(parts).sort_index()
    out = out[~out.index.duplicated(keep="last")]
    out = out[(out.index >= start) & (out.index <= end)]
    if out.empty:
        raise http.ProviderError("BI: no observations in the requested window")
    return out
