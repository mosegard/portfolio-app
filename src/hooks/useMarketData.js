import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { compressMarketData, decompressMarketData } from '../utils';
import { fetchChart, parseHistory } from '../yahoo';

export const CACHE_KEY = 'marketDataCache_v3';
const OBSOLETE_CACHE_KEY = 'marketDataCache_v2'; // prices and exchange rates rounded to two decimals

const REFRESH_INTERVAL = 60 * 1000;
// Slightly below the refresh interval, so a quote is always due again at the next tick.
const STALE_ACTIVE = 55 * 1000;
const STALE_INACTIVE = 24 * 60 * 60 * 1000;
const DAY_SECONDS = 24 * 60 * 60;
const RECENT_DAYS = 7;
const FULL_RELOAD_AFTER = 30 * DAY_SECONDS * 1000;

const fxTicker = (currency) => `${currency}DKK=X`;

const readCache = () => {
    try {
        return JSON.parse(localStorage.getItem(CACHE_KEY)) || {};
    } catch (e) {
        console.error('[MarketData] Cache load failed', e);
        return {};
    }
};

const inflate = (item) => ({
    history: decompressMarketData(item.h),
    historyFrom: item.f,
    fullyLoadedAt: item.a,
    lastUpdated: item.u,
    currency: item.c,
    price: item.p,
    previousClose: item.pc,
    lastTradeTime: item.lt
});

const compress = (item) => ({
    h: compressMarketData(item.history),
    f: item.historyFrom,
    a: item.fullyLoadedAt,
    c: item.currency,
    p: item.price,
    pc: item.previousClose,
    lt: item.lastTradeTime,
    u: item.lastUpdated
});

const saveToCache = (updates, keep) => {
    const store = readCache();
    Object.entries(updates).forEach(([ticker, item]) => { store[ticker] = compress(item); });
    try {
        localStorage.setItem(CACHE_KEY, JSON.stringify(store));
    } catch (e) {
        console.warn('[MarketData] Cache full, dropping unused tickers', e);
        Object.keys(store).filter(t => !keep.has(t)).forEach(t => { delete store[t]; });
        try {
            localStorage.setItem(CACHE_KEY, JSON.stringify(store));
        } catch (err) {
            console.error('[MarketData] Save failed', err);
        }
    }
};

/** Appends recent closes, or returns null if they contradict what we have (e.g. after a stock split). */
export const mergeHistory = (history, recent) => {
    if (!recent.length) return history;
    const known = new Map(history.slice(-20).map(p => [p.date, p.close]));
    // The last known close may have been recorded mid-session, so it is allowed to differ.
    const lastKnown = history.at(-1).date;
    const overlap = recent.filter(p => known.has(p.date) && p.date !== lastKnown);
    const agrees = overlap.length > 0 && overlap.every(p => Math.abs(p.close / known.get(p.date) - 1) < 0.005);
    return agrees ? [...history.filter(p => p.date < recent[0].date), ...recent] : null;
};

const fetchQuote = async (ticker, from, cached) => {
    const now = Date.now();
    const canExtend = cached?.history?.length > 20 && cached.historyFrom <= from && now - cached.fullyLoadedAt < FULL_RELOAD_AFTER;
    let result = null;
    let history = null;
    if (canExtend) {
        const lastDate = new Date(cached.history.at(-1).date).getTime() / 1000;
        result = await fetchChart(ticker, { from: lastDate - RECENT_DAYS * DAY_SECONDS });
        history = mergeHistory(cached.history, parseHistory(result));
    }
    const isFull = !history;
    if (isFull) {
        result = await fetchChart(ticker, { from });
        history = parseHistory(result);
    }

    // If the last candle is today's, the previous close is the one before it.
    const { meta } = result;
    const price = meta.regularMarketPrice;
    const last = history.at(-1)?.close;
    const lastIsToday = history.length >= 2 && Math.abs(last - price) / (price || 1) < 0.0001;
    const previousClose = lastIsToday ? history.at(-2).close : last ?? meta.chartPreviousClose ?? meta.previousClose;

    return {
        history,
        historyFrom: isFull ? from : cached.historyFrom,
        fullyLoadedAt: isFull ? now : cached.fullyLoadedAt,
        currency: meta.currency,
        price,
        previousClose,
        lastTradeTime: meta.regularMarketTime,
        lastUpdated: now
    };
};

