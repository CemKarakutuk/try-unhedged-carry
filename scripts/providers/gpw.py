"""GPW Benchmark: WIRON, the Polish overnight index (yearly PDF archive + delayed-data page, anonymous).

  past years:   GET https://gpwbenchmark.pl/pub/BENCHMARK/files/Dane/PDF/WIRON_{YYYY}.pdf
                text rows "2019-01-02 1.267 - - -"  (Index Date, WIRON, WIRON_1M, _3M, _6M)
  current year: GET https://gpwbenchmark.pl/delayed_data
                HTML table (published with a 5-day delay) for the whole current year:
                Index Date | POLSTR | POLSTR 1M/3M/6M | POLSTR CI | (gap) | WIRON | WIRON 1M/3M/6M

WIRON is the turnover-weighted rate of unsecured overnight PLN deposits, percent per year,
ACT/365 (PLN money-market convention), dated the index day. The archive starts on
2 January 2019 (pre-production history). POLSTR, the successor index, only starts in
2021, so WIRON is used for one consistent series from 2019.

The server resets connections from Python's urllib (TLS fingerprint), but answers curl
with a browser user agent; downloads therefore go through curl (present on GitHub's
Ubuntu runners). A missing PDF for the latest finished year (not yet published in early
January) is skipped: those days come from the delayed-data page or earlier runs.
"""
from __future__ import annotations

import html
import io
import re
import shutil
import subprocess

import pandas as pd

from . import http

PDF = "https://gpwbenchmark.pl/pub/BENCHMARK/files/Dane/PDF/WIRON_{year}.pdf"
PAGE = "https://gpwbenchmark.pl/delayed_data"
DOCS = "https://gpwbenchmark.pl/historical_data"
UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/130 Safari/537.36")
ROW = re.compile(r"^(\d{4}-\d{2}-\d{2})\s+(-?\d+\.\d+|-)(?:\s|$)")


class NotPublished(http.ProviderError):
    """The yearly PDF does not exist (yet)."""


def _download(url: str) -> bytes:
    if not shutil.which("curl"):
        raise http.ProviderError("GPW: curl not available")
    out = subprocess.run(["curl", "-sS", "-L", "--max-time", "90", "--retry", "3", "--retry-delay", "5",
                          "-A", UA, "-H", "Accept-Language: en", "-w", "\n%{http_code}", url],
                         capture_output=True, timeout=400)
    if out.returncode != 0:
        raise http.ProviderError(f"GPW: download failed (curl exit {out.returncode})")
    body, _, code = out.stdout.rpartition(b"\n")
    if code.strip() == b"404":
        raise NotPublished(f"GPW: {url.rsplit('/', 1)[-1]} not published")
    if code.strip() != b"200":
        raise http.ProviderError(f"GPW: HTTP {code.decode(errors='ignore').strip()}")
    return body


def parse_pdf_text(text: str, year: int) -> pd.Series:
    if "WIRON" not in text:
        raise http.ProviderError(f"GPW: WIRON_{year}.pdf does not hold the WIRON table")
    vals = {}
    for ln in text.splitlines():
        m = ROW.match(ln.strip())
        if not m or m.group(2) == "-":
            continue
        if not m.group(1).startswith(str(year)):
            raise http.ProviderError(f"GPW: WIRON_{year}.pdf holds a row dated {m.group(1)}")
        vals[pd.Timestamp(m.group(1))] = float(m.group(2))
    if not vals:
        raise http.ProviderError(f"GPW: no rows in WIRON_{year}.pdf")
    return pd.Series(vals, dtype="float64")


def parse_pdf(body: bytes, year: int) -> pd.Series:
    if not body.startswith(b"%PDF"):
        raise http.ProviderError(f"GPW: WIRON_{year}.pdf is not a PDF")
    from pypdf import PdfReader                    # only needed here
    text = "\n".join(p.extract_text() or "" for p in PdfReader(io.BytesIO(body)).pages)
    return parse_pdf_text(text, year)


def parse_page(text: str) -> pd.Series:
    if "WIRON" not in text:
        raise http.ProviderError("GPW: delayed-data page does not mention WIRON")
    vals = {}
    for row in re.findall(r"<tr[^>]*>(.*?)</tr>", text, re.S):
        cells = [html.unescape(re.sub(r"<[^>]+>", "", c)).strip() for c in re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", row, re.S)]
        if not cells or not re.match(r"\d{4}-\d{2}-\d{2}$", cells[0]):
            continue
        # the WIRON block follows the empty separator column after the POLSTR block
        try:
            gap = cells.index("", 1)
        except ValueError:
            raise http.ProviderError("GPW: delayed-data table layout changed (no POLSTR/WIRON separator)")
        v = cells[gap + 1] if gap + 1 < len(cells) else "-"
        if v in ("-", ""):
            continue
        vals[pd.Timestamp(cells[0])] = float(v)
    if not vals:
        raise http.ProviderError("GPW: no WIRON rows on the delayed-data page")
    return pd.Series(vals, dtype="float64")


def fetch(start: pd.Timestamp, end: pd.Timestamp) -> pd.DataFrame:
    this_year = end.year                             # fetch_em asks up to today: end is in the current year
    parts = []
    for year in range(start.year, min(end.year, this_year) + 1):
        if year == this_year:
            continue
        try:
            parts.append(parse_pdf(_download(PDF.format(year=year)), year))
        except NotPublished:
            if year < this_year - 1:
                raise
    if end.year >= this_year - 1:                    # current year (and the turn of the year)
        parts.append(parse_page(_download(PAGE).decode("utf-8", errors="ignore")))
    s = pd.concat(parts).sort_index()
    s = s[~s.index.duplicated(keep="last")]
    s = s[(s.index >= start) & (s.index <= end)]
    if s.empty:
        raise http.ProviderError("GPW: no WIRON observations in the requested window")
    out = s.to_frame("rate")
    out.index.name = "date"
    return out
