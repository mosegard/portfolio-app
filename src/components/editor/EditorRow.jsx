import { memo, useState } from 'react';
import FlatpickrDate from '../FlatpickrDate';
import NumberInput from '../NumberInput';
import { TYPE_OPTIONS, CURRENCY_OPTIONS, formatDanishNumber, formatNumber2, parseDanishNumber } from '../../utils';

const WARNING_STYLE = 'bg-orange-50 text-orange-700 border border-orange-300';

const focusNextOnEnter = (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const focusables = Array.from(e.currentTarget.closest('tr')?.querySelectorAll('input, select') || []);
    focusables[focusables.indexOf(e.currentTarget) + 1]?.focus();
};

const FxCalculator = ({ row, currency, onApply, onClose }) => {
    const [amount, setAmount] = useState('');
    const dkk = parseDanishNumber(amount);
    const total = Math.abs(parseDanishNumber(row['Qty']) * parseDanishNumber(row['Price']));
    const rate = dkk > 0 && total > 0 ? dkk / total : null;
    const apply = () => { if (rate) onApply(rate); };

    return (
        <div className="absolute z-30 top-full right-0 mt-1 bg-white border border-gray-200 rounded-lg shadow-xl p-3 w-56">
            <div className="text-[10px] font-medium text-gray-500 mb-1.5">Total amount in DKK</div>
            <div className="flex gap-1">
                <input
                    autoFocus
                    className="flex-1 min-w-0 border border-gray-200 rounded px-2 py-1.5 text-sm focus:border-blue-400 outline-none"
                    inputMode="decimal"
                    value={amount}
                    onChange={e => setAmount(e.target.value)}
                    onKeyDown={e => {
                        if (e.key === 'Enter') apply();
                        if (e.key === 'Escape') onClose();
                    }}
                    placeholder="e.g. 3.400"
                />
                <button onClick={apply} className="px-2 py-1.5 bg-blue-500 hover:bg-blue-600 text-white rounded text-xs font-medium" disabled={!rate}>OK</button>
            </div>
            {rate && (
                <div className="mt-1.5 text-[10px] text-gray-500">
                    Rate: <span className="font-mono font-medium text-gray-700">{rate.toFixed(4)}</span>
                    <span className="ml-1">({currency} → DKK)</span>
                </div>
            )}
            {dkk > 0 && total === 0 && <div className="mt-1.5 text-[10px] text-orange-500">Fill in Qty and Price first</div>}
        </div>
    );
};

const describeDelta = ({ row, isTrade, conversion }) => {
    const product = [row['Qty'], row['Price'], conversion].map(n => formatDanishNumber(n)).join(' x ');
    return isTrade
        ? `${row['Type']}: -(${product}) - ${formatDanishNumber(row['Commission'])}`
        : `Cash: (${product}) - ${formatDanishNumber(row['Withheld Tax'])}`;
};

