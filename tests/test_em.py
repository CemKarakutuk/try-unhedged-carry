"""EM overnight-rate providers, store safety and spread build (all offline)."""
import json
import math
import os

import numpy as np
import pandas as pd
import pytest

from providers import banrep, banxico, bcb, bi, bis, cnb, ecbfx, gpw, http, mnb, sarb


# ── Providers: parsing ────────────────────────────────────────────────────
def test_bcb_parse_and_chunks():
    df = bcb.parse('[{"data":"26/11/2026","valor":"13.65"},{"data":"27/11/2026","valor":"13.65"}]')
    assert list(df.index.strftime("%Y-%m-%d")) == ["2026-11-26", "2026-11-27"] and df["rate"].iloc[-1] == 13.65
    parts = list(bcb.chunks(pd.Timestamp("2019-01-01"), pd.Timestamp("2026-11-30")))
    assert parts[0][0] == pd.Timestamp("2019-01-01") and parts[-1][1] == pd.Timestamp("2026-11-30")
    assert all((b - a).days < 3653 for a, b in parts)                     # SGS: at most 10 years per request
    assert all(parts[i + 1][0] - parts[i][1] == pd.Timedelta(days=1) for i in range(len(parts) - 1))
    with pytest.raises(http.ProviderError):
        bcb.parse('{"erro": "x"}')


def bmx(title="TIIE de Fondeo a un día hábil bancario", sid="SF331451", dato="7.25"):
    return json.dumps({"bmx": {"series": [{"idSerie": sid, "titulo": title,
                                           "datos": [{"fecha": "26/11/2026", "dato": dato},
                                                     {"fecha": "27/11/2026", "dato": "N/E"}]}]}})


def test_banxico_parse_checks_title_and_missing():
    df, titles = banxico.parse(bmx())
    assert df["tiie_fondeo"].dropna().to_dict() == {pd.Timestamp("2026-11-26"): 7.25}
    with pytest.raises(http.ProviderError, match="not a funding"):
        banxico.parse(bmx(title="TIIE a 28 días"))
    with pytest.raises(http.ProviderError, match="unexpected series"):
        banxico.parse(bmx(sid="SF43783"))


def test_banxico_token_required_and_masked(monkeypatch):
    monkeypatch.delenv("BANXICO_TOKEN", raising=False)
    with pytest.raises(http.ProviderError, match="BANXICO_TOKEN"):
        banxico.fetch(pd.Timestamp("2026-11-01"), pd.Timestamp("2026-11-30"))
    monkeypatch.setenv("BANXICO_TOKEN", "tok-secret-123")
    seen = {}

    def opener(req, timeout):
        seen["hdr"] = req.get_header("Bmx-token")
        raise http.urllib.error.HTTPError(req.full_url, 401, "tok-secret-123 rejected", {}, None)
    monkeypatch.setattr(http, "opener", opener)
    with pytest.raises(http.ProviderError) as e:
        banxico.fetch(pd.Timestamp("2026-11-01"), pd.Timestamp("2026-11-30"))
    assert seen["hdr"] == "tok-secret-123" and "tok-secret-123" not in str(e.value)
    assert "tok-secret-123" not in seen.get("url", "")


def test_sarb_parse_checks_description():
    rows = [{"Period": "2026-11-27T00:00:00", "Description": "South African Overnight Index Average (ZARONIA)", "Value": 7.122}]
    s = sarb.parse(json.dumps(rows), "MMRD855A")
    assert s.name == "zaronia" and s.iloc[0] == 7.122
    with pytest.raises(http.ProviderError):
        sarb.parse(json.dumps(rows), "MMRD851A")                    # SABOR code must describe SABOR


def test_banrep_suameca_bogota_dates_and_checks():
    payload = [{"id": 241, "nombre": "Indicador Bancario de Referencia (IBR) overnight, nominal",
                "unidad": "Tasa nominal, base 360", "data": [[1795669200000, 11.423], [1795755600000, 11.403]]}]
    s = banrep.parse_suameca(json.dumps(payload), banrep.IBR)
    assert list(s.index.strftime("%Y-%m-%d")) == ["2026-11-26", "2026-11-27"]   # midnight UTC-5, not UTC
    payload[0]["unidad"] = "Tasa efectiva"
    with pytest.raises(http.ProviderError):
        banrep.parse_suameca(json.dumps(payload), banrep.IBR)


