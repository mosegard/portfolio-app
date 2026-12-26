import { describe, it, expect } from 'vitest';
import { parseSaxoSheet, SaxoFormatError } from '../src/saxo/parseSaxoExport';
import { applyImport, buildImportPlan, replaceWithSaxo } from '../src/saxo/importPlan';
import { toYahooTicker } from '../src/saxo/symbols';
import { parseRowsCsv, rowsToCsv } from '../src/csv';

// All figures are made up; the layout and wording are Saxo's.
const HEADER = ['Kunde-id', 'Handelsdato', 'Valørdato', 'Type', 'Instrument', 'Instrumentets ISIN', 'Instrumentvaluta', 'Børsbeskrivelse', 'Instrumentsymbol', 'Begivenhed', 'Beløb', 'Ordre-ID', 'Omregningssats', 'Fra derivat', 'Underliggende produkt'];
const INSTRUMENTS = {
    ACME: ['Acme Inc.', 'US0000000001', 'USD', 'NASDAQ', 'ACME:xnas'],
    DANb: ['Dansk B A/S', 'DK0000000001', 'DKK', 'Copenhagen', 'DANb:xcse'],
    NORD: ['Nord A/S', 'DK0000000002', 'DKK', 'Copenhagen', 'NORD:xcse']
};
const line = (date, type, instrument, event, amount, { order = null, rate = 1, currency } = {}) => {
    const [name, isin, cur, exchange, symbol] = INSTRUMENTS[instrument] || [null, null, currency || 'DKK', 'Unknown', null];
    return ['1', new Date(`${date}T00:00:00Z`), new Date(`${date}T00:00:00Z`), type, name, isin, cur, exchange, symbol, event, amount, order, rate, 'No', null];
};
const trade = (date, instrument, event, amount, order, rate) => line(date, 'Handel', instrument, event, amount, { order, rate });
const dividend = (date, instrument, amount, rate) => line(date, 'Corporate action', instrument, 'Kontantudbytte', amount, { rate });
const cash = (date, event, amount, options) => line(date, 'Kontantoverførsel', null, event, amount, options);

// Saxo lists the newest first
const parse = (...lines) => parseSaxoSheet([HEADER, ...lines.reverse()]);

const appRow = (fields) => ({ _id: `${fields.Date}-${fields.Ticker}-${fields.Qty}`, Type: 'Stock', Price: 1, Currency: 'DKK', FxRate: 1, Commission: 0, 'Withheld Tax': 0, Account: 'Depot', Note: '', ...fields });
const CURRENCIES = { Depot: 'DKK', USD: 'USD', '99ASK': 'DKK' };
// One old deposit per account, so the accounts exist in the app
const ACCOUNT_ROWS = Object.entries(CURRENCIES).map(([Account, Currency]) =>
    appRow({ Date: '01/01/2020', Type: 'Cash', Ticker: Currency, Qty: 9, Currency, Account }));
const planFor = (entries, rows = ACCOUNT_ROWS, options = {}) => buildImportPlan({ entries, rows, accountCurrencies: CURRENCIES, ...options });
const statuses = (plan) => plan.items.map(i => i.status);

describe('parseSaxoSheet', () => {
    it('reads trades with English number formatting and derives the commission from the booked amount', () => {
        const [sell] = parse(trade('2024-05-02', 'DANb', 'Solgt -3 @ 12,500.00 DKK', 37450, '100'));
        expect(sell).toMatchObject({ kind: 'trade', date: '2024-05-02', qty: -3, price: 12500, currency: 'DKK' });
        expect(sell.commissionDkk).toBeCloseTo(50);
    });

    it('treats zero-amount bookings without an order as bookkeeping, even when worded as trades', () => {
        expect(parse(trade('2021-05-03', 'DANb', 'Købt 10 @ 100.00 DKK', 0, '0'))[0].kind).toBe('internal');
    });

    it('drops an amount that is cancelled the same day', () => {
        const entries = parse(
            line('2024-02-05', 'Kontantbeløb', null, 'Renter', 50.5),
            line('2024-02-05', 'Kontantbeløb', null, 'Annullér renter', -50.5),
            line('2024-02-05', 'Kontantbeløb', null, 'Renter', 20.25)
        );
        expect(entries.filter(e => e.kind === 'interest').map(e => e.amount)).toEqual([20.25]);
    });

    it('gives identical lines different, stable ids', () => {
        const twice = [dividend('2024-03-01', 'DANb', 73), dividend('2024-03-01', 'DANb', 73)];
        const ids = parse(...twice).map(e => e.id);
        expect(new Set(ids).size).toBe(2);
        expect(parse(...twice, dividend('2024-09-01', 'DANb', 73)).slice(0, 2).map(e => e.id)).toEqual(ids);
    });

    it('explains which columns are missing', () => {
        expect(() => parseSaxoSheet([['Trade Date', 'Amount']])).toThrow(SaxoFormatError);
    });
});

