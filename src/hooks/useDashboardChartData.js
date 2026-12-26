import { useMemo } from 'react';
import { buildChartData, buildYearComparison, getRangeBounds } from '../chartData';
import { getPositionValueWithPrev, isActivePosition, isTradedToday } from '../valuation';

export default function useDashboardChartData(calc, marketData, settings, graphRange, customRange, selectedTickers, chartMode, fullscreenChart) {
    const todayStats = useMemo(() => {
        const traded = Object.values(calc.portfolio || {})
            .filter(p => isActivePosition(p) && isTradedToday(marketData[p.ticker]))
            .map(p => getPositionValueWithPrev(p, marketData));
        const totalPrev = traded.reduce((sum, p) => sum + p.prevVal, 0);
        const todayGain = traded.reduce((sum, p) => sum + p.val, 0) - totalPrev;
        return {
            todayGain,
            todayPct: totalPrev > 0 ? (todayGain / totalPrev) * 100 : 0,
            activeCount: traded.length
        };
    }, [calc.portfolio, marketData]);

    // Only the visible chart is prepared
    const benchmarkHistory = marketData[settings.benchmarkTicker]?.history;
    const seriesMode = fullscreenChart || chartMode;
    const chartData = useMemo(() => (seriesMode === 'yoy' ? [] : buildChartData({
        mode: seriesMode,
        calc,
        tickers: selectedTickers,
        bounds: getRangeBounds(graphRange, customRange),
        benchmarkHistory
    })), [seriesMode, calc, selectedTickers, graphRange, customRange, benchmarkHistory]);

    const yoyData = useMemo(
        () => (chartMode === 'yoy' ? buildYearComparison(calc.growthGraphData) : null),
        [chartMode, calc.growthGraphData]
    );

    return { todayStats, chartData, yoyData };
}
