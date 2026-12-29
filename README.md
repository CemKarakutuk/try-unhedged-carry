# Global Unhedged TRY Carry Trade

Bilingual (TR/EN) open-data study of the unhedged carry trade into the Turkish lira, daily since 2 January 2019.
Live site: [cemkarakutuk.github.io/try-unhedged-carry](https://cemkarakutuk.github.io/try-unhedged-carry/)

| Page | Content |
| --- | --- |
| **TRY carry trade** (`index.html`) | Borrow overnight in USD, EUR, GBP or JPY, earn TLREF, convert back after n days. Optional CBRT reserves, CBRT policy rate and event lines. |
| **EM return comparison** (`em.html`) | The same position for TRY and nine EM currencies (BRL, COP, CZK, HUF, IDR, INR, MXN, PLN, ZAR). |
| **Risk** (`risk.html`) | Carry-to-volatility heatmap, decomposition of CVR changes into rate-differential and volatility contributions, FX volatility, breakeven depreciation, and 95% VaR, expected shortfall and worst intra-term P/L (MAE) for any currency or the equally weighted EM-8 basket. |

Companion site: [TRY Deposit Returns & Dollarization Analytics](https://cemkarakutuk.github.io/try-deposit-analytics/).

## Method

```
I(d_{i+1}) = I(d_i) · (1 + r_i · (d_{i+1} − d_i) / B)        accrual index, rate of trade date d_i
R          = S(t0) / S(t1) · I_C(t1) / I_C(t0) − I_F(t1) / I_F(t0)
```

`S` is target currency per unit of funding currency, `I_C` and `I_F` the target and funding accrual indices.
The return is gross (no taxes or fees) and relative to the amount borrowed.

- **TRY page:** CBRT indicative buying/selling rates, shifted to the day they are set (15:30, previous business day).
- **EM and Risk pages:** ECB reference rates for every currency, TRY included. COP uses the BanRep TRM.
- **Gaps:** days without a market rate use the BIS policy rate, drawn dashed.
- **Borrowing margin:** added to the funding rate on every accrual interval and compounded, the same way on all three pages.
- **CVR:** `(ρ_C − ρ_F,margin) / σ_63`. Rates are first converted to annual continuously compounded ACT/365 (`ρ = 365·ln(1 + r/B)`; Selic `ρ = ln(1 + r)`), matching σ_63, the annualised volatility of daily log changes of the ECB cross rate over 63 trading days.

## Data

| Rate | Source | Script (`scripts/providers/`) |
| --- | --- | --- |
| TLREF, CBRT FX, reserves, policy rate | CBRT EVDS (`EVDS_API_KEY`) | `evds.py` |
| SOFR | New York Fed | `nyfed.py` |
| €STR (before Oct 2019: EONIA − 8.5 bp) | ECB Data Portal | `ecb.py` |
| SONIA | Bank of England | `boe.py` |
| TONA | Bank of Japan | `boj.py` |
| Selic | Banco Central do Brasil | `bcb.py` |
| TIIE de Fondeo | Banco de México (`BANXICO_TOKEN`) | `banxico.py` |
| ZARONIA (before Aug 2022: SABOR) | South African Reserve Bank | `sarb.py` |
| IBR overnight, TRM | Banco de la República | `banrep.py` |
| HUFONIA | Magyar Nemzeti Bank | `mnb.py` |
| INDONIA | Bank Indonesia | `bi.py` |
| WACR | Reserve Bank of India | `rbi.py` |
| CZEONIA | Česká národní banka | `cnb.py` |
| WIRON | GPW Benchmark | `gpw.py` |
| EM FX, policy rates | ECB EXR, BIS | `ecbfx.py`, `bis.py` |

## Automation

| Workflow | Schedule | Updates |
| --- | --- | --- |
| `veri-guncelle.yml` | Eight times a day at irregular minutes, because GitHub often delays scheduled runs | TRY page and reserves |
| `em-guncelle.yml` | Saturdays | EM and Risk pages |

Each run first runs the tests, then fetches every source on its own. New observations are merged without shortening history, and the outputs are validated. Data are committed only if they changed.
- A failing source keeps its last valid data and shows up in the "Data status" panel.
- If validation fails, the previous files are restored.

Run a workflow by hand from **Actions → Run workflow**. Leave **full** unticked: empty sources fill from 2019 on their own.

Secrets: `EVDS_API_KEY` and `BANXICO_TOKEN`, stored only as GitHub repository secrets.

## Local run

```bash
pip install -r requirements.txt
python -m pytest -q
python scripts/fetch_data.py && python scripts/update_data.py && python scripts/update_reserves.py
python scripts/fetch_em.py && python scripts/update_em.py
python -m http.server            # http://localhost:8000
```

## License

MIT, see [LICENSE](LICENSE). The data belong to their publishers. This service uses the API provided by the "Bank of Japan Time-Series Data Search." The Bank of Japan does not guarantee the content of the service.

Cem Karakutuk · [cemkarakutuk@hotmail.com](mailto:cemkarakutuk@hotmail.com) · For academic purposes; not investment advice.
