"""Retrieve the emerging-market overnight rates and FX into data/raw/{name}.csv.

    python scripts/fetch_em.py                  # incremental update of every source
    python scripts/fetch_em.py --full           # full back-fill from 2019 (merged, never truncating)
    python scripts/fetch_em.py --only brl,zar   # selected datasets
    python scripts/fetch_em.py --group auto     # auto | semi | check

Incremental: each run requests from (last stored date - lookback) to today and
merges cell by cell, so revisions of recent days are picked up and nothing old
is lost. Every dataset is independent: a failing source keeps its last valid
file and is reported in data/em_status.json while the others continue.
Banxico needs BANXICO_TOKEN in the environment (GitHub secret).
Exit code is 0 unless --strict is given and at least one dataset failed.
"""
from __future__ import annotations

import argparse
import json
import sys
import traceback
from pathlib import Path

import pandas as pd

import store
from em_sources import EM_BY_KEY, EM_DATASETS
from fetch_data import now_iso, process
from providers.http import ProviderError, scrub

ROOT = Path(__file__).resolve().parent.parent
STATUS_PATH = ROOT / "data" / "em_status.json"


def run(args) -> dict:
    today = store.today()
    keys = [k.strip() for k in args.only.split(",")] if args.only else [d.key for d in EM_DATASETS]
    if args.group:
        keys = [k for k in keys if EM_BY_KEY[k].group == args.group]
    results = {}
    for key in keys:
        ds = EM_BY_KEY[key]
        old = store.read(ds.path, ds.columns)
        # a new dataset, or a series newly added to an existing one (e.g. a currency in
        # fx_ecb), is filled from the study start; otherwise only recent days are asked for
        if args.full or old.dropna(how="all").empty or any(old[c].dropna().empty for c in ds.columns):
            start = pd.Timestamp(ds.backfill_start)
        else:
            start = old.dropna(how="all").index.max() - pd.Timedelta(days=ds.lookback_days)
            start = max(start, pd.Timestamp(ds.backfill_start))     # never reach back before the study start
        end = today + pd.Timedelta(days=ds.future_days)
        attempt = now_iso()
        try:
            new = ds.fetch(start, end)
            r, m, _ = process(ds, new, today, args.accept_revisions)
            res = {"result": r, "message": m, "attempt": attempt}
        except ProviderError as e:
            res = {"result": "unavailable", "message": str(e), "attempt": attempt}
        except Exception as e:                                    # unexpected bug: report, keep old data
            res = {"result": "unavailable", "message": scrub(f"{type(e).__name__}: {e}"), "attempt": attempt}
            traceback.print_exc(limit=2)
        print(f"[{key}] {res['result']}: {res['message']}")
        results[key] = res
    write_status(results)
    return results


def write_status(results: dict) -> None:
    try:
        prev = json.loads(STATUS_PATH.read_text(encoding="utf-8")) if STATUS_PATH.exists() else {}
    except json.JSONDecodeError:
        prev = {}
    prev_by = {s["key"]: s for s in prev.get("sources", [])}
    out = []
    for ds in EM_DATASETS:
        df = store.read(ds.path, ds.columns)
        cov = {c: store.column_coverage(df[c]) for c in ds.columns}
        res = results.get(ds.key)
        p = prev_by.get(ds.key, {})
        entry = {
            "key": ds.key, "provider": ds.provider, "url": ds.url, "group": ds.group, "unit": ds.unit,
            "file": f"data/raw/{ds.file}", "lag_tr": ds.lag_tr, "lag_en": ds.lag_en, "coverage": cov,
            "lastAttempt": res["attempt"] if res else p.get("lastAttempt"),
            "lastSuccess": res["attempt"] if res and res["result"] == "ok" else p.get("lastSuccess"),
            "status": res["result"] if res else p.get("status", "not retrieved yet"),
            "message": res["message"] if res else p.get("message", ""),
        }
        out.append(entry)
    status = {"generated": now_iso(), "schema": 1, "sources": out}
    if store.write_json_if_changed(STATUS_PATH, status, volatile=("generated",), ensure_ascii=False, indent=1):
        print("em_status.json updated")


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--full", action="store_true", help="full historical back-fill")
    ap.add_argument("--only", default="", help="comma-separated dataset keys")
    ap.add_argument("--group", default="", choices=["", "auto", "semi", "check"])
    ap.add_argument("--accept-revisions", action="store_true", help="accept large revisions of old history")
    ap.add_argument("--strict", action="store_true", help="non-zero exit if any dataset failed")
    args = ap.parse_args(argv)
    results = run(args)
    failed = [k for k, r in results.items() if r["result"] != "ok"]
    if failed:
        print(f"::warning::EM datasets not updated (previous valid data kept): {', '.join(failed)}")
    return 1 if (args.strict and failed) else 0


if __name__ == "__main__":
    sys.exit(main())