const isSameQuote = (a, b) => !!a && a.price === b.price && a.previousClose === b.previousClose
    && a.lastTradeTime === b.lastTradeTime && a.history.length === b.history.length && a.historyFrom === b.historyFrom;

/** Loads and refreshes prices for all tickers and currencies in use, cached in localStorage. */
export default function useMarketData(txs, benchmarkTicker, uniqueTickers) {
    const [marketData, setMarketData] = useState(() =>
        Object.fromEntries(Object.entries(readCache()).filter(([, item]) => item?.h).map(([t, item]) => [t, inflate(item)])));
    const [loading, setLoading] = useState(false);
    // When each ticker was last checked. Kept apart from the data, so an unchanged price triggers no recalculation.
    const [checkedAt, setCheckedAt] = useState(() =>
        Object.fromEntries(Object.entries(marketData).map(([t, d]) => [t, d.lastUpdated || 0])));
    const lastUpdate = useMemo(() => {
        const latest = Math.max(0, ...Object.values(checkedAt));
        return latest ? new Date(latest) : null;
    }, [checkedAt]);

    useEffect(() => localStorage.removeItem(OBSOLETE_CACHE_KEY), []);

    const inFlight = useRef(new Set());
    const fetchMarketData = useCallback(async (force = false) => {
        const held = {};
        const firstTraded = {};
        txs.forEach(t => {
            firstTraded[t.ticker] ??= t.date.getTime() / 1000;
            if (t.type === 'BUY' || t.type === 'SELL') held[t.ticker] = (held[t.ticker] || 0) + t.qty;
        });
        const currencies = [...new Set(txs.map(t => t.currency).filter(c => c && c !== 'DKK'))].map(fxTicker);
        const active = new Set([
            ...Object.keys(held).filter(t => Math.abs(held[t]) > 0.001),
            ...currencies,
            ...(benchmarkTicker ? [benchmarkTicker] : [])
        ]);
        const all = new Set([...uniqueTickers, ...active]);

        const now = Date.now();
        const targets = [...all].filter(ticker => {
            if (inFlight.current.has(ticker)) return false;
            const age = now - (checkedAt[ticker] || 0);
            return force || age > (active.has(ticker) ? STALE_ACTIVE : STALE_INACTIVE);
        });
        if (targets.length === 0) return;

        setLoading(true);
        targets.forEach(t => inFlight.current.add(t));
        const defaultStart = txs.length ? txs[0].date.getTime() / 1000 : now / 1000 - 2 * 365 * DAY_SECONDS;
        const checked = {};
        const changed = {};
        await Promise.all(targets.map(async (ticker) => {
            const from = Math.floor((firstTraded[ticker] ?? defaultStart) - 30 * DAY_SECONDS);
            const cached = marketData[ticker];
            // Failures are stamped too, so delisted tickers aren't retried on every cycle.
            checked[ticker] = Date.now();
            try {
                const quote = await fetchQuote(ticker, from, cached);
                if (!isSameQuote(cached, quote)) changed[ticker] = quote;
            } catch (e) {
                console.warn(`[MarketData] Failed to fetch ${ticker}:`, e.message);
                if (!cached) changed[ticker] = { history: [], lastUpdated: checked[ticker] };
            }
        }));
        targets.forEach(t => inFlight.current.delete(t));
        setCheckedAt(prev => ({ ...prev, ...checked }));
        if (Object.keys(changed).length > 0) {
            setMarketData(prev => ({ ...prev, ...changed }));
            saveToCache(changed, all);
        }
        setLoading(inFlight.current.size > 0);
    }, [txs, benchmarkTicker, uniqueTickers, marketData, checkedAt]);

    // The latest version is kept in a ref, because its identity changes with every fetch
    // and would otherwise restart the interval below.
    const latestFetch = useRef(fetchMarketData);
    useEffect(() => { latestFetch.current = fetchMarketData; }, [fetchMarketData]);

    const tickersKey = uniqueTickers.join(',');
    useEffect(() => {
        const refresh = () => { if (!document.hidden) latestFetch.current(); };
        latestFetch.current();
        const interval = setInterval(refresh, REFRESH_INTERVAL);
        document.addEventListener('visibilitychange', refresh);
        return () => {
            clearInterval(interval);
            document.removeEventListener('visibilitychange', refresh);
        };
    }, [tickersKey, benchmarkTicker]);

    return { marketData, loading, lastUpdate, fetchMarketData };
}
