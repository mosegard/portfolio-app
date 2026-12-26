import { useEffect, useRef, useState } from 'react';

const TickerSelector = ({ tickers, selected, onChange, colors }) => {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const boxRef = useRef(null);
    useEffect(() => {
        if (!open) return;
        const onClick = (e) => { if (!boxRef.current?.contains(e.target)) setOpen(false); };
        window.addEventListener('mousedown', onClick);
        return () => window.removeEventListener('mousedown', onClick);
    }, [open]);

    const filtered = query ? tickers.filter(t => t.toLowerCase().includes(query.toLowerCase())) : tickers;
    const toggle = (t) => onChange(prev => prev.includes(t) ? prev.filter(x => x !== t) : [...prev, t]);

    return (
        <div className="relative" ref={boxRef}>
            <button type="button" className="px-2.5 py-1 text-[11px] font-bold rounded-md text-gray-500 hover:text-gray-800 hover:bg-gray-100 transition-all flex items-center gap-1" onClick={() => setOpen(o => !o)}>
                <i className="ph ph-chart-line-up"></i>
                {selected.length > 0 && <span className="bg-blue-100 text-blue-700 px-1.5 rounded-full text-[10px]">{selected.length}</span>}
            </button>
            {open && (
                <div className="absolute top-full right-0 mt-1 z-40 w-56 bg-white border border-gray-100 rounded-lg shadow-xl">
                    <div className="p-2 border-b border-gray-100">
                        <input type="text" className="w-full px-2 py-1.5 text-xs border border-gray-100 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-400" placeholder="Søg ticker…" value={query} onChange={e => setQuery(e.target.value)} />
                    </div>
                    <div className="max-h-48 overflow-auto p-1">
                        {filtered.map((t, i) => (
                            <button key={t} className={`w-full text-left px-2.5 py-1.5 text-xs rounded-md flex items-center gap-2 ${selected.includes(t) ? 'bg-blue-50 text-blue-700' : 'hover:bg-gray-50'}`} onClick={() => toggle(t)}>
                                <span className="inline-block w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: colors[i % colors.length] }}></span>
                                <span className="flex-1 font-medium">{t}</span>
                                {selected.includes(t) && <i className="ph ph-check text-blue-600"></i>}
                            </button>
                        ))}
                    </div>
                    {selected.length > 0 && (
                        <div className="p-2 border-t border-gray-100">
                            <button className="w-full px-2 py-1 text-xs rounded-md text-gray-500 hover:bg-gray-100" onClick={() => { onChange([]); setOpen(false); }}>Nulstil</button>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

export default TickerSelector;
