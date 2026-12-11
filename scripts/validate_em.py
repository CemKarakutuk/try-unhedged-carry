"""Validate the EM spread outputs before they are published.

    python scripts/validate_em.py --baseline /tmp/data_before [--restore-on-fail]

Checks data/em_carry.json against the copy taken before the update: same start,
no shorter history, equal array lengths, positive FX, non-falling accrual indices, and no secret (EVDS or
Banxico key) in any public file. With --restore-on-fail the EM files (data/raw EM
CSVs, em_carry.*, em_status.json) are put back from the baseline and the error is
recorded in data/em_status.json. Exit code 1 on failure.
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
EM_FILES = ["em_carry.json", "em_carry.csv", "em_status.json",
            *[f"raw/{n}.csv" for n in ("brl", "mxn", "zar", "cop", "huf", "idr", "inr", "fx_ecb", "cop_trm", "bis_cbpol")]]
PUBLIC_GLOBS = ["data/*.json", "data/*.csv", "data/store/*.csv", "data/raw/*.csv", "*.html", "assets/js/*.js", "README.md"]


def load(p: Path):
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else None


def validate(baseline: Path | None) -> list[str]:
    errs: list[str] = []
    js = load(DATA / "em_carry.json")
    if js is None:
        return ["em_carry.json missing"]
    n = len(js.get("dates", []))
    if n < 1900:
        errs.append(f"em_carry.json: only {n} valuation days")
    if js["dates"] != sorted(set(js["dates"])):
        errs.append("em_carry.json: dates not strictly increasing")
    for grp in ("cur", "funding"):
        for c, v in js.get(grp, {}).items():
            for k in ("idx", "fx", "rates"):
                if k == "rates" and k not in v:                    # older file without rates
                    continue
                if len(v[k]) != n:
                    errs.append(f"em_carry.json: {c}.{k} length {len(v[k])} != {n}")
                if k != "rates" and any(x is not None and x <= 0 for x in v[k]):     # rates may be negative (€STR, TONA)
                    errs.append(f"em_carry.json: {c}.{k} has non-positive values")
                if k == "rates" and any(x is not None and not -5 <= x <= 150 for x in v[k]):
                    errs.append(f"em_carry.json: {c}.rates outside -5..150 %")
            vals = [x for x in v["idx"] if x is not None]
            if any(b < a * 0.999 for a, b in zip(vals, vals[1:])):
                errs.append(f"em_carry.json: {c} accrual index falls")
            if grp == "cur" and len(v["pol"]) != n:
                errs.append(f"em_carry.json: {c}.pol length mismatch")
    for c in ("TRY", "BRL", "MXN", "ZAR", "COP", "HUF", "IDR", "INR", "PLN", "CZK"):
        if c not in js.get("cur", {}):
            errs.append(f"em_carry.json: currency {c} missing")
    base = load(baseline / "em_carry.json") if baseline else None
    if base:
        if js["dates"][0] != base["dates"][0]:
            errs.append(f"em_carry.json: first date moved {base['dates'][0]} -> {js['dates'][0]}")
        if n < len(base["dates"]):
            errs.append(f"em_carry.json: history truncated ({len(base['dates'])} -> {n} days)")
        for c, v in base["cur"].items():
            had = sum(1 for x, p in zip(v["idx"], v["pol"]) if x is not None and p == "0")
            cur = js["cur"].get(c, {})
            now = sum(1 for x, p in zip(cur.get("idx", []), cur.get("pol", "")) if x is not None and p == "0")
            if now < had:
                errs.append(f"em_carry.json: {c} days on market rates fell {had} -> {now}")
    for name in ("EVDS_API_KEY", "BANXICO_TOKEN"):
        key = os.environ.get(name, "").strip()
        if not key:
            continue
        for g in PUBLIC_GLOBS:
            for p in ROOT.glob(g):
                if key in p.read_text(encoding="utf-8", errors="ignore"):
                    errs.append(f"SECRET LEAK: {name} found in {p.relative_to(ROOT)}")
    return errs


def restore(baseline: Path, errs: list[str]) -> None:
    for rel in EM_FILES:
        src, dest = baseline / rel, DATA / rel
        if src.exists():
            shutil.copy2(src, dest)
        elif dest.exists() and rel.startswith("em_carry"):
            dest.unlink()
    st = load(DATA / "em_status.json") or {"sources": []}
    st["pipelineError"] = "EM data failed validation; previous valid files kept: " + " | ".join(errs)[:2000]
    (DATA / "em_status.json").write_text(json.dumps(st, ensure_ascii=False, indent=1), encoding="utf-8")


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--baseline", type=Path)
    ap.add_argument("--restore-on-fail", action="store_true")
    a = ap.parse_args(argv)
    errs = validate(a.baseline)
    if errs:
        for e in errs:
            print(f"::error::{e}")
        if a.restore_on_fail and a.baseline:
            restore(a.baseline, errs)
            print("Previous valid EM files restored.")
        return 1
    st_path = DATA / "em_status.json"
    st = load(st_path)
    if st and st.pop("pipelineError", None) is not None:
        st_path.write_text(json.dumps(st, ensure_ascii=False, indent=1), encoding="utf-8")
    print("EM validation passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
