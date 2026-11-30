"""Reserve Bank of India: weighted average call money rate (WACR), from the daily
"Money Market Operations as on <date>" press releases (anonymous web pages).

  archive (ASP.NET form, POST hdnYear/hdnMonth):  https://www.rbi.org.in/scripts/BS_PressReleaseDisplay.aspx
  release:                                        https://www.rbi.org.in/scripts/BS_PressReleaseDisplay.aspx?prid=N

Each release has a table "Money Markets": A. Overnight Segment, row "I. Call Money" with
volume, weighted average rate (percent per year) and range. That rate is the WACR, the
operating target of RBI monetary policy. Convention: simple, ACT/365. Days without call
money trading (weekends, holidays) show "0.00 - -" and are skipped. The release is dated
the trade day ("as on"), which must match the date in its title.

No API exists, so the archive is read month by month and each release page once; an
incremental run touches one or two months (≈40 requests). The full 2019 back-fill reads
≈2,900 pages, spaced RBI_DELAY seconds apart (default 0.3). Fragile by nature: a layout
change stops the run with an error and the last valid data are kept.
"""
from __future__ import annotations

import html
import os
import re
import time
import urllib.parse
from datetime import datetime

import pandas as pd

from . import http

ARCHIVE = "https://www.rbi.org.in/scripts/BS_PressReleaseDisplay.aspx"
RELEASE = ARCHIVE + "?prid={prid}"
DOCS = "https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx"
TITLE = re.compile(r"Money Market Operations as on\s+([A-Za-z]+ \d{1,2}, \d{4})")
LINK = re.compile(r"href=['\"]?BS_PressReleaseDisplay\.aspx\?prid=(\d+)['\"]?\s*>([^<]*)<")
NUM = r"-?[\d,]+(?:\.\d+)?"
CALL = re.compile(r"Overnight Segment.*?\bI\.\s*Call Money\s+(" + NUM + r"|-)\s+(" + NUM + r"|-)\s", re.S)   # "- - -" on market holidays


def _date(s: str) -> pd.Timestamp:
    return pd.Timestamp(datetime.strptime(" ".join(s.split()), "%B %d, %Y"))


def text_of(page: str) -> str:
    page = re.sub(r"<!--.*?-->", " ", page, flags=re.S)                 # commented-out old tables
    page = re.sub(r"<script.*?</script>|<style.*?</style>", " ", page, flags=re.S)
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", page)))


def form_state(page: str) -> dict:
    form = {}
    for m in re.finditer(r"<input[^>]*>", page):
        tag = m.group(0)
        n = re.search(r'name="([^"]+)"', tag)
        t = re.search(r'type="([^"]+)"', tag)
        v = re.search(r'value="([^"]*)"', tag)
        if n and (t is None or t.group(1).lower() == "hidden"):
            form[html.unescape(n.group(1))] = html.unescape(v.group(1)) if v else ""
    if "__VIEWSTATE" not in form or "hdnYear" not in form:
        raise http.ProviderError("RBI: archive form not found; page layout changed?")
    return form


def parse_archive(page: str) -> list[tuple[int, pd.Timestamp]]:
    out = []
    for prid, title in LINK.findall(page):
        m = TITLE.search(html.unescape(title))
        if m:
            out.append((int(prid), _date(m.group(1))))
    return out


def parse_release(page: str) -> tuple[pd.Timestamp, float | None]:
    t = text_of(page)
    m = TITLE.search(t)
    if not m:
        raise http.ProviderError("RBI: release has no 'Money Market Operations as on' title")
    c = CALL.search(t, m.end())
    if not c:
        raise http.ProviderError(f"RBI: Call Money row not found for {m.group(1)}; layout changed?")
    rate = None if c.group(2) == "-" else float(c.group(2).replace(",", ""))
    return _date(m.group(1)), rate


def months(start: pd.Timestamp, end: pd.Timestamp):
    p = pd.Period(start, "M")
    while p <= pd.Period(end, "M"):
        yield p.year, p.month
        p += 1


def fetch(start: pd.Timestamp, end: pd.Timestamp) -> pd.DataFrame:
    delay = float(os.environ.get("RBI_DELAY", "0.3"))
    form = form_state(http.get(ARCHIVE, {"Accept": "text/html"}, label="RBI archive form").text())
    hdr = {"Accept": "text/html", "Content-Type": "application/x-www-form-urlencoded"}
    rows = {}
    for y, mth in months(start, end):
        form["hdnYear"], form["hdnMonth"] = str(y), str(mth)
        page = http.get(ARCHIVE, hdr, label=f"RBI archive {y}-{mth:02d}",
                        data=urllib.parse.urlencode(form).encode()).text()
        entries = [(p, d) for p, d in parse_archive(page) if start <= d <= end]
        for prid, d in sorted(entries, key=lambda x: x[1]):
            time.sleep(delay)
            day, rate = parse_release(http.get(RELEASE.format(prid=prid), {"Accept": "text/html"},
                                               label=f"RBI release {prid}").text())
            if day != d:
                raise http.ProviderError(f"RBI: release {prid} title says {d:%Y-%m-%d}, body {day:%Y-%m-%d}")
            if rate is not None:
                prev = rows.get(d)
                if prev is None or prid > prev[0]:
                    rows[d] = (prid, rate)
        print(f"  RBI {y}-{mth:02d}: {len(entries)} releases")
    if not rows:
        raise http.ProviderError("RBI: no call money observations in the requested window")
    s = pd.Series({d: r for d, (_, r) in rows.items()}, dtype="float64").sort_index()
    out = s.to_frame("rate")
    out.index.name = "date"
    return out