describe('toYahooTicker', () => {
    it.each([
        ['NOVOb:xcse', '', 'NOVO-B.CO'],
        ['ACME:xnas', '', 'ACME'],
        ['IUSQ:xetr', '', 'IUSQ.DE'],
        ['LUN:xcse', '**See HLUN_B:xcse (H. Lundbeck A/S)', 'HLUN-B.CO'],
        ['ABC:xxxx', '', '']
    ])('%s %s -> %s', (symbol, name, expected) => expect(toYahooTicker(symbol, name)).toBe(expected));
});

describe('matching against existing rows', () => {
    it('recognizes a hand-entered, split-adjusted trade under another ticker', () => {
        const entries = parse(trade('2023-02-01', 'ACME', 'Købt 5 @ 100.00 USD', -3503.5, '1', 7));
        const plan = planFor(entries, [appRow({ Date: '02/02/2023', Ticker: 'ACME.X', Qty: 50, Price: 10, Currency: 'USD', FxRate: 7 })]);
        expect(statuses(plan)).toEqual(['exists']);
    });

    it('asks when the amount or the ticker of an existing row differs', () => {
        const entries = parse(
            trade('2023-02-01', 'DANb', 'Købt 5 @ 100.00 DKK', -500, '1'),
            dividend('2023-04-01', 'DANb', 73)
        );
        const rows = [
            appRow({ Date: '01/02/2023', Ticker: 'DAN-B.CO', Qty: 6, Price: 100 }),
            appRow({ Date: '01/04/2023', Type: 'Dividend', Ticker: 'WRONG.CO', Qty: 100, 'Withheld Tax': 27 })
        ];
        const plan = planFor(entries, rows);
        expect(statuses(plan)).toEqual(['maybe', 'maybe']);
        expect(plan.onlyInApp).toEqual([]);

        const corrected = replaceWithSaxo(rows, plan.items[0]);
        expect(corrected[0]).toMatchObject({ _id: rows[0]._id, Qty: 5 });
        expect(statuses(planFor(entries, corrected))).toEqual(['exists', 'maybe']);
    });

    it('recognizes two dividends entered as one', () => {
        const entries = parse(dividend('2023-03-31', 'DANb', 292), dividend('2023-03-31', 'DANb', 438));
        const rows = [appRow({ Date: '31/03/2023', Type: 'Dividend', Ticker: 'DAN-B.CO', Qty: 1000, 'Withheld Tax': 270 })];
        const plan = planFor(entries, rows);
        expect(statuses(plan)).toEqual(['exists', 'exists']);
        const linked = applyImport(rows, plan, new Set()).rows;
        expect(statuses(planFor(entries, linked))).toEqual(['exists', 'exists']);
    });

    it('reports trades Saxo does not have, but only for accounts at Saxo', () => {
        const entries = parse(trade('2023-02-01', 'DANb', 'Købt 5 @ 100.00 DKK', -500, '1'), trade('2023-06-01', 'DANb', 'Købt 1 @ 90.00 DKK', -90, '2'));
        const plan = planFor(entries, [
            appRow({ Date: '01/02/2023', Ticker: 'DAN-B.CO', Qty: 5, Price: 100 }),
            appRow({ Date: '01/03/2023', Ticker: 'TYPO', Qty: 1 }),
            appRow({ Date: '01/03/2023', Ticker: 'OTHER', Qty: 1, Account: 'Anden bank' })
        ]);
        expect(plan.onlyInApp.map(r => r.Ticker)).toEqual(['TYPO']);
    });
});