def test_frankfurter_trm_expands_validity_blocks():
    rows = [{"date": "2026-11-25", "base": "USD", "quote": "COP", "rate": 3592.03},
            {"date": "2026-11-26", "base": "USD", "quote": "COP", "rate": 3630.89},
            {"date": "2026-11-28", "base": "USD", "quote": "COP", "rate": 3498.46}]
    s = banrep.parse_frankfurter(json.dumps(rows), pd.Timestamp("2026-11-28"))
    assert s.to_dict() == {pd.Timestamp("2026-11-25"): 3592.03, pd.Timestamp("2026-11-26"): 3630.89,
                           pd.Timestamp("2026-11-27"): 3630.89, pd.Timestamp("2026-11-28"): 3498.46}


def test_mnb_parse_year_sheets(monkeypatch):
    import datetime as dt
    sheets = {
        "2010": pd.DataFrame([["Date", "HUFONIA", "Turnover"], ["dátum", "HUFONIA", "forgalom"],
                              [dt.datetime(2010, 12, 31), 5.1, 1], [dt.datetime(2011, 1, 3), 5.2, 1]]),
        "2011": pd.DataFrame([["Date", "HUFONIA", "Turnover"], ["dátum", "HUFONIA", "forgalom"],
                              [dt.datetime(2011, 1, 3), 5.2, 1], [dt.datetime(2011, 1, 4), None, 1]]),
        "info": pd.DataFrame([["A HUFONIA definíciója"]]),
    }
    monkeypatch.setattr(pd, "read_excel", lambda *a, **k: sheets)
    df = mnb.parse(b"x")
    assert list(df.index.strftime("%Y-%m-%d")) == ["2010-12-31", "2011-01-03"]     # duplicate collapsed, blank dropped
    sheets["2011"].iloc[0, 1] = "Turnover"
    sheets["2011"].iloc[1, 1] = "forgalom"
    with pytest.raises(http.ProviderError):
        mnb.parse(b"x")


BI_PAGE = """
<form><input type="hidden" name="__VIEWSTATE" value="abc" />
<input type="text" name="ctl00$PlaceHolderMain$g_f2e9b24b_3422_4563_9e4a_0f108e569fd4$ctl00$dtBulanFrom" value="" /></form>
<table><tr><th>Publication Date</th><th>INDONIA(%)</th></tr><tr><td></td><td></td></tr>
<tr><td>30 Nov 2026</td><td>5.45919</td></tr><tr><td>27 Nov 2026</td><td>5.48291</td></tr></table>
<table><tr><th>Publication Date</th><th>Compounded INDONIA</th><th>INDONIA Index</th></tr>
<tr><td>30 Days (%)</td><td>90 Days (%)</td><td>180 Days (%)</td><td>360 Days (%)</td></tr>
<tr><td>30 Nov 2026</td><td>5.20864</td><td>5.44917</td><td>5.80691</td><td>5.09628</td><td>1.453794858</td></tr>
<tr><td>27 Nov 2026</td><td>5.17160</td><td>5.47085</td><td>5.80882</td><td>5.08439</td><td>1.453130909</td></tr></table>
"""


def test_cnb_czeonia_parse_skips_days_without_trades():
    text = "Date|Volume (CZK mio)|Rate\n02 Jan 2019|58142|0.85\n03 Jan 2019|0|\n04 Jan 2019|1200|1.10\n\n"
    df = cnb.parse(text)
    assert df["rate"].to_dict() == {pd.Timestamp("2019-01-02"): 0.85, pd.Timestamp("2019-01-04"): 1.10}
    with pytest.raises(http.ProviderError, match="header"):
        cnb.parse("<!DOCTYPE html><html>")
    with pytest.raises(http.ProviderError, match="date"):
        cnb.parse("Date|Volume (CZK mio)|Rate\n2019-01-02|1|0.85")


