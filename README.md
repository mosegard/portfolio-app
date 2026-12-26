# Portfolio

A personal portfolio tracker for Danish investors: value, time-weighted return and tax (aktieindkomst, lagerbeskattede ETF'er and aktiesparekonto). It runs entirely in the browser. Data is kept in localStorage and optionally synced to a CSV file in a private GitHub repository.

```bash
npm install
npm run dev      # http://localhost:5173/portfolio-app/
npm test
npm run lint
npm run deploy   # builds and publishes to GitHub Pages
```

## Keeping it in sync with Saxo

1. At Saxo, on a computer and in Danish: **Portefølje** → **Alle konti** → **Transaktioner**. Pick a period that covers everything since the last import; overlap is fine. Choose **Eksportér** → **Excel**.
2. In the app: **Saxo-import**, and drop the file in.
3. Check the preview and import. Nothing is changed before that, and an import can be undone.

What the import works out, because Saxo's file doesn't say:

| Missing in the file | How it is found |
|---|---|
| Whether a row is already in the app | The `ImportId` column. Rows entered by hand are matched on date, ticker and amount, then linked |
| Account | Settlement currency and holdings. Marked **Tjek konto** when uncertain |
| Commission | Quantity × price × rate, minus the booked amount |
| Dividend tax | 15% for US shares, 27% for Danish (15% on the aktiesparekonto), 0% for Irish and Luxembourg funds. Other countries are flagged |
| Split ratio | Yahoo Finance |

Things to do by hand:

- **Tax payments:** Saxo only shows a withdrawal. Write e.g. `Skat 2026` in the note so the tax report counts it as paid.
- **Mergers, rights issues and spin-offs:** Saxo gives no quantity, so you are asked for it. Shares received in a spin-off must be added under Transaktioner.

## GitHub sync

Enter owner, repository, file path and a token under **Indstillinger**. Changes are saved a few seconds after they are made. If the file was changed from another device in the meantime, nothing is overwritten until you choose which version to keep.

An optional `portfolio-settings.csv` next to the data file has the columns `Type,Key,Value`:

| Type | Key | Value |
|---|---|---|
| `ASK` | | Name of the aktiesparekonto |
| `CURRENCY` | Account | The account's currency, if it isn't detected correctly |
| `HIDDEN` | Account | |

## Code

| Path | Responsibility |
|---|---|
| `src/engine/portfolioEngine.js` | Positions, tax and return history. Pure functions |
| `src/taxEngine.js`, `src/valuation.js` | Tax rules, prices and exchange rates |
| `src/yahoo.js`, `src/hooks/useMarketData.js` | Price history. Loaded once, after which only the latest days are fetched |
| `src/chartData.js` | Ranges and series for the dashboard charts |
| `src/saxo/` | Parsing Saxo's export and comparing it with existing rows |
| `src/ledger.js`, `src/accounts.js` | Running balances and account currencies |
| `src/hooks/` | State, market data, GitHub sync and the import session |
| `src/components/` | UI |

## What the figures mean

- **Værdi** is the market value minus the tax on gains that are still unrealized. Cash and tax owed on gains already realized are not included.
- **Samlet gevinst** is all gains and dividends since the start, minus the tax on them, as if every share was sold today.
- **Interest** is recorded but not included in gains or tax. It is capital income, which Saxo reports to Skat.
- Danish rules built in: average cost across accounts for shares, yearly taxation of ETFs and the aktiesparekonto, 27/42% brackets, losses carried forward.

See also [Testing](docs/TESTING.md) and [Liquidation tax](docs/LIQUIDATION_TAX.md).
