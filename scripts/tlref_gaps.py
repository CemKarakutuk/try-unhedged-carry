"""TLREF fixings that CBRT EVDS leaves empty, filled from Borsa İstanbul's own table.

EVDS (TP.BISTTLREF.ORAN) has no value on 24 business days between May 2022 and
August 2025, although Borsa İstanbul published a rate. The store keeps exactly what
EVDS returned; these values are added when the series is read, and only on days that
are still empty, so a later EVDS value always wins.

Source: https://www.borsaistanbul.com/endeksler/tlref (percent per year)
"""
from __future__ import annotations

import pandas as pd

BIST = {
    "2022-05-05": 13.7583,
    "2022-09-30": 12.8932,
    "2022-10-11": 11.9903,
    "2022-11-02": 10.9148,
    "2022-11-15": 10.9633,
    "2022-11-25": 9.4345,
    "2023-01-12": 9.0334,
    "2023-01-16": 9.4933,
    "2023-01-19": 9.0949,
    "2023-03-16": 8.6585,
    "2023-03-23": 9.1882,
    "2024-03-19": 46.4931,
    "2024-04-29": 52.9902,
    "2024-06-25": 50.3044,
    "2024-07-11": 48.8839,
    "2024-08-14": 49.2517,
    "2024-08-22": 50.5604,
    "2024-09-04": 52.9909,
    "2024-11-05": 49.9327,
    "2025-01-22": 46.4401,
    "2025-01-24": 44.2728,
    "2025-03-27": 45.8994,
    "2025-05-05": 48.9945,
    "2025-08-25": 42.7591,
}


def fill(s: pd.Series) -> pd.Series:
    """The series with the missing fixings added, inside its own date range only."""
    have = s.dropna()
    if have.empty:
        return s
    add = pd.Series(BIST, dtype="float64")
    add.index = pd.to_datetime(add.index, format="%Y-%m-%d")
    add = add[(add.index > have.index[0]) & (add.index < have.index[-1]) & ~add.index.isin(have.index)]
    if add.empty:
        return s
    out = s.reindex(s.index.union(add.index))
    out.loc[add.index] = add
    out.index.name, out.name = s.index.name, s.name
    return out