def test_cnb_fetch_one_request_per_year_and_year_check(monkeypatch):
    urls = []

    def fake(url, headers=None, **kw):
        urls.append(url)
        y = url.rsplit("=", 1)[1]
        body = f"Date|Volume (CZK mio)|Rate\n02 Jan {y}|10|3.00\n30 Dec {y}|10|3.10\n"

        class R:
            def text(self):
                return body
        return R()
    monkeypatch.setattr(http, "get", fake)
    df = cnb.fetch(pd.Timestamp("2025-12-01"), pd.Timestamp("2026-12-11"))
    assert [u.rsplit("=", 1)[1] for u in urls] == ["2025", "2026"]
    assert list(df.index.strftime("%Y-%m-%d")) == ["2025-12-30", "2026-01-02"]          # window applied
    monkeypatch.setattr(http, "get", lambda url, headers=None, **kw: type("R", (), {
        "text": lambda self: "Date|Volume (CZK mio)|Rate\n02 Jan 2026|10|3.00\n"})())
    with pytest.raises(http.ProviderError, match="other years"):
        cnb.fetch(pd.Timestamp("2025-01-01"), pd.Timestamp("2025-12-31"))


def test_gpw_wiron_pdf_text_and_page():
    s = gpw.parse_pdf_text("Data Wskaźnika/\nIndex Date WIRON WIRON_1M WIRON_3M WIRON_6M\n"
                           "2019-01-02 1.267 - - -\n2019-01-03 - - - -\n2019-01-04 1.233 - - -\n", 2019)
    assert s.to_dict() == {pd.Timestamp("2019-01-02"): 1.267, pd.Timestamp("2019-01-04"): 1.233}
    with pytest.raises(http.ProviderError, match="dated"):
        gpw.parse_pdf_text("WIRON\n2020-01-02 1.0 - - -\n", 2019)
    page = ("<p>POLSTR WIRON</p><table><tr><th>Index Date</th></tr>"
            "<tr><td>2026-12-04</td><td>-</td><td>3.6</td><td>3.5</td><td>3.5</td><td>128.5</td><td></td><td>-</td><td>3.2</td></tr>"
            "<tr><td>2026-12-03</td><td>3.408</td><td>3.6</td><td>3.5</td><td>3.5</td><td>128.5</td><td></td><td>3.128</td><td>3.2</td></tr>"
            "</table>")
    assert gpw.parse_page(page).to_dict() == {pd.Timestamp("2026-12-03"): 3.128}       # WIRON, not POLSTR; "-" skipped
    with pytest.raises(http.ProviderError):
        gpw.parse_page("<html>maintenance</html>")


def test_gpw_fetch_years_and_unpublished_last_year(monkeypatch):
    got = []

    def fake(url):
        got.append(url.rsplit("/", 1)[-1])
        if url.endswith("delayed_data"):
            return b"WIRON <tr><td>2027-01-04</td><td>4.0</td><td></td><td>3.9</td></tr>"
        year = int(url[-8:-4])
        if year == 2026:
            raise gpw.NotPublished("not yet")
        return b"%PDF"
    monkeypatch.setattr(gpw, "_download", fake)
    monkeypatch.setattr(gpw, "parse_pdf", lambda body, year: pd.Series({pd.Timestamp(f"{year}-06-03"): 1.0}))
    df = gpw.fetch(pd.Timestamp("2024-01-01"), pd.Timestamp("2027-01-08"))
    assert got == ["WIRON_2024.pdf", "WIRON_2025.pdf", "WIRON_2026.pdf", "delayed_data"]
    assert list(df.index.strftime("%Y-%m-%d")) == ["2024-06-03", "2025-06-03", "2027-01-04"]
    got.clear()
    gpw.fetch(pd.Timestamp("2027-01-01"), pd.Timestamp("2027-01-08"))                   # incremental: page only
    assert got == ["delayed_data"]


