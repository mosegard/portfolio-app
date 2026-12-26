import { getLocalISO } from './utils';

const MIN_QTY = 0.01;

export const isActivePosition = (pos) => !!pos && Math.abs(pos.qty) >= MIN_QTY;

export const getLivePrice = (ticker, marketData) => {
    const quote = marketData?.[ticker];
    return quote?.price ?? quote?.previousClose ?? 0;
};

export const getLiveFxRate = (cur, marketData) => {
    const code = (cur || '').toUpperCase();
    if (!code || code === 'DKK') return 1;
    return getLivePrice(`${code}DKK=X`, marketData) || 1;
};

export const getPositionValue = (pos, marketData) =>
    pos.qty * getLivePrice(pos.ticker, marketData) * getLiveFxRate(pos.cur, marketData);

export const getPositionValueWithPrev = (pos, marketData) => {
    const fxRate = getLiveFxRate(pos?.cur, marketData);
    if (!isActivePosition(pos)) return { val: 0, prevVal: 0, price: 0, prevClose: 0, fxRate };
    const price = getLivePrice(pos.ticker, marketData);
    const prevClose = marketData?.[pos.ticker]?.previousClose ?? price;
    return {
        val: pos.qty * price * fxRate,
        prevVal: pos.qty * prevClose * fxRate,
        price,
        prevClose,
        fxRate
    };
};

export const computePortfolioValue = (portfolio, marketData) =>
    Object.values(portfolio)
        .filter(isActivePosition)
        .reduce((sum, pos) => sum + getPositionValue(pos, marketData), 0);

export const isTradedToday = (quote, now = new Date()) =>
    !!quote?.lastTradeTime && new Date(quote.lastTradeTime * 1000).toDateString() === now.toDateString();

/** Last close on or before dateStr. History is sorted by date, so a binary search suffices. */
const closeOnOrBefore = (history, dateStr) => {
    let lo = 0;
    let hi = history.length - 1;
    let found = null;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (history[mid].date <= dateStr) {
            found = history[mid].close;
            lo = mid + 1;
        } else {
            hi = mid - 1;
        }
    }
    return found;
};

/** Live price from today onwards, otherwise history, otherwise the latest traded price (txs sorted by date). */
export const resolvePrice = (ticker, dateStr, marketData, todayStr, txs = []) => {
    if (dateStr >= todayStr) {
        const live = getLivePrice(ticker, marketData);
        if (live) return live;
    }
    const history = marketData?.[ticker]?.history;
    if (history?.length) {
        const close = closeOnOrBefore(history, dateStr);
        if (close !== null) return close;
    }
    for (let i = txs.length - 1; i >= 0; i--) {
        if (txs[i].ticker === ticker && getLocalISO(txs[i].date) <= dateStr) return txs[i].price;
    }
    return 0;
};

export const resolveFxRate = (cur, dateStr, marketData, todayStr) => {
    const code = (cur || '').toUpperCase();
    if (!code || code === 'DKK') return 1;
    return resolvePrice(`${code}DKK=X`, dateStr, marketData, todayStr) || 1;
};
