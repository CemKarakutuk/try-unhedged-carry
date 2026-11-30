"""Validate the EM spread outputs before they are published.

    python scripts/validate_em.py --baseline /tmp/data_before [--restore-on-fail]

Checks data/em_spreads.json against the copy taken before the update: same start,
no shorter history, equal array lengths, plausible values, and no secret (EVDS or
Banxico key) in any public file. With --restore-on-fail the EM files (data/raw EM
CSVs, em_spreads.*, em_status.json) are put back from the baseline and the error is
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
EM_FILES = ["em_spreads.json", "em_spreads.csv", "em_status.json",
            *[f"raw/{n}.csv" for n in ("brl", "mxn", "zar", "cop", "huf", "idr", "inr", "fx_ecb", "cop_trm", "bis_cbpol")]]
PUBLIC_GLOBS = ["data/*.json", "data/*.csv", "data/store/*.csv", "data/raw/*.csv", "*.html", "assets/js/*.js", "README.md"]


def load(p: Path):
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else None


def validate(baseline: Path | None) -> list[str]:
    errs: list[str] = []
    js = load(DATA / "em_spreads.json")
    if js is None:
        return ["em_spreads.json missing"]
    n = len(js.get("dates", []))
    if n < 2800:
        errs.append(f"em_spreads.json: only {n} days")
    if js["dates"] != sorted(set(js["dates"])):
        errs.append("em_spreads.json: dates not strictly increasing")
    for c, v in js.get("em", {}).items():
        for k in ("cc", "native"):
            if len(v[k]) != n:
                errs.append(f"em_spreads.json: {c}.{k} length {len(v[k])} != {n}")
        if len(v["src"]) != n:
            errs.append(f"em_spreads.json: {c}.src length mismatch")
        if any(x is not None and not (-5 <= x <= 150) for x in v["cc"]):
            errs.append(f"em_spreads.json: {c} rate outside [-5, 150]")
    for c, v in js.get("funding", {}).items():
        if len(v["cc"]) != n:
            errs.append(f"em_spreads.json: funding {c} length mismatch")
    for c, v in js.get("fxEur", {}).items():
        if len(v) != n or any(x is not None and x <= 0 for x in v):
            errs.append(f"em_spreads.json: FX {c} length mismatch or non-positive value")
    base = load(baseline / "em_spreads.json") if baseline else None
    if base:
        if js["dates"][0] != base["dates"][0]:
            errs.append(f"em_spreads.json: first date moved {base['dates'][0]} -> {js['dates'][0]}")
        if n < len(base["dates"]):
            errs.append(f"em_spreads.json: history truncated ({len(base['dates'])} -> {n} days)")
        for c, v in base["em"].items():
            had = sum(1 for s in v["src"] if s == "m")
            now = js["em"].get(c, {}).get("src", "").count("m")
            if now < had:
                errs.append(f"em_spreads.json: {c} market observations fell {had} -> {now}")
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
        elif dest.exists() and rel.startswith("em_spreads"):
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