def test_bi_parse_and_act360():
    assert bi.form_state(BI_PAGE)["__VIEWSTATE"] == "abc"
    r = bi.parse(BI_PAGE)["rate"]
    idx = bi.parse_index(BI_PAGE)
    # INDONIA of 27 Nov accrues 3 calendar days to 30 Nov on an ACT/360 basis (live values from BI)
    implied = (idx.iloc[1] / idx.iloc[0] - 1) * 360 / 3 * 100
    assert abs(implied - r.loc["2026-11-27"]) < 2e-3
    assert abs((idx.iloc[1] / idx.iloc[0] - 1) * 365 / 3 * 100 - r.loc["2026-11-27"]) > 0.05
    with pytest.raises(http.ProviderError):
        bi.parse("<table><tr><th>Date</th><th>JIBOR</th></tr></table>")


def test_bis_and_ecb_parse():
    b = bis.parse("REF_AREA,TIME_PERIOD,OBS_VALUE\nBR,2026-11-24,13.75\nIN,2026-11-24,5.5\nUS,2026-11-24,4\n")
    assert set(b.columns) == {"BRL", "INR"} and b.loc["2026-11-24", "BRL"] == 13.75
    e = ecbfx.parse("CURRENCY,CURRENCY_DENOM,EXR_TYPE,TIME_PERIOD,OBS_VALUE\n"
                    "USD,EUR,SP00,2026-11-30,1.0894\nBRL,EUR,SP00,2026-11-30,6.0563\n")
    assert e.loc["2026-11-30", "USD"] == 1.0894 and list(e.columns) == ["BRL", "USD"]
    with pytest.raises(http.ProviderError):
        ecbfx.parse("CURRENCY,CURRENCY_DENOM,EXR_TYPE,TIME_PERIOD,OBS_VALUE\nUSD,GBP,SP00,2026-11-30,1\n")


def test_intermediate_ca_only_for_listed_host():
    assert http.ssl_context("https://suameca.banrep.gov.co/x") is not None
    assert http.ssl_context("https://api.bcb.gov.br/x") is None


# ── fetch_em: last valid data are kept ───────────────────────────────────
@pytest.fixture
def em_sandbox(sandbox, monkeypatch):
    import em_sources
    import fetch_em
    import update_em
    monkeypatch.setattr(em_sources, "RAW", sandbox / "raw")
    monkeypatch.setattr(fetch_em, "STATUS_PATH", sandbox / "em_status.json")
    monkeypatch.setattr(update_em, "RAW", sandbox / "raw")
    monkeypatch.setattr(update_em, "STORE", sandbox / "store")
    # the build must write where the tests read it (em_carry.*), not to the old em_spreads.* names
    monkeypatch.setattr(update_em, "OUT_JSON", sandbox / "em_carry.json")
    monkeypatch.setattr(update_em, "OUT_CSV", sandbox / "em_carry.csv")
    # The sandbox is a copy of the live data/raw, which grows with every run: freeze the clock at the
    # business day after the last BRL observation, not at a fixed date that the data will overtake.
    last = pd.read_csv(sandbox / "raw" / "brl.csv", usecols=["date"])["date"].max()
    monkeypatch.setenv("PIPELINE_TODAY", f"{pd.Timestamp(last) + pd.offsets.BDay(1):%Y-%m-%d}")
    return sandbox


def run_em(monkeypatch, key, fetch):
    import em_sources
    import fetch_em
    monkeypatch.setattr(em_sources.EM_BY_KEY[key], "fetch", fetch)
    return fetch_em.main(["--only", key])


def test_failing_source_keeps_last_valid_file(em_sandbox, monkeypatch):
    p = em_sandbox / "raw" / "brl.csv"
    before = p.read_text()

    def boom(a, b):
        raise http.ProviderError("BCB: HTTP 503 after 5 attempts")
    assert run_em(monkeypatch, "brl", boom) == 0
    assert p.read_text() == before
    st = json.loads((em_sandbox / "em_status.json").read_text())
    brl = next(s for s in st["sources"] if s["key"] == "brl")
    assert brl["status"] == "unavailable" and "503" in brl["message"]


def test_truncated_response_cannot_shorten_history(em_sandbox, monkeypatch):
    p = em_sandbox / "raw" / "brl.csv"
    before = p.read_text()
    last = pd.Timestamp(pd.read_csv(p, usecols=["date"])["date"].max())
    new = pd.Timestamp(os.environ["PIPELINE_TODAY"])                                    # next business day
    calls = {}

    def short(a, b):
        calls["start"] = a
        return pd.DataFrame({"rate": [13.65]}, index=pd.DatetimeIndex([new], name="date"))
    run_em(monkeypatch, "brl", short)
    after = p.read_text()
    assert after.startswith(before) and after.count("\n") == before.count("\n") + 1     # appended, nothing lost
    assert calls["start"] == last - pd.Timedelta(days=30)                                # incremental window


