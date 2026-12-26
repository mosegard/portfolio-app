const CASH_TYPES = ['TRANSFER', 'INTEREST'];

/**
 * Currency of each account: a manual setting wins, then the most common currency among
 * cash movements (always booked in the account's own currency), then the first transaction.
 */
export const resolveAccountCurrencies = (txs, overrides = {}) => {
    const cashCounts = {};
    const firstSeen = {};
    txs.forEach(({ account, currency, type }) => {
        if (!account || !currency) return;
        firstSeen[account] ??= currency;
        if (CASH_TYPES.includes(type)) {
            const counts = cashCounts[account] ??= {};
            counts[currency] = (counts[currency] || 0) + 1;
        }
    });
    const detected = Object.fromEntries(Object.entries(firstSeen).map(([account, first]) => {
        const [mostCommon] = Object.entries(cashCounts[account] || {}).sort((a, b) => b[1] - a[1]);
        return [account, (mostCommon?.[0] || first).toUpperCase()];
    }));
    const manual = Object.fromEntries(Object.entries(overrides).filter(([, cur]) => cur).map(([acc, cur]) => [acc, cur.toUpperCase()]));
    return { ...detected, ...manual };
};