describe('new rows', () => {
    it('imports once, and recognizes everything after a round trip through the CSV file', () => {
        const entries = parse(
            cash('2024-01-02', 'Indbetaling', 1000),
            trade('2024-01-03', 'DANb', 'Købt 5 @ 100.00 DKK', -510, '1'),
            dividend('2024-03-01', 'DANb', 73)
        );
        const plan = planFor(entries);
        const result = applyImport([], plan, new Set(entries.map(e => e.id)));
        expect(result.added).toBe(3);
        const reloaded = parseRowsCsv(rowsToCsv(result.rows));
        expect(statuses(planFor(entries, reloaded))).toEqual(['exists', 'exists', 'exists']);
    });

    it('reconstructs gross dividend and withheld tax, in the currency of the account', () => {
        const entries = parse(
            trade('2024-01-03', 'ACME', 'Købt 40 @ 100.00 USD', -28028, '1', 7),
            dividend('2024-03-01', 'ACME', 59.5, 7)
        );
        const { row } = planFor(entries).items[1];
        expect(row).toMatchObject({ Type: 'Dividend', Qty: 10, FxRate: 7, 'Withheld Tax': 1.5, Account: 'USD' });
    });

    it('uses the settlement currency and holdings to find the account', () => {
        const entries = parse(
            trade('2024-01-03', 'ACME', 'Købt 10 @ 100.00 USD', -7007, '1', 7),
            trade('2024-01-04', 'ACME', 'Købt 40 @ 100.00 USD', -28098.36, '2', 7.01754321),
            dividend('2024-03-01', 'ACME', 14.88, 7),
            dividend('2024-03-01', 'ACME', 59.5, 7)
        );
        const plan = planFor(entries, ACCOUNT_ROWS.slice(0, 2), { accountCurrencies: { Depot: 'DKK', USD: 'USD' } });
        expect(plan.items.map(i => i.account)).toEqual(['USD', 'Depot', 'USD', 'Depot']);
    });

    it('converts an exchange between accounts to each account\'s own currency', () => {
        const entries = parse(
            cash('2024-01-02', 'Udbetaling', -7000, { currency: 'USD', rate: 7 }),
            cash('2024-01-02', 'Indbetaling', 6982.5, { currency: 'USD', rate: 6.9825 }),
            cash('2024-01-02', 'Udbetaling', -6990)
        );
        const rows = planFor(entries).items.map(i => i.row);
        expect(rows.map(r => [r.Account, r.Qty, r.Currency])).toEqual([['USD', -1000, 'USD'], ['Depot', 6982.5, 'DKK'], ['Depot', -6990, 'DKK']]);
    });

    it('books aktiesparekonto tax on the year before', () => {
        const [item] = planFor(parse(line('2024-02-20', 'Kontantbeløb', null, 'Kildeskat, ASK-konto', -100))).items;
        expect(item.row).toMatchObject({ Account: '99ASK', Qty: -100, Note: 'ASK skat 2023 (Saxo)' });
    });

    it('adjusts for later splits, and asks for the quantity when the ratio is unknown', () => {
        const entries = parse(
            trade('2024-01-03', 'NORD', 'Købt 10 @ 500.00 DKK', -5000, '1'),
            line('2024-06-10', 'Corporate action', 'NORD', 'Aktiesplit', 0, { order: '0' })
        );
        const known = planFor(entries, ACCOUNT_ROWS, { splits: { 'NORD.CO': [{ date: '2024-06-10', ratio: 10 }] } }).items[0];
        expect(known.row).toMatchObject({ Qty: 100, Price: 50 });

        const unknown = planFor(entries).items[0];
        expect(unknown).toMatchObject({ blocked: true, issues: expect.arrayContaining(['split']) });
        const answered = planFor(entries, ACCOUNT_ROWS, { overrides: { [unknown.entry.id]: { qty: 100 } } }).items[0];
        expect(answered.row).toMatchObject({ Qty: 100, Price: 50 });
    });

    it('blocks selling shares the account does not have', () => {
        const [sell] = planFor(parse(trade('2024-01-03', 'NORD', 'Solgt -10 @ 50.00 DKK', 500, '1'))).items;
        expect(sell).toMatchObject({ blocked: true, row: null, issues: expect.arrayContaining(['oversold']) });
    });
});
