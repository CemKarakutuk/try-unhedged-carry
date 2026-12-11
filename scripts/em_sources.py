"""Registry of the emerging-market overnight-rate and FX datasets.

Each dataset is one CSV in data/raw/ (date column + one column per series, native
units of the source) and is retrieved, merged, validated and written on its own
by scripts/fetch_em.py, using the same store rules as the TRY datasets
(store.merge / store.validate / store.write_frame): history is never shortened and
a failing source keeps its last valid file.

Day-count conventions recorded here are used by scripts/update_em.py.
"""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from providers import banrep, banxico, bcb, bi, bis, cnb, ecbfx, gpw, mnb, rbi, sarb
from sources import Dataset

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"


@dataclass
class EMDataset(Dataset):
    group: str = "auto"            # auto | semi (scraped / file download) | check
    lag_tr: str = ""
    lag_en: str = ""

    @property
    def path(self) -> Path:
        return RAW / self.file


RATE = (-5.0, 150.0)
EM_DATASETS: list[EMDataset] = [
    # ── automatic sources (official APIs) ───────────────────────────────────
    EMDataset("brl", "brl.csv", ["rate"], "daily", "Banco Central do Brasil (SGS 1178)", bcb.DOCS, bcb.fetch,
              lookback_days=30, ranges={"rate": RATE}, min_start={"rate": "2019-01-02"}, min_count={"rate": 1500},
              unit="percent p.a., Selic, 252 business-day compounding", group="auto",
              lag_tr="Aynı iş günü", lag_en="Same business day"),
    EMDataset("mxn", "mxn.csv", ["tiie_fondeo", "fondeo_bancario"], "daily", "Banco de México (SIE SF331451, SF43773)",
              banxico.DOCS, banxico.fetch, lookback_days=30,
              ranges={"tiie_fondeo": RATE, "fondeo_bancario": RATE},
              unit="percent p.a., simple, ACT/360", group="auto",
              lag_tr="Ertesi iş günü", lag_en="Next business day"),
    EMDataset("zar", "zar.csv", ["zaronia", "sabor"], "daily", "South African Reserve Bank (MMRD855A, MMRD851A)",
              sarb.DOCS, sarb.fetch, lookback_days=30,
              ranges={"zaronia": RATE, "sabor": RATE}, min_start={"sabor": "2019-01-02", "zaronia": "2022-11-01"},
              min_count={"sabor": 1500}, unit="percent p.a., simple, ACT/365", group="auto",
              lag_tr="Ertesi iş günü", lag_en="Next business day"),
    EMDataset("fx_ecb", "fx_ecb.csv", ecbfx.CURRENCIES, "daily", "European Central Bank (EXR)", ecbfx.DOCS, ecbfx.fetch,
              lookback_days=30, ranges={c: (0.0, 100_000.0) for c in ecbfx.CURRENCIES},
              min_start={c: "2019-01-02" for c in ecbfx.CURRENCIES}, min_count={c: 1500 for c in ecbfx.CURRENCIES},
              unit="units of currency per 1 EUR, 14:10 CET", group="auto",
              lag_tr="Aynı gün 16:00 CET", lag_en="Same day, 16:00 CET"),
    EMDataset("cop_trm", "cop_trm.csv", ["trm"], "daily", "Banco de la República (TRM; fallback Frankfurter BANREP)",
              banrep.DOCS, banrep.fetch_trm, lookback_days=30, future_days=4, ranges={"trm": (500.0, 20_000.0)},
              min_start={"trm": "2019-01-01"}, min_count={"trm": 2500},
              unit="COP per USD, dated the day it is valid (set on the previous business day)", group="auto",
              lag_tr="Önceki iş günü belirlenir", lag_en="Set on the previous business day"),
    # ── semi-automatic sources (portal back-ends, file downloads, form scraping) ─
    EMDataset("cop", "cop.csv", ["rate"], "daily", "Banco de la República (IBR overnight, SUAMECA 241)",
              banrep.DOCS, banrep.fetch_ibr, lookback_days=30, ranges={"rate": RATE},
              min_start={"rate": "2019-01-02"}, min_count={"rate": 1500},
              unit="percent p.a., nominal, ACT/360", group="semi",
              lag_tr="Aynı gün 11:45 (Bogotá)", lag_en="Same day, 11:45 Bogotá"),
    EMDataset("huf", "huf.csv", ["rate"], "daily", "Magyar Nemzeti Bank (HUFONIA)", mnb.DOCS, mnb.fetch,
              lookback_days=30, ranges={"rate": RATE}, min_start={"rate": "2019-01-02"}, min_count={"rate": 1500},
              unit="percent p.a., simple, ACT/360", group="semi",
              lag_tr="Ertesi iş günü 10:30", lag_en="Next business day, 10:30"),
    EMDataset("pln", "pln.csv", ["rate"], "daily", "GPW Benchmark (WIRON)", gpw.DOCS, gpw.fetch,
              lookback_days=30, ranges={"rate": RATE}, min_start={"rate": "2019-01-02"}, min_count={"rate": 1500},
              unit="percent p.a., simple, ACT/365", group="semi",
              lag_tr="5 iş günü gecikmeli", lag_en="Published with a 5-day delay"),
    EMDataset("czk", "czk.csv", ["rate"], "daily", "Česká národní banka (CZEONIA)", cnb.DOCS, cnb.fetch,
              lookback_days=30, ranges={"rate": RATE}, min_start={"rate": "2019-01-02"}, min_count={"rate": 1500},
              unit="percent p.a., simple, ACT/360", group="semi",
              lag_tr="Ertesi iş günü", lag_en="Next business day"),
    EMDataset("idr", "idr.csv", ["rate"], "daily", "Bank Indonesia (INDONIA)", bi.DOCS, bi.fetch,
              lookback_days=45, ranges={"rate": RATE}, min_start={"rate": "2019-01-02"}, min_count={"rate": 1500},
              unit="percent p.a., simple, ACT/360", group="semi",
              lag_tr="Aynı iş günü", lag_en="Same business day"),
    EMDataset("inr", "inr.csv", ["rate"], "daily", "Reserve Bank of India (WACR, Money Market Operations)",
              rbi.DOCS, rbi.fetch, lookback_days=21, ranges={"rate": RATE},
              min_start={"rate": "2019-01-02"}, min_count={"rate": 1500},
              unit="percent p.a., simple, ACT/365", group="semi",
              lag_tr="Ertesi iş günü", lag_en="Next business day"),
    # ── backup and plausibility check ───────────────────────────────────────
    EMDataset("bis_cbpol", "bis_cbpol.csv", list(bis.AREAS.values()), "daily", "BIS (WS_CBPOL)", bis.DOCS, bis.fetch,
              lookback_days=60, ranges={c: RATE for c in bis.AREAS.values()},
              min_start={c: "2019-01-02" for c in bis.AREAS.values()},
              unit="percent p.a., central bank policy rate", group="check",
              lag_tr="BIS güncellemesine bağlı (haftalık)", lag_en="Depends on BIS update (weekly)"),
]
EM_BY_KEY = {d.key: d for d in EM_DATASETS}
