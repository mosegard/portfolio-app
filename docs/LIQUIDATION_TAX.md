# Liquidation Tax Calculation

## Overview

The liquidation modal answers: **"If I sold everything today, what would I receive after tax?"**

It computes the estimated net proceeds by deducting the tax liability on unrealized gains from the current gross portfolio value.

## Calculation Formula

```
Net Liquidation Value = Gross Portfolio Value − Estimated Tax on Unrealized Gains
```

### Gross Portfolio Value

Sum of `qty × market_price × fx_rate` for all active positions, converted to DKK.

**Critical**: All views (Holdings, Dashboard, Liquidation modal, Graph) use the same shared
valuation functions from `src/valuation.js`:
- `getLivePrice(ticker, marketData)` — returns `price ?? previousClose ?? 0`
- `getLiveFxRate(cur, marketData)` — returns `price ?? previousClose ?? 1` for `{CUR}DKK=X`
- `resolvePrice(ticker, dateStr, marketData, todayStr, txs)` — for today → live price; for past → history lookup
- `resolveFxRate(cur, dateStr, marketData, todayStr, txs)` — same pattern for FX

The engine's `getPrice`/`getFx` helpers delegate to `resolvePrice`/`resolveFxRate`, so the
graph's last data point, currentVal, and HoldingsView total always produce the same number.

### Estimated Tax Breakdown

Tax is computed separately for two account types:

| Account Type | Tax Regime | Rate |
|---|---|---|
| **Normal depot** | Progressive share income tax (aktieindkomstskat) | 27% below limit, 42% above |
| **ASK (Aktiesparekonto)** | Flat inventory tax (lagerskat) | 17% |

#### Income already realized this year

Unrealized gains are taxed on top of what has been realized since 1 January, because that income has
already used part of the 27% bracket and of any loss carried forward from earlier years:

```
base  = max(0, realized income − loss carryforward)
total = max(base, realized income − loss carryforward + unrealized gain)
tax   = taxOf(total) − taxOf(base)
```

This applies independently to ASK and normal accounts.

#### What counts as unrealized

- **Shares:** value minus the average purchase price, shared across all ordinary accounts.
- **ETFs and ASK:** value minus the value on 31 December last year, or the purchase price if bought since.

The ETF and ASK gain is also part of this year's tax report, as it is taxed whether or not it is sold.
"Samlet gevinst" therefore adds only `extraTaxIfSold`, the tax on shares, to avoid counting it twice.

#### Progressive Share Income Tax (Normal)

The Danish share income tax uses a two-bracket system:

```javascript
if (taxableGain <= limit)
    tax = taxableGain × 0.27
else
    tax = (limit × 0.27) + ((taxableGain − limit) × 0.42)
```

The `limit` is set annually by SKAT. If the user is married, the limit is doubled.

| Year | Limit (single) |
|------|---------------|
| 2026 | 79.400 kr. |
| 2025 | 67.500 kr. |
| 2024 | 61.000 kr. |
| 2023 | 58.900 kr. |

#### ASK Inventory Tax

```
ASK Tax = (total − base) × 0.17
```

## Invariants (enforced by tests)

1. **Identity**: `netValue = grossValue − totalTax` (always holds)
2. **Deductions sum**: The sum of all deduction line items equals `totalTax`
3. **Non-negative tax**: `totalTax ≥ 0` (losses don't generate negative tax)
4. **No tax on losses**: If all unrealized gains are ≤ 0, then `totalTax = 0`

## Code Structure

| File | Responsibility |
|------|---------------|
| `src/valuation.js` | Shared live price/FX/position value helpers (single source of truth) |
| `src/taxEngine.js` | Pure, testable computation of liquidation breakdown |
| `src/utils.js` | `calculateDanishTax()` — core progressive tax formula |
| `src/engine/portfolioEngine.js` | Aggregates position data and calls `computeLiquidationBreakdown()` |
| `src/components/views/DashboardModals.jsx` | Renders the liquidation waterfall UI |
| `tests/taxEngine.test.js` | Unit tests for tax calculations |
| `tests/valuation.test.js` | Unit tests for pricing consistency |

## How to Verify Correctness

```bash
npm test
```

This runs the full vitest suite covering:
- Zero/negative gain scenarios
- Progressive bracket transitions
- ASK flat rate
- Loss carryforward application
- Married vs. single limit doubling
- Invariant checks (identity, deductions sum)

## Display Order in Modal

The modal presents a waterfall:

1. **Bruttoværdi** — current portfolio market value
2. **Deductions** — each tax component with its taxable basis
3. **Netto Likvidationsværdi** — what you'd receive after tax
4. **Summary stats** — effective tax rate, lifetime net invested
