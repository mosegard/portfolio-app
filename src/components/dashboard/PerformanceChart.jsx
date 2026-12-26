import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, ReferenceLine, ReferenceArea } from 'recharts';
import { formatCurrency } from '../../utils';
import { MONTH_LABELS, SERIES_COLORS } from './chartTheme';

// Recharts has no built-in touch support - its tooltip only reacts to real mouse
// events. Re-dispatching each touch move as a synthetic mousemove lets the same
// hover/tooltip behavior work with a finger, and touch-action:none stops the page
// from scrolling underneath while the user scrubs across the chart.
const dispatchSyntheticMouseMove = (touch) => {
    const target = document.elementFromPoint(touch.clientX, touch.clientY);
    target?.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: touch.clientX, clientY: touch.clientY }));
};

const PerformanceChart = ({ type, data, chartSelection, onChartMouse, isMulti, selectedTickers, graphRange, numericYearTicks, showYearLines, settings, showGross, showInvested }) => (
    <div
        className="w-full h-full touch-none"
        onTouchStart={e => e.touches[0] && dispatchSyntheticMouseMove(e.touches[0])}
        onTouchMove={e => e.touches[0] && dispatchSyntheticMouseMove(e.touches[0])}
    >
    <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data}
            onMouseDown={e => onChartMouse(e, type, 'down')}
            onMouseMove={e => onChartMouse(e, type, 'move')}
            onMouseUp={() => onChartMouse(null, type, 'up')}
            onMouseLeave={e => onChartMouse(e, type, 'leave')}
        >
            <defs>
                <linearGradient id="colorVal" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.1} />
                    <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="colorNet" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.2} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="colorGrowth" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.2} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                </linearGradient>
            </defs>
            
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" opacity={1.0} />
            
            <XAxis 
                dataKey="date" 
                type="number" 
                domain={['dataMin', 'dataMax']} 
                tickFormatter={(ts) => {
                    if (!ts) return '';
                    const d = new Date(ts);
                    const day = d.getDate();
                    const month = MONTH_LABELS[d.getMonth()];
                    const year = d.getFullYear();
                    return graphRange === 'ALL' ? `${month} ${year}` : `${day}. ${month}`;
                }} 
                ticks={graphRange === 'ALL' ? numericYearTicks : null} 
                axisLine={false} 
                tickLine={false} 
                tick={{ fontSize: 10, fill: '#9ca3af' }} 
                minTickGap={40} 
            />
            
            <YAxis 
                width={45} 
                axisLine={false} 
                tickLine={false} 
                domain={['auto', 'auto']} 
                tickFormatter={(v) => {
                    if (type !== 'value') return `${v.toFixed(0)}%`;
                    if (Math.abs(v) >= 1000000) return `${Number((v / 1000000).toFixed(2))}m`;
                    if (Math.abs(v) >= 1000) return `${Number((v / 1000).toFixed(1))}k`;
                    return v;
                }} 
                tick={{ fontSize: 10, fill: '#9ca3af' }} 
            />

            <Tooltip 
                formatter={(v, n) => [type === 'value' ? formatCurrency(v) : `${v.toFixed(2)}%`, n === 'netValue' ? 'Efter Skat' : n === 'value' ? (type === 'value' ? 'Før Skat' : 'Portefølje') : n === 'benchmark' ? 'Benchmark' : n]} 
                labelFormatter={(ts) => {
                    if (!ts) return '';
                    const d = new Date(ts);
                    return `${d.getDate()}. ${MONTH_LABELS[d.getMonth()].toLowerCase()} ${d.getFullYear()}`;
                }}
                contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid #e5e7eb', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.05)' }}
            />
            
            <ReferenceLine y={0} stroke="#d1d5db" strokeWidth={1} />
            
            {showYearLines && numericYearTicks.map(t => <ReferenceLine key={t} x={t} stroke="#e5e7eb" />)}

            {chartSelection.chart === type && chartSelection.start && chartSelection.end && !isMulti && (
                <ReferenceArea x1={Math.min(chartSelection.start, chartSelection.end)} x2={Math.max(chartSelection.start, chartSelection.end)} strokeOpacity={0.1} fill={type === 'growth' ? "#10b981" : "#2563eb"} fillOpacity={0.08} />
            )}

            {isMulti ? selectedTickers.map((t, i) => (
                <Area key={t} type="monotone" dataKey={t} stroke={SERIES_COLORS[i % SERIES_COLORS.length]} strokeWidth={1.5} fill="none" isAnimationActive={false} />
            )) : (
                type === 'value' ? (
                    <>
                        {showInvested && (
                            <Area type="step" dataKey="invested" name="Indskud" stroke="#9ca3af" strokeWidth={1} strokeDasharray="4 4" fill="none" isAnimationActive={false} />
                        )}
                        {showGross && (
                            <Area type="monotone" dataKey="value" name="value" stroke="#3b82f6" strokeWidth={1.5} fill="url(#colorVal)" isAnimationActive={false} />
                        )}
                        <Area type="monotone" dataKey="netValue" name="netValue" stroke="#10b981" strokeWidth={1.5} fill="url(#colorNet)" isAnimationActive={false} />
                    </>
                ) : (
                    <>
                        <Area type="monotone" dataKey="value" stroke="#10b981" strokeWidth={1.5} fill="url(#colorGrowth)" isAnimationActive={false} />
                        {settings.benchmarkTicker && <Area type="monotone" dataKey="benchmark" name="benchmark" stroke="#f59e0b" strokeWidth={1.5} strokeDasharray="3 3" fill="none" isAnimationActive={false} />}
                    </>
                )
            )}
        </AreaChart>
    </ResponsiveContainer>
    </div>
);

export default PerformanceChart;