def test_new_series_in_existing_dataset_is_backfilled(em_sandbox, monkeypatch):
    """A currency added to fx_ecb (e.g. PLN, CZK) has no history yet: ask from the study start."""
    import em_sources
    ds = em_sources.EM_BY_KEY["fx_ecb"]
    old = pd.read_csv(em_sandbox / "raw" / "fx_ecb.csv")
    calls = {}

    def record(a, b):
        calls["start"] = a
        raise http.ProviderError("offline")
    run_em(monkeypatch, "fx_ecb", record)
    missing = [c for c in ds.columns if c not in old.columns or old[c].dropna().empty]
    expect = pd.Timestamp(ds.backfill_start) if missing else None
    if expect is not None:
        assert calls["start"] == expect
    else:
        assert calls["start"] > pd.Timestamp(ds.backfill_start)


def test_out_of_range_values_rejected(em_sandbox, monkeypatch):
    p = em_sandbox / "raw" / "huf.csv"
    before = p.read_text()
    run_em(monkeypatch, "huf", lambda a, b: pd.DataFrame({"rate": [550.0]}, index=pd.DatetimeIndex(["2026-11-27"], name="date")))
    assert p.read_text() == before


# ── update_em: conventions ───────────────────────────────────────────────
def test_accrual_index_conventions():
    import update_em as U
    days = pd.DatetimeIndex(["2026-01-05", "2026-01-06", "2026-01-09", "2026-01-12", "2026-01-30"])
    fix = pd.Series([3.6, 3.6, 3.6], index=pd.DatetimeIndex(["2026-01-05", "2026-01-06", "2026-01-09"]))
    i360 = U.index_at(fix, 360, days)
    assert math.isclose(i360.iloc[1] / i360.iloc[0], 1 + 0.036 / 360)                 # one night
    assert math.isclose(i360.iloc[3] / i360.iloc[2], 1 + 0.036 * 3 / 360)             # weekend: 3 calendar days
    assert np.isnan(i360.iloc[4])                                                    # > 10 days past last fixing
    sel = pd.Series([15.0, 15.0], index=pd.DatetimeIndex(["2026-01-09", "2026-01-12"]))
    i252 = U.index_at(sel, 252, pd.DatetimeIndex(["2026-01-09", "2026-01-12", "2026-01-13"]))
    assert math.isclose(i252.iloc[1] / i252.iloc[0], 1.15 ** (1 / 252))              # weekend = one business day
    assert math.isclose(i252.iloc[2] / i252.iloc[0], 1.15 ** (2 / 252))


def test_policy_fallback_only_fills_gaps():
    import update_em as U
    m = pd.Series(5.0, index=pd.bdate_range("2026-01-01", "2026-01-31").delete(slice(5, 20)))   # 3-week gap
    pol = pd.Series(4.0, index=pd.date_range("2025-12-01", "2026-01-31"))
    fix, flag = U.with_policy_fallback(m, pol, 360)
    gap = flag[flag].index
    assert len(gap) and gap.min() > pd.Timestamp("2026-01-17") and gap.max() < pd.Timestamp("2026-01-29")
    assert (fix[flag] == 4.0).all() and (fix[~flag] == 5.0).all()
    assert not flag[fix.index < m.index[0]].any()                                    # nothing before the market series
    only_pol, f2 = U.with_policy_fallback(pd.Series(dtype="float64", index=pd.DatetimeIndex([])), pol, 360)
    assert f2.all() and len(only_pol) == len(pol[pol.index >= U.START])


