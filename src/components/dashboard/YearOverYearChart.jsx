import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, ReferenceLine } from 'recharts';
import { MONTH_LABELS, YOY_COLORS } from './chartTheme';

const YearOverYearChart = ({ yoyData, selectedYears }) => {
    if (!yoyData || !yoyData.data || yoyData.data.length === 0) {
        return <div className="h-full flex items-center justify-center text-gray-400 text-sm italic">Ingen data</div>;
    }
    
    const displayYears = selectedYears.length > 0 ? selectedYears : yoyData.years;
    
    return (
        <ResponsiveContainer width="100%" height="100%">
            <LineChart data={yoyData.data}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                <XAxis 
                    dataKey="dayOfYear" 
                    type="number" 
                    domain={[0, 365]} 
                    tickFormatter={(d) => MONTH_LABELS[Math.floor(d / 30.44)] || ''}
                    ticks={[0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334]}
                    axisLine={false} 
                    tickLine={false} 
                    tick={{ fontSize: 10, fill: '#9ca3af' }} 
                />
                <YAxis 
                    width={45} 
                    axisLine={false} 
                    tickLine={false} 
                    tickFormatter={(v) => `${v.toFixed(0)}%`} 
                    tick={{ fontSize: 10, fill: '#9ca3af' }} 
                />
                <Tooltip 
                    formatter={(v, name) => [`${v.toFixed(2)}%`, name]}
                    labelFormatter={(d) => {
                        const month = MONTH_LABELS[Math.floor(d / 30.44)] || '';
                        const dayInMonth = Math.round(d % 30.44) + 1;
                        return `~${dayInMonth}. ${month}`;
                    }}
                    contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid #e5e7eb', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.05)' }}
                />
                <ReferenceLine y={0} stroke="#d1d5db" strokeWidth={1} />
                {displayYears.map((year, i) => (
                    <Line 
                        key={year} 
                        type="monotone" 
                        dataKey={year} 
                        stroke={YOY_COLORS[i % YOY_COLORS.length]} 
                        strokeWidth={year === String(new Date().getFullYear()) ? 2.5 : 1.5}
                        strokeOpacity={year === String(new Date().getFullYear()) ? 1 : 0.7}
                        dot={false} 
                        isAnimationActive={false} 
                    />
                ))}
            </LineChart>
        </ResponsiveContainer>
    );
};

export default YearOverYearChart;
