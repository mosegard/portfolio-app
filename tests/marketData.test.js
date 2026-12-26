import { describe, it, expect } from 'vitest';
import { buildChartData, buildYearComparison, getRangeBounds, thinOut } from '../src/chartData';
import { mergeHistory } from '../src/hooks/useMarketData';
import { compressMarketData, decompressMarketData } from '../src/utils';
import { parseHistory } from '../src/yahoo';

const day = (iso, time = '00:00') => Date.parse(`${iso}T${time}:00Z`) / 1000;
const chart = (symbol, points) => ({
    meta: { symbol },
    timestamp: points.map(([t]) => t),
    indicators: { quote: [{ close: points.map(([, close]) => close) }] }
});

describe('parseHistory', () => {
    it('keeps the precision of exchange rates and skips missing closes', () => {
        const history = parseHistory(chart('USDDKK=X', [[day('2024-12-30'), 7.166800022125244], [day('2024-12-31'), null]]));
        expect(history).toEqual([{ date: '2024-12-30', close: 7.1668 }]);
    });

    it('dates exchange rates by London time, also during summer time', () => {
        const dates = parseHistory(chart('EURDKK=X', [[day('2024-06-10', '23:00'), 7.46], [day('2024-12-10'), 7.46]])).map(p => p.date);
        expect(dates).toEqual(['2024-06-11', '2024-12-10']);
    });

    it('survives the cache unchanged', () => {
        const history = [{ date: '2024-06-11', close: 7.459385 }, { date: '2024-12-10', close: 21780 }];
        expect(decompressMarketData(compressMarketData(history))).toEqual(history);
    });
});

describe('mergeHistory', () => {
    const history = [{ date: '2024-01-02', close: 100 }, { date: '2024-01-03', close: 102 }, { date: '2024-01-04', close: 101 }];

    it('replaces the overlap and adds new days, even if the last known day changed during the session', () => {
        const recent = [{ date: '2024-01-03', close: 102 }, { date: '2024-01-04', close: 108 }, { date: '2024-01-05', close: 109 }];
        expect(mergeHistory(history, recent)).toEqual([history[0], ...recent]);
    });

    it('asks for a full reload when old prices have been adjusted for a split', () => {
        expect(mergeHistory(history, [{ date: '2024-01-03', close: 10.2 }, { date: '2024-01-05', close: 10.9 }])).toBeNull();
    });

    it('asks for a full reload when there is a gap', () => {
        expect(mergeHistory(history, [{ date: '2024-02-01', close: 101 }])).toBeNull();
    });
});

describe('chart data', () => {
    const growth = [['2023-12-31', 100], ['2024-06-30', 140], ['2024-12-31', 200]].map(([date, value]) => ({ date, value }));

    it.each([
        ['ALL', [null, null]],
        ['YTD', ['2024-01-01', null]],
        ['3M', ['2024-03-15', null]],
        ['2Y', ['2022-06-15', null]],
        ['2023', ['2023-01-01', '2023-12-31']]
    ])('understands the range %s', (range, expected) => {
        expect(getRangeBounds(range, {}, new Date(2024, 5, 15))).toEqual(expected);
    });

    it('measures return from the start of the period, for one series and for several', () => {
        const calc = { growthGraphData: growth, holdingGraphsByTicker: { A: { growth }, B: { growth: growth.slice(1) } } };
        const bounds = ['2023-12-31', null];
        expect(buildChartData({ mode: 'growth', calc, tickers: [], bounds }).map(p => p.value)).toEqual([0, 20, 50].map(v => expect.closeTo(v)));
        const compared = buildChartData({ mode: 'growth', calc, tickers: ['A', 'B'], bounds });
        expect(compared.map(p => p.A)).toEqual([0, 20, 50].map(v => expect.closeTo(v)));
        expect(compared.map(p => p.B)).toEqual([undefined, expect.closeTo(0), expect.closeTo(25)]);
    });

    it('thins out long series but keeps the first and latest point', () => {
        const thinned = thinOut(Array.from({ length: 2345 }, (_, i) => i), 500);
        expect(thinned.length).toBeLessThanOrEqual(501);
        expect([thinned[0], thinned.at(-1)]).toEqual([0, 2344]);
    });

    it('lines up years by day', () => {
        const { data, years } = buildYearComparison([['2023-01-01', 0], ['2023-07-01', 10], ['2024-01-01', 21], ['2024-12-31', 21]].map(([date, value]) => ({ date, value })));
        expect(years).toEqual(['2023', '2024']);
        expect(data[0]).toEqual({ dayOfYear: 0, 2023: 0, 2024: 0 });
        expect(data.at(-1).dayOfYear).toBe(365);
    });
});
