import { useEffect, useState } from 'react';

const AnimatedValue = ({ value, formatter, className = "", showTrend = true, suffix = null }) => {
    const [display, setDisplay] = useState(value);
    const [diff, setDiff] = useState(0);

    useEffect(() => {
        if (value === display) return;
        const startVal = display;
        const endVal = value;
        const diffVal = endVal - startVal;
        
        setDiff(diffVal);
        
        const duration = 1000;
        const start = performance.now();
        
        let req;
        const tick = (now) => {
            const p = Math.min((now - start) / duration, 1);
            const ease = 1 - Math.pow(1 - p, 4); // easeOutQuart
            setDisplay(startVal + (endVal - startVal) * ease);
            if (p < 1) req = requestAnimationFrame(tick);
            else setDisplay(endVal);
        };
        req = requestAnimationFrame(tick);
        
        const timer = setTimeout(() => setDiff(0), 4000);
        return () => { cancelAnimationFrame(req); clearTimeout(timer); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [value]);

    return (
        <div className={`flex items-center ${className}`}>
            <span>
                {formatter ? formatter(display) : display}
                {suffix}
            </span>
            {showTrend && Math.abs(diff) > 0.01 && (
                <span className={`ml-2 flex items-center text-sm font-bold animate-in slide-in-from-bottom-2 fade-in duration-300 ${diff > 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                    <i className={`ph ${diff > 0 ? 'ph-arrow-up-right' : 'ph-arrow-down-right'}`}></i>
                    {formatter ? formatter(Math.abs(diff)) : Math.abs(diff).toFixed(2)}
                </span>
            )}
        </div>
    );
};

export default AnimatedValue;
