import { getLocalISO } from './utils';

// More points than the chart has pixels only makes it slower.
const MAX_POINTS = 500;

/** First and last ISO date shown for a range, either of which may be null (open-ended). */
export const getRangeBounds = (range, customRange, now = new Date()) => {
    if (range === 'CUSTOM' && customRange.startIso && customRange.endIso) {
        return [customRange.startIso, customRange.endIso].sort();
    }
    if (/^\d{4}$/.test(range)) return [`${range}-01-01`, `${range}-12-31`];
    if (range === 'YTD') return [`${now.getFullYear()}-01-01`, null];
    const [, amount, unit] = /^(\d)([MY])$/.exec(range) || [];
    if (!amount) return [null, null];
    const start = new Date(now);
    if (unit === 'M') start.setMonth(start.getMonth() - Number(amount));
    else start.setFullYear(start.getFullYear() - Number(amount));
    return [getLocalISO(start), null];
};

const slice = (points, [from, to]) => points.filter(p => (!from || p.date >= from) && (!to || p.date <= to));

export const thinOut = (points, max = MAX_POINTS) => {
    if (points.length <= max) return points;
    const step = Math.ceil(points.length / max);
    // Counted from the end, so the latest value is always included
    return points.filter((_, i) => (points.length - 1 - i) % step === 0 || i === 0);
};

const withTimestamps = (points) => points.map(p => ({ ...p, date: Date.parse(p.date) }));

/** Returns are compounded, so a period is measured by dividing by the level it started at. */
const rebase = (value, base) => ((1 + value / 100) / (1 + base / 100) - 1) * 100;

const rebaseSeries = (points) => points.map(p => ({ ...p, value: rebase(p.value, points[0].value) }));

/** Combines one series per ticker into rows of { date, [ticker]: value }, carrying the last value forward. */
const mergeSeries = (seriesByTicker) => {
    const byDate = new Map();
    Object.entries(seriesByTicker).forEach(([ticker, points]) => points.forEach(p => {
        if (!byDate.has(p.date)) byDate.set(p.date, {});
        byDate.get(p.date)[ticker] = p.value;
    }));
    let latest = {};
    return [...byDate.keys()].sort().map(date => {
        latest = { ...latest, ...byDate.get(date) };
        return { date, ...latest };
    });
};

const addBenchmark = (points, history) => {
    if (!history?.length || !points.length) return points;
    let cursor = 0;
    const closeOn = (date) => {
        while (cursor + 1 < history.length && history[cursor + 1].date <= date) cursor++;
        return history[cursor].close;
    };
    const base = closeOn(points[0].date);
    return base > 0 ? points.map(p => ({ ...p, benchmark: (closeOn(p.date) / base - 1) * 100 })) : points;
};

/** Chart points for value or return: the whole portfolio, one ticker, or several compared. */
export const buildChartData = ({ mode, calc, tickers, bounds, benchmarkHistory }) => {
    const isGrowth = mode === 'growth';
    const holdings = calc.holdingGraphsByTicker || {};

    if (tickers.length > 1) {
        const series = Object.fromEntries(tickers.map(t => {
            const points = slice(holdings[t]?.[mode] || [], bounds);
            return [t, isGrowth && points.length ? rebaseSeries(points) : points];
        }));
        return withTimestamps(thinOut(mergeSeries(series)));
    }

    const all = tickers.length === 1
        ? holdings[tickers[0]]?.[mode] || []
        : (isGrowth ? calc.growthGraphData : calc.totalValueGraph) || [];
    const points = slice(all, bounds);
    if (!points.length) return [];
    if (!isGrowth) return withTimestamps(thinOut(points)).map(p => ({ ...p, netValue: p.netValue ?? p.value }));
    return withTimestamps(addBenchmark(thinOut(rebaseSeries(points)), benchmarkHistory));
};

/** Every year's return from 1 January, side by side by day of year. */
export const buildYearComparison = (growthGraphData = []) => {
    const rows = new Map();
    const bases = {};
    growthGraphData.forEach(({ date, value }) => {
        const year = date.slice(0, 4);
        bases[year] ??= value;
        const dayOfYear = Math.round((Date.parse(date) - Date.parse(`${year}-01-01`)) / 86400000);
        if (!rows.has(dayOfYear)) rows.set(dayOfYear, { dayOfYear });
        rows.get(dayOfYear)[year] = rebase(value, bases[year]);
    });
    return {
        data: [...rows.values()].sort((a, b) => a.dayOfYear - b.dayOfYear),
        years: Object.keys(bases).sort()
    };
};