const EditorRow = ({ entry, showAccount, onUpdate, onDelete }) => {
    const { row } = entry;
    const [showCalculator, setShowCalculator] = useState(false);
    const update = (column) => (value) => onUpdate(row._id, column, value);
    const updateFromEvent = (column) => (e) => onUpdate(row._id, column, e.target.value);

    return (
        <tr className="group hover:bg-blue-50/30">
            <td className="p-1 text-center sticky left-0 bg-white group-hover:bg-blue-50/30 border-r border-gray-100">
                <div className="flex items-center gap-0.5 justify-center">
                    <button onClick={() => onDelete(row._id)} className="text-gray-300 hover:text-red-500" aria-label="Delete row"><i className="ph ph-trash"></i></button>
                    {(entry.warnFx || entry.warnTicker) && <i className="ph ph-warning text-orange-400 text-xs" title="Row has validation issues"></i>}
                </div>
            </td>
            <td className="p-1"><FlatpickrDate value={row['Date']} onChange={update('Date')} onKeyDown={focusNextOnEnter} /></td>
            <td className="p-1">
                <select className="w-20 input-base p-1 rounded font-medium text-gray-700" value={row['Type']} onChange={updateFromEvent('Type')} onKeyDown={focusNextOnEnter}>
                    {TYPE_OPTIONS.map(o => <option key={o} value={o}>{o}</option>)}
                </select>
            </td>
            <td className="p-1">
                <input className={`w-full min-w-24 input-base p-1 rounded font-medium ${entry.warnTicker ? WARNING_STYLE : ''}`} value={row['Ticker']} onChange={updateFromEvent('Ticker')} onKeyDown={focusNextOnEnter} title={entry.warnTicker ? `Missing ticker for ${row['Type']}` : ''} />
            </td>
            <td className="p-1 relative group/qty">
                <NumberInput value={row['Qty']} onCommit={update('Qty')} extraClass="w-24" />
                {entry.isDividend && row['Ticker'] && (
                    <div className="absolute top-0 right-0 -mr-1 -mt-3 pointer-events-none opacity-0 group-hover/qty:opacity-100 transition-opacity z-10">
                        <div className="bg-gray-800 text-white text-[10px] px-2 py-1 rounded shadow-lg">Held: {formatDanishNumber(entry.heldBefore, 0)} pcs</div>
                    </div>
                )}
            </td>
            <td className="p-1"><NumberInput value={row['Price']} onCommit={update('Price')} extraClass={entry.isCash ? 'text-gray-300' : ''} /></td>
            <td className="p-1">
                <select className="w-16 input-base p-1 rounded text-xs" value={row['Currency']} onChange={updateFromEvent('Currency')} onKeyDown={focusNextOnEnter}>
                    {CURRENCY_OPTIONS.map(o => <option key={o} value={o}>{o}</option>)}
                </select>
            </td>
            <td className="p-1 relative">
                <div className="flex items-center gap-0.5">
                    <NumberInput
                        value={row['FxRate']}
                        onCommit={update('FxRate')}
                        extraClass={entry.warnFx ? `${WARNING_STYLE} font-bold` : ''}
                        title={entry.warnFx ? 'Critical: Foreign currency with Rate 1.00' : 'Exchange Rate'}
                    />
                    {entry.currency !== 'DKK' && (
                        <button
                            onClick={() => setShowCalculator(open => !open)}
                            className={`shrink-0 w-5 h-5 flex items-center justify-center rounded text-[10px] ${showCalculator ? 'bg-blue-100 text-blue-600' : 'text-gray-300 hover:text-blue-500 hover:bg-blue-50'}`}
                            title="Calculate rate from DKK amount"
                        >
                            <i className="ph ph-calculator"></i>
                        </button>
                    )}
                </div>
                {showCalculator && (
                    <FxCalculator row={row} currency={entry.currency} onClose={() => setShowCalculator(false)}
                        onApply={rate => { update('FxRate')(rate); setShowCalculator(false); }} />
                )}
            </td>
            <td className="p-1">
                <NumberInput value={row['Commission']} onCommit={update('Commission')} extraClass={entry.isTrade ? 'text-gray-700' : 'text-gray-300'} title={`Trading Fee in ${entry.accountCurrency}`} />
            </td>
            <td className="p-1">
                <NumberInput
                    value={row['Withheld Tax']}
                    onCommit={update('Withheld Tax')}
                    extraClass={entry.taxWarning ? `${WARNING_STYLE} font-bold` : entry.isDividend ? 'text-gray-700' : 'text-gray-300'}
                    title={entry.taxWarning || `Dividend Tax in ${entry.accountCurrency}`}
                />
            </td>
            {showAccount && (
                <td className="p-1"><input className="w-24 input-base p-1 rounded text-xs" value={row['Account']} onChange={updateFromEvent('Account')} onKeyDown={focusNextOnEnter} /></td>
            )}
            <td className="p-1"><input className="w-24 input-base p-1 rounded text-gray-400 text-xs" value={row['Note'] || ''} title={row['Note'] || ''} onChange={updateFromEvent('Note')} onKeyDown={focusNextOnEnter} /></td>
            <td className={`p-2 text-right font-mono ${entry.delta >= 0 ? 'text-green-600' : 'text-red-600'}`} title={describeDelta(entry)}>{formatNumber2(entry.delta)}</td>
            <td className="p-2 text-right font-mono font-bold text-gray-700">{formatNumber2(entry.balance)}</td>
        </tr>
    );
};

// Ledger entries are rebuilt on every change, so compare their contents rather than identity.
const isSameRow = (prev, next) =>
    prev.showAccount === next.showAccount
    && Object.keys(next.entry).every(key => prev.entry[key] === next.entry[key]);

export default memo(EditorRow, isSameRow);
