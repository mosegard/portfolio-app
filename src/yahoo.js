const PROXY = 'https://yahoo-proxy.jespermosegaard.workers.dev/?url=';

const REQUEST_TIMEOUT = 20000;

const toDateStr = (unixSeconds) => new Date(unixSeconds * 1000).toISOString().split('T')[0];

/** Daily chart data for a ticker. Throws if Yahoo doesn't know it. */
export const fetchChart = async (ticker, { from, to = Math.floor(Date.now() / 1000), events = 'div' }) => {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?period1=${Math.floor(from)}&period2=${to}&interval=1d&events=${events}`;
    const res = await fetch(`${PROXY}${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT) });
    const json = await res.json();
    const result = json.chart?.result?.[0];
    if (!result) throw new Error(json.chart?.error?.description || `No data for ${ticker}`);
    return result;
};

// Exchange rates are stamped at midnight in London, which is the previous day in UTC during summer time.
const londonDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' });
const toFxDateStr = (unixSeconds) => londonDate.format(unixSeconds * 1000);

export const parseHistory = (result) => {
    const toDate = result.meta.symbol?.endsWith('=X') ? toFxDateStr : toDateStr;
    const closes = result.indicators.quote[0].close || [];
    return (result.timestamp || [])
        .map((t, i) => ({ date: toDate(t), close: closes[i] ? Number(closes[i].toPrecision(7)) : null }))
        .filter(point => point.close != null);
};

/** Stock splits since a date, as [{ date, ratio }]. A 10:1 split has ratio 10. */
export const fetchSplits = async (ticker, fromIso) => {
    const result = await fetchChart(ticker, { from: new Date(fromIso).getTime() / 1000, events: 'split' });
    return Object.values(result.events?.splits || {})
        .map(s => ({ date: toDateStr(s.date), ratio: s.numerator / s.denominator }));
};