def test_trm_moved_to_trade_date():
    import update_em as U
    trm = pd.Series([3592.03, 3630.89, 3630.89, 3498.46, 3498.46, 3498.46],
                    index=pd.date_range("2026-11-25", "2026-11-30"))
    t = U.trm_by_trade_date(trm)
    # valid 26–27 Nov (set 25 Nov; US holiday 26 Nov), valid 28–30 Nov (set Friday 27 Nov)
    assert t.to_dict() == {pd.Timestamp("2026-11-24"): 3592.03, pd.Timestamp("2026-11-25"): 3630.89,
                           pd.Timestamp("2026-11-27"): 3498.46}


def test_build_on_repository_data(em_sandbox):
    import update_em as U
    assert U.main() == 0
    js = json.loads((em_sandbox / "em_carry.json").read_text())
    n = len(js["dates"])
    assert js["dates"][0] == "2019-01-02" and n > 1900
    assert set(js["cur"]) == {"TRY", "BRL", "MXN", "ZAR", "COP", "HUF", "IDR", "INR", "PLN", "CZK"}
    for grp in ("cur", "funding"):
        for c, v in js[grp].items():
            assert len(v["idx"]) == n and len(v["fx"]) == n and len(v["rates"]) == n
    # the rate in force on the last valuation day is the latest fixing on or before it
    import update_em as U2
    tl = U2.market_series("TRY")[0]
    last = pd.Timestamp(js["dates"][-1])
    assert js["cur"]["TRY"]["rates"][-1] == pytest.approx(float(tl[tl.index <= last].iloc[-1]), rel=1e-4)
    assert any(x is not None and x < 0 for x in js["funding"]["EUR"]["rates"])     # negative €STR kept
    assert js["cur"]["ZAR"]["splice"]["before_en"] == "SABOR"
    assert js["cur"]["INR"]["rate"] == "WACR" and js["cur"]["INR"]["pol"].count("1") == 0
    pln = js["cur"]["PLN"]
    if (em_sandbox / "raw" / "pln.csv").exists():           # WIRON retrieved: market rate from 2 Jan 2019
        assert pln["rate"] == "WIRON" and pln["first"] == "2019-01-02"
    else:                                                    # before the first run: BIS policy rate, all flagged
        assert pln["first"] is None
        assert all(p == "1" for x, p in zip(pln["idx"], pln["pol"]) if x is not None)


def test_try_carry_matches_main_study(em_sandbox):
    """TRY computed with ECB mid rates must track the main study (CBRT mid rates)."""
    import update_em as U
    U.main()
    em = json.loads((em_sandbox / "em_carry.json").read_text())
    main = json.loads((em_sandbox / "dataset.json").read_text())

    def returns(dates, ic, ifd, s, n=365):
        d = pd.to_datetime(dates)
        out = {}
        for i in range(len(d)):
            j = d.searchsorted(d[i] + pd.Timedelta(days=n))
            if j >= len(d) or None in (ic[i], ic[j], ifd[i], ifd[j], s[i], s[j]):
                continue
            out[d[i]] = s[i] / s[j] * ic[j] / ic[i] - ifd[j] / ifd[i]
        return pd.Series(out)
    c, f = em["cur"]["TRY"], em["funding"]["USD"]
    ours = returns(em["dates"], c["idx"], f["idx"], [a / b for a, b in zip(c["fx"], f["fx"])])
    m = main["cur"]["USD"]
    theirs = returns(main["dates"], main["tl"]["idx"], m["idx"], [(a + b) / 2 for a, b in zip(m["buy"], m["sell"])])
    j = pd.concat([ours, theirs], axis=1, join="inner").dropna()
    diff = (j.iloc[:, 0] - j.iloc[:, 1]) * 100
    assert len(j) > 1500 and j.corr().iloc[0, 1] > 0.999
    assert abs(diff.mean()) < 0.1 and diff.abs().quantile(0.9) < 1.0                # pp


