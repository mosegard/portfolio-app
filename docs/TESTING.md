# Testing

## Setup

Tests use [Vitest](https://vitest.dev/) (built into the Vite toolchain).

```bash
# Run all tests once
npm test

# Watch mode (re-runs on file changes)
npm run test:watch
```

## Test Structure

```
tests/
  taxEngine.test.js    # Tax calculation unit tests
  valuation.test.js    # Portfolio valuation & pricing consistency tests
  portfolioEngine.test.js  # Positions, realized gains and account currencies
  saxoImport.test.js   # Parsing Saxo exports, matching and row creation
  marketData.test.js   # Price history, incremental updates and chart data
```

## Writing Tests

Tests import directly from `src/` modules. No special environment needed for pure logic:

```js
import { describe, it, expect } from 'vitest';
import { computeLiquidationBreakdown } from '../src/taxEngine';
```

## What's Covered

| Module | Tests |
|--------|-------|
| `calculateDanishTax` | Boundary conditions, progressive brackets, zero/negative input |
| `computeLiquidationBreakdown` | ASK + normal tax, loss carryforward, married doubling, invariants |
| `getTaxLimit` | Known years + fallback |
| `getLivePrice` | price/previousClose fallback, unknown tickers |
| `getLiveFxRate` | DKK identity, fallbacks, case-insensitivity |
| `getPositionValue` | FX conversion, unknown tickers |
| `computePortfolioValue` | Summation, zero-qty filtering |
| Consistency | Holdings vs Engine produce identical totals |
| `computePortfolio` | Commission currency, live valuation, ASK taxation, brackets, shared average cost, year boundaries, loss carryforward |
| `parseHistory`, `mergeHistory` | Exchange rate precision and dates, extending cached prices, splits |
| `buildChartData` | Ranges, rebasing, comparing tickers |
| `parseSaxoSheet` | Number formats, commission, internal bookings, cancellations, ids |
| `buildImportPlan` | Recognizing existing rows, accounts, dividend tax, splits, oversold positions |

Test data for the Saxo import is made up. Don't add real exports to the repository.

## Key Invariants Tested

- `grossValue − totalTax = netValue` (identity)
- `sum(deductions[].val) = totalTax` (deductions consistency)
- `totalTax ≥ 0` (non-negative)
- No tax generated when all gains ≤ 0

## Adding New Tests

Place test files in the `tests/` directory matching the pattern `*.test.js`. Vitest auto-discovers them.
