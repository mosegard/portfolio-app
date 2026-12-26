import { describe, it, expect } from 'vitest';
import { computePortfolio } from '../src/engine/portfolioEngine';
import { resolveAccountCurrencies } from '../src/accounts';
import { rowsToTransactions } from '../src/utils';

const TODAY = new Date(2024, 11, 31);
const marketData = {
    'ACME': { price: 120, history: [{ date: '2024-01-02', close: 100 }, { date: '2024-12-30', close: 119 }] },
    'USDDKK=X': { price: 7, history: [{ date: '2024-01-02', close: 7 }] }
};
const row = (Date, Type, Qty, Price, extra = {}) => ({
    Date, Type, Ticker: 'ACME', Qty, Price, Currency: 'USD', FxRate: 7, Commission: 0, 'Withheld Tax': 0, Account: 'USD', Note: '', ...extra
});
const compute = (rows, config = {}) => {
    const txs = rowsToTransactions(rows);
    return computePortfolio({
        txs, marketData, today: TODAY, years: ['2024'], settings: { married: false },
        config: { askAccount: '', currencies: resolveAccountCurrencies(txs), ...config }
    });
};

describe('computePortfolio', () => {
    it('converts commission from the account currency and taxes the realized gain', () => {
        const calc = compute([
            row('02/01/2024', 'Stock', 10, 100, { Commission: 5 }),
            row('01/06/2024', 'Stock', -10, 110, { Commission: 5 })
        ]);
        expect(calc.reports['2024'].rubrik66).toBeCloseTo((1100 - 5 - 1000 - 5) * 7);
        const position = calc.portfolio['ACME_USD'];
        expect(position.totalSoldDKK - position.totalBoughtDKK).toBeCloseTo(calc.reports['2024'].rubrik66);
    });

    it('values open positions at the live price, consistently with the end of the graph', () => {
        const calc = compute([row('02/01/2024', 'Stock', 10, 100)]);
        expect(calc.currentVal).toBeCloseTo(10 * 120 * 7);
        expect(calc.totalValueGraph.at(-1).value).toBeCloseTo(calc.currentVal);
    });

    it('taxes the aktiesparekonto on its change in value at 17%', () => {
        const calc = compute([row('02/01/2024', 'Stock', 10, 100, { Account: 'ASK' })], { askAccount: 'ASK' });
        expect(calc.reports['2024'].askGain).toBeCloseTo(200 * 7);
        expect(calc.reports['2024'].askTax).toBeCloseTo(200 * 7 * 0.17);
        expect(calc.reports['2024'].rubrik66).toBe(0);
    });
});

describe('tax rules', () => {
    const dkk = (Date, Type, Ticker, Qty, Price, extra = {}) =>
        row(Date, Type, Qty, Price, { Ticker, Currency: 'DKK', FxRate: 1, Account: 'A', ...extra });
    const run = (rows, prices, { today = TODAY, years = ['2024'] } = {}) => computePortfolio({
        txs: rowsToTransactions(rows), marketData: prices, today, years, settings: { married: false },
        config: { askAccount: 'ASK', currencies: {} }
    });
    const LIMIT = 61000; // 2024
    const tax = (x) => 0.27 * Math.min(x, LIMIT) + 0.42 * Math.max(0, x - LIMIT);
    const totalTax = (calc) => calc.liquidation.totalTaxBurden;

    it('counts tax on this year\'s ETF gain once', () => {
        const calc = run([dkk('02/01/2024', 'ETF', 'FUND', 100, 100)], { FUND: { price: 200, history: [] } });
        expect(calc.extraTaxIfSold).toBe(0);
        expect(totalTax(calc)).toBeCloseTo(tax(10000));
        expect(calc.currentTax).toBeCloseTo(tax(10000));
    });

    it('stacks unrealized share gains on top of income already realized', () => {
        const calc = run([
            dkk('02/01/2024', 'Dividend', 'X', LIMIT, 1),
            dkk('02/01/2024', 'Stock', 'X', 100, 100)
        ], { X: { price: 200, history: [] } });
        expect(calc.extraTaxIfSold).toBeCloseTo(10000 * 0.42);
        expect(calc.currentTax).toBeCloseTo(10000 * 0.42);
        expect(totalTax(calc)).toBeCloseTo(tax(LIMIT + 10000));
    });

    it('uses one average cost per share across accounts', () => {
        const calc = run([
            dkk('02/01/2024', 'Stock', 'X', 10, 100),
            dkk('02/01/2024', 'Stock', 'X', 10, 300, { Account: 'B' }),
            dkk('01/06/2024', 'Stock', 'X', -10, 300, { Account: 'B' })
        ], { X: { price: 300, history: [] } });
        expect(calc.reports['2024'].rubrik66).toBeCloseTo(1000);
        expect(calc.unrealizedStockGain).toBeCloseTo(1000);
        expect(calc.currentTaxBreakdown.unrealizedGainNormal).toBeCloseTo(1000);
    });

    it('starts a tax year at the value the last one ended with, even if there is a price on 1 January', () => {
        const calc = run([dkk('02/01/2023', 'ETF', 'FUND', 1, 100)], {
            FUND: { price: 200, history: [{ date: '2023-12-29', close: 150 }, { date: '2024-01-01', close: 160 }] }
        }, { years: ['2023', '2024'] });
        expect(calc.reports['2023'].rubrik38).toBeCloseTo(50);
        expect(calc.reports['2024'].rubrik38).toBeCloseTo(50);
        expect(calc.liquidation.allTimeGain).toBeCloseTo(100);
    });

    it('deducts losses from earlier years before taxing unrealized gains', () => {
        const calc = run([
            dkk('02/01/2023', 'Stock', 'LOSS', 10, 200),
            dkk('02/06/2023', 'Stock', 'LOSS', -10, 100),
            dkk('02/01/2024', 'Stock', 'X', 10, 100)
        ], { X: { price: 250, history: [] } }, { years: ['2023', '2024'] });
        expect(calc.currentTax).toBeCloseTo(500 * 0.27);
        expect(calc.extraTaxIfSold).toBeCloseTo(500 * 0.27);
    });
});

describe('resolveAccountCurrencies', () => {
    it('trusts cash movements over the first trade, and manual settings over both', () => {
        const txs = rowsToTransactions([
            row('02/01/2024', 'Stock', 10, 100, { Account: 'Depot' }),
            row('03/01/2024', 'Cash', 500, 1, { Account: 'Depot', Ticker: 'DKK', Currency: 'DKK', FxRate: 1 })
        ]);
        expect(resolveAccountCurrencies(txs)).toEqual({ Depot: 'DKK' });
        expect(resolveAccountCurrencies(txs, { Depot: 'EUR' })).toEqual({ Depot: 'EUR' });
    });
});