def release(day, rate, vol="11,189.62"):
    return (f"<html><body><h2>Money Market Operations as on {day}</h2>"
            "<!-- <table><tr><td>MONEY MARKETS</td></tr><tr><td>A. Overnight Segment</td></tr>"
            "<tr><td>I. Call Money</td><td>1.00</td><td>9.99</td><td>9.00-9.99</td></tr></table> -->"
            "<table><tr><td>Volume (One Leg)</td><td>Weighted Average Rate</td><td>Range</td></tr>"
            "<tr><td>A. Overnight Segment (I+II+III+IV)</td><td>7,47,993.99</td><td>5.73</td><td>4.30-6.50</td></tr>"
            f"<tr><td>I. Call Money</td><td>{vol}</td><td>{rate}</td><td>4.30-6.00</td></tr>"
            "<tr><td>II. Triparty Repo</td><td>5,36,241.70</td><td>5.73</td><td>5.10-6.00</td></tr>"
            "<tr><td>B. Term Segment</td></tr><tr><td>I. Notice Money **</td><td>338.19</td><td>5.36</td><td>-</td></tr>"
            "</table></body></html>")


ARCHIVE_PAGE = ('<form method="post"><input type="hidden" name="__VIEWSTATE" value="v" />'
                '<input type="hidden" name="hdnYear" value="" /><input type="hidden" name="hdnMonth" value="" /></form>'
                "<a class='link2' href=BS_PressReleaseDisplay.aspx?prid=64067>Money Market Operations as on November 29, 2026</a>"
                "<a class='link2' href=BS_PressReleaseDisplay.aspx?prid=64063>Money Market Operations as on November 27, 2026</a>"
                "<a class='link2' href=BS_PressReleaseDisplay.aspx?prid=64076>RBI issues Call Money Directions, 2026</a>")


def test_rbi_release_parse_ignores_comments_and_empty_days():
    from providers import rbi
    assert rbi.parse_release(release("November 27, 2026", "5.74")) == (pd.Timestamp("2026-11-27"), 5.74)
    assert rbi.parse_release(release("November 28, 2026", "-", vol="0.00")) == (pd.Timestamp("2026-11-28"), None)
    assert rbi.parse_release(release("March 21, 2019", "-", vol="-")) == (pd.Timestamp("2019-03-21"), None)   # Holi
    with pytest.raises(http.ProviderError, match="Call Money row"):
        rbi.parse_release("<h2>Money Market Operations as on November 27, 2026</h2><p>no table</p>")
    assert rbi.parse_archive(ARCHIVE_PAGE) == [(64067, pd.Timestamp("2026-11-29")), (64063, pd.Timestamp("2026-11-27"))]


class Resp(__import__("io").BytesIO):
    status = 200
    headers = {"Content-Type": "text/html"}

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def test_rbi_fetch_month_and_title_check(monkeypatch):
    from providers import rbi
    monkeypatch.setenv("RBI_DELAY", "0")
    pages = {"64063": release("November 27, 2026", "5.74"), "64067": release("November 29, 2026", "-", vol="0.00")}
    posts = []

    def opener(req, timeout):
        url = req.full_url
        if "prid=" in url:
            body = pages[url.split("prid=")[1]]
        else:
            if req.data is not None:
                posts.append(req.data.decode())
            body = ARCHIVE_PAGE
        return Resp(body.encode())
    monkeypatch.setattr(http, "opener", opener)
    df = rbi.fetch(pd.Timestamp("2026-11-20"), pd.Timestamp("2026-11-30"))
    assert df["rate"].to_dict() == {pd.Timestamp("2026-11-27"): 5.74}
    assert len(posts) == 1 and "hdnYear=2026" in posts[0] and "hdnMonth=11" in posts[0]
    pages["64063"] = release("November 26, 2026", "5.74")                  # body date differs from title
    with pytest.raises(http.ProviderError, match="title says"):
        rbi.fetch(pd.Timestamp("2026-11-20"), pd.Timestamp("2026-11-30"))


def test_cop_usd_cross_does_not_move_with_eurusd(em_sandbox):
    """USD/COP on the page is the TRM in force, also when Colombia is closed and the euro moves."""
    import update_em as E
    js, _, _, errors = E.build()
    assert not errors
    trm = E.trm_by_trade_date(E.read_raw("cop_trm.csv", ["trm"])["trm"])
    days = pd.to_datetime(js["dates"])
    want = E.carried(trm, days).values
    got = np.array(js["cur"]["COP"]["fx"], float) / np.array(js["funding"]["USD"]["fx"], float)
    ok = ~np.isnan(want) & ~np.isnan(got)
    assert ok.sum() > 1500 and np.allclose(got[ok], want[ok], rtol=1e-6)
