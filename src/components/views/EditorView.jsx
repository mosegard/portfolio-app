import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import EditorRow from '../editor/EditorRow';
import { BuySellModal, CashTransferModal, DividendModal, InterestModal } from '../TransactionModals';
import { buildLedger } from '../../ledger';
import { EDITOR_COLUMNS, createRowId, determineType, normalizeCurrency, todayDanish } from '../../utils';

const MODALS = [
    { key: 'buy', label: 'Buy', icon: 'ph-arrow-up-right', style: 'border-green-200 hover:bg-green-50 text-green-700' },
    { key: 'sell', label: 'Sell', icon: 'ph-arrow-down-right', style: 'border-red-200 hover:bg-red-50 text-red-700' },
    { key: 'transfer', label: 'Transfer', icon: 'ph-arrows-left-right', style: 'border-blue-200 hover:bg-blue-50 text-blue-700' },
    { key: 'dividend', label: 'Dividend', icon: 'ph-coins', style: 'border-yellow-200 hover:bg-yellow-50 text-yellow-700' },
    { key: 'interest', label: 'Interest', icon: 'ph-percent', style: 'border-emerald-200 hover:bg-emerald-50 text-emerald-700' }
];

const PAGE_SIZE = 40;

const EditorView = ({ rows, setRows, filterAccount, accounts, accountCurrencies, tickers, statusMsg, onOpenSaxoImport }) => {
    const [filters, setFilters] = useState({});
    const [modal, setModal] = useState(null);

    // Rows are added as the user scrolls towards them, so opening a long history is fast.
    const [limit, setLimit] = useState(PAGE_SIZE);
    const endRef = useRef(null);
    useEffect(() => {
        const observer = new IntersectionObserver(
            ([end]) => { if (end.isIntersecting) setLimit(n => n + PAGE_SIZE); },
            { root: endRef.current.parentElement, rootMargin: '0px 0px 800px 0px' }
        );
        observer.observe(endRef.current);
        return () => observer.disconnect();
    }, [limit]);

    const isAllAccounts = filterAccount === 'All';
    const accountCurrency = isAllAccounts ? '' : accountCurrencies[filterAccount] || 'DKK';
    const columns = EDITOR_COLUMNS.filter(c => isAllAccounts || c !== 'Account');

    const updateRow = useCallback((id, column, value) => setRows(prev => prev.map(row => {
        if (row._id !== id) return row;
        let next = value;
        if (column === 'Type') next = determineType(value, row['Ticker'], row['Qty']);
        if (column === 'Currency') next = normalizeCurrency(value);
        if (column === 'FxRate') next = value || 1;
        return { ...row, [column]: next };
    })), [setRows]);

    const deleteRow = useCallback((id) => {
        if (confirm('Delete?')) setRows(prev => prev.filter(r => r._id !== id));
    }, [setRows]);

    const addRows = (newRows) => setRows(prev => [...newRows, ...prev]);

    const addBlankRow = () => addRows([{
        _id: createRowId(),
        _createdAt: Date.now(),
        'Date': todayDanish(), 'Type': 'Stock', 'Ticker': '', 'Qty': 0, 'Price': 0,
        'Currency': accountCurrency || 'DKK', 'FxRate': 1, 'Commission': 0, 'Withheld Tax': 0,
        'Account': isAllAccounts ? '' : filterAccount
    }]);

    const ledger = useMemo(() => buildLedger(rows, accountCurrencies), [rows, accountCurrencies]);

    const visible = useMemo(() => {
        const active = Object.entries(filters).filter(([, text]) => text);
        return ledger.filter(({ row }) =>
            (isAllAccounts || row['Account'] === filterAccount)
            && active.every(([column, text]) => String(row[column] || '').toLowerCase().includes(text.toLowerCase()))
        ).reverse();
    }, [ledger, filters, filterAccount, isAllAccounts]);

    const modalProps = {
        accounts, accountCurrencies, tickers, onSubmit: addRows, onClose: () => setModal(null),
        initialAccount: isAllAccounts ? accounts[0] || '' : filterAccount
    };

    return (
        <div className="flex flex-col h-full bg-white">
            {(modal === 'buy' || modal === 'sell') && <BuySellModal type={modal} {...modalProps} />}
            {modal === 'transfer' && <CashTransferModal {...modalProps} />}
            {modal === 'dividend' && <DividendModal {...modalProps} />}
            {modal === 'interest' && <InterestModal {...modalProps} />}

            <div className="flex items-center flex-wrap gap-1.5 p-2 border-b border-gray-200 bg-gray-50 shrink-0">
                {MODALS.map(({ key, label, icon, style }) => (
                    <button key={key} onClick={() => setModal(key)} className={`flex items-center gap-1 px-3 py-1 bg-white border rounded text-sm font-medium ${style}`}>
                        <i className={`ph ${icon}`}></i> {label}
                    </button>
                ))}
                <button onClick={addBlankRow} className="flex items-center gap-1 px-2 py-1.5 bg-white border rounded hover:bg-gray-100 text-xs text-gray-500" title="Add blank row">
                    <i className="ph ph-plus"></i>
                </button>
                {statusMsg && <span className="text-xs text-gray-500 ml-2"><i className="ph ph-cloud-check"></i> {statusMsg}</span>}
                <button onClick={onOpenSaxoImport} className="sm:ml-auto flex items-center gap-1 px-3 py-1 bg-blue-600 hover:bg-blue-700 rounded text-sm font-medium text-white">
                    <i className="ph ph-download-simple"></i> Saxo-import
                </button>
            </div>

            <div className="flex-1 overflow-auto custom-scrollbar">
                <table className="min-w-full text-xs text-left border-collapse">
                    <thead className="bg-gray-50 sticky top-0 z-10 shadow-sm">
                        <tr>
                            <th className="p-2 border-b border-gray-100 sticky left-0 bg-gray-50 z-20 w-8"></th>
                            {columns.map(c => (
                                <th key={c} className="p-2 border-b border-gray-100 font-semibold text-gray-600">
                                    {c} {accountCurrency && ['Commission', 'Withheld Tax'].includes(c) && <span className="ml-1 text-[10px] text-gray-400">({accountCurrency})</span>}
                                </th>
                            ))}
                            <th className="p-2 border-b border-gray-100 font-semibold text-gray-600 text-right">Delta</th>
                            <th className="p-2 border-b border-gray-100 font-semibold text-gray-600 text-right">Balance</th>
                        </tr>
                        <tr className="bg-gray-50">
                            <th className="p-1 border-b border-gray-100 sticky left-0 bg-gray-50 z-20">
                                {Object.values(filters).some(Boolean) && (
                                    <button onClick={() => setFilters({})} className="text-gray-400 hover:text-red-500" title="Clear All Filters">
                                        <i className="ph ph-x-circle"></i>
                                    </button>
                                )}
                            </th>
                            {columns.map(c => (
                                <th key={c} className="p-1 border-b border-gray-100">
                                    <input
                                        className="w-full text-[10px] p-1 border border-gray-200 rounded bg-white focus:border-blue-300 outline-none"
                                        placeholder="Filter..."
                                        aria-label={`Filter ${c}`}
                                        value={filters[c] || ''}
                                        onChange={e => setFilters(prev => ({ ...prev, [c]: e.target.value }))}
                                    />
                                </th>
                            ))}
                            <th className="p-1 border-b border-gray-100"></th>
                            <th className="p-1 border-b border-gray-100"></th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                        {visible.slice(0, limit).map(entry => (
                            <EditorRow key={entry.row._id} entry={entry} showAccount={isAllAccounts} onUpdate={updateRow} onDelete={deleteRow} />
                        ))}
                    </tbody>
                </table>
                <div ref={endRef} className="h-px" />
            </div>
        </div>
    );
};

export default EditorView;
