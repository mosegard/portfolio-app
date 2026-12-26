import { parseDanishNumber, determineType, parseDanishDate } from './utils';

const TRADES = ['Stock', 'ETF'];

const isUnusualWithholding = (gross, tax) => {
    const pct = (tax / gross) * 100;
    return pct < 10 || pct > 45;
};

/**
 * Rows oldest first, each with its effect on the account's cash balance and the running balance,
 * both in the account's currency, plus validation hints for the editor.
 */
export const buildLedger = (rows, accountCurrencies) => {
    const balances = {};
    const holdings = {};

    const sorted = [...rows].sort((a, b) =>
        (parseDanishDate(a['Date']) || 0) - (parseDanishDate(b['Date']) || 0)
        || (a._createdAt || 0) - (b._createdAt || 0));

    return sorted.map(row => {
        const account = row['Account'] || 'Unknown';
        const holdingKey = `${row['Ticker']}_${account}`;
        const qty = parseDanishNumber(row['Qty']);
        const price = parseDanishNumber(row['Price']);
        const commission = parseDanishNumber(row['Commission']);
        const tax = parseDanishNumber(row['Withheld Tax']);
        const fxRate = parseDanishNumber(row['FxRate']) || 1;

        const currency = (row['Currency'] || 'DKK').toUpperCase();
        const accountCurrency = accountCurrencies[account] || 'DKK';
        const conversion = accountCurrency !== currency ? fxRate : 1;

        const type = determineType(row['Type'], row['Ticker'], row['Qty']);
        const isTrade = TRADES.includes(type);
        const isDividend = type === 'Dividend';
        const isCash = type === 'Cash' || isDividend;
        const gross = qty * price * conversion;

        const heldBefore = holdings[holdingKey] || 0;
        if (isTrade) holdings[holdingKey] = heldBefore + qty;

        let delta = 0;
        if (isTrade) delta = -(gross + commission);
        else if (isCash) delta = gross - tax;
        balances[account] = (balances[account] || 0) + delta;

        const needsMarketInfo = isTrade || isDividend;
        return {
            row, currency, accountCurrency, isTrade, isCash, isDividend, heldBefore,
            conversion, delta,
            balance: balances[account],
            warnFx: needsMarketInfo && currency !== 'DKK' && Math.abs(fxRate - 1) < 0.001,
            warnTicker: needsMarketInfo && !row['Ticker'],
            taxWarning: !isDividend ? null
                : tax === 0 ? 'Warning: No tax withheld on dividend'
                : gross > 0 && isUnusualWithholding(gross, tax) ? `Warning: Unusual Tax Rate (${((tax / gross) * 100).toFixed(1)}%). Check amounts.`
                : null
        };
    });
};
