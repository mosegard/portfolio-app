import { useEffect, useRef, useState } from 'react';
import ModalPortal from './ModalPortal';
import FlatpickrDate from './FlatpickrDate';
import { CURRENCY_OPTIONS, createRowId, parseDanishNumber, todayDanish } from '../utils';

const inputCls = 'w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:border-blue-400 focus:ring-1 focus:ring-blue-100 outline-none';
const selectCls = 'w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:border-blue-400 outline-none bg-white';

// Written out in full, because Tailwind only generates classes it can find in the source.
const THEMES = {
    green: { icon: 'text-green-500', button: 'bg-green-600 hover:bg-green-700' },
    red: { icon: 'text-red-500', button: 'bg-red-600 hover:bg-red-700' },
    blue: { icon: 'text-blue-500', button: 'bg-blue-600 hover:bg-blue-700' },
    yellow: { icon: 'text-yellow-500', button: 'bg-yellow-600 hover:bg-yellow-700' },
    emerald: { icon: 'text-emerald-500', button: 'bg-emerald-600 hover:bg-emerald-700' }
};

const createRow = (fields) => ({
    _id: createRowId(),
    _createdAt: Date.now(),
    'Price': 1, 'FxRate': 1, 'Commission': 0, 'Withheld Tax': 0,
    ...fields
});

const useForm = (initial) => {
    const [form, setForm] = useState(initial);
    return [form, (key, value) => setForm(prev => ({ ...prev, [key]: value }))];
};

// ─── SHARED FIELDS ──────────────────────────────────────────────────
const Field = ({ label, children }) => (
    <div className="space-y-1">
        <label className="text-xs font-medium text-gray-600">{label}</label>
        {children}
    </div>
);

const AmountInput = ({ value, onChange, ...props }) => (
    <input className={inputCls} inputMode="decimal" value={value} onChange={e => onChange(e.target.value)} {...props} />
);

const Select = ({ value, onChange, options }) => (
    <select className={selectCls} value={value} onChange={e => onChange(e.target.value)}>
        {options.map(o => <option key={o} value={o}>{o}</option>)}
    </select>
);

const DateAndAccount = ({ form, set, accounts }) => (
    <div className="grid grid-cols-2 gap-3">
        <Field label="Date"><FlatpickrDate value={form.date} onChange={v => set('date', v)} /></Field>
        <Field label="Account"><Select value={form.account} onChange={v => set('account', v)} options={accounts} /></Field>
    </div>
);

const FormModal = ({ title, icon, theme, submitLabel, onSubmit, onClose, children }) => {
    const handleSubmit = (e) => {
        e.preventDefault();
        onSubmit();
        onClose();
    };
    return (
        <ModalPortal onBackdropClick={onClose}>
            <form onSubmit={handleSubmit} onClick={e => e.stopPropagation()} className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-md space-y-4">
                <h2 className="text-lg font-bold text-gray-800 flex items-center gap-2">
                    <i className={`ph ${icon} ${THEMES[theme].icon}`}></i> {title}
                </h2>
                {children}
                <div className="flex gap-2 pt-2">
                    <button type="submit" className={`flex-1 py-2 rounded-lg text-white font-medium ${THEMES[theme].button}`}>{submitLabel}</button>
                    <button type="button" onClick={onClose} className="px-4 py-2 text-gray-500 hover:text-gray-700">Cancel</button>
                </div>
            </form>
        </ModalPortal>
    );
};

const TickerCombobox = ({ value, onChange, tickers = [] }) => {
    const [open, setOpen] = useState(false);
    const wrapperRef = useRef(null);
    const filtered = tickers.filter(t => t.toLowerCase().includes(value.toLowerCase()));

    useEffect(() => {
        const handleClick = (e) => {
            if (!wrapperRef.current?.contains(e.target)) setOpen(false);
        };
        document.addEventListener('mousedown', handleClick);
        return () => document.removeEventListener('mousedown', handleClick);
    }, []);

    return (
        <div ref={wrapperRef} className="relative">
            <div className="flex">
                <input
                    className={`${inputCls} rounded-r-none border-r-0`}
                    value={value}
                    onChange={e => { onChange(e.target.value); setOpen(true); }}
                    onFocus={() => setOpen(true)}
                    placeholder="e.g. AAPL"
                    required
                />
                <button
                    type="button"
                    className="px-2 border border-gray-200 rounded-r-lg bg-gray-50 hover:bg-gray-100 text-gray-500"
                    onClick={() => setOpen(prev => !prev)}
                    tabIndex={-1}
                >
                    <i className={`ph ph-caret-${open ? 'up' : 'down'} text-sm`}></i>
                </button>
            </div>
            {open && filtered.length > 0 && (
                <div className="absolute z-50 mt-1 w-full bg-white border border-gray-200 rounded-lg shadow-lg max-h-40 overflow-auto">
                    {filtered.map(t => (
                        <button
                            key={t}
                            type="button"
                            className="w-full text-left px-3 py-1.5 text-sm hover:bg-blue-50 focus:bg-blue-50"
                            onMouseDown={() => { onChange(t); setOpen(false); }}
                        >
                            {t}
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
};

// ─── MODALS ─────────────────────────────────────────────────────────
export const BuySellModal = ({ type, onClose, onSubmit, accounts, accountCurrencies, tickers, initialAccount }) => {
    const isSell = type === 'sell';
    const [form, set] = useForm({
        date: todayDanish(), account: initialAccount, assetType: 'Stock', ticker: '',
        qty: '', price: '', currency: accountCurrencies[initialAccount] || 'DKK', fxRate: '1', commission: ''
    });

    const submit = () => {
        const ticker = form.ticker.toUpperCase().trim();
        const qty = Math.abs(parseDanishNumber(form.qty));
        onSubmit([createRow({
            'Date': form.date,
            'Type': form.assetType,
            'Ticker': ticker,
            'Qty': isSell ? -qty : qty,
            'Price': parseDanishNumber(form.price),
            'FxRate': parseDanishNumber(form.fxRate) || 1,
            'Commission': parseDanishNumber(form.commission),
            'Currency': form.currency,
            'Account': form.account,
            'Note': `${isSell ? 'Sell' : 'Buy'} ${ticker}`
        })]);
    };

    return (
        <FormModal title={`${isSell ? 'Sell' : 'Buy'} Stock/ETF`} icon={isSell ? 'ph-arrow-down-right' : 'ph-arrow-up-right'} theme={isSell ? 'red' : 'green'} submitLabel={isSell ? 'Sell' : 'Buy'} onSubmit={submit} onClose={onClose}>
            <DateAndAccount form={form} set={set} accounts={accounts} />
            <div className="grid grid-cols-2 gap-3">
                <Field label="Asset Type"><Select value={form.assetType} onChange={v => set('assetType', v)} options={['Stock', 'ETF']} /></Field>
                <Field label="Ticker"><TickerCombobox value={form.ticker} onChange={v => set('ticker', v)} tickers={tickers} /></Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
                <Field label="Quantity"><AmountInput value={form.qty} onChange={v => set('qty', v)} placeholder="0" required /></Field>
                <Field label="Price per unit"><AmountInput value={form.price} onChange={v => set('price', v)} placeholder="0,00" required /></Field>
            </div>
            <div className="grid grid-cols-3 gap-3">
                <Field label="Currency"><Select value={form.currency} onChange={v => set('currency', v)} options={CURRENCY_OPTIONS} /></Field>
                <Field label="FX Rate"><AmountInput value={form.fxRate} onChange={v => set('fxRate', v)} /></Field>
                <Field label="Commission"><AmountInput value={form.commission} onChange={v => set('commission', v)} placeholder="0" /></Field>
            </div>
        </FormModal>
    );
};

/** DKK per unit of foreign currency implied by an exchange, or null if neither side is DKK. */
const impliedRate = (from, to) => {
    if (from.currency === to.currency || !from.amount || !to.amount) return null;
    if (from.currency === 'DKK') return from.amount / to.amount;
    if (to.currency === 'DKK') return to.amount / from.amount;
    return null;
};

export const CashTransferModal = ({ onClose, onSubmit, accounts, accountCurrencies, initialAccount }) => {
    const [form, set] = useForm({
        date: todayDanish(), fromAccount: initialAccount, toAccount: '',
        toExternal: false, fromAmount: '', toAmount: ''
    });

    const currencyOf = (account) => accountCurrencies[account] || 'DKK';
    const targets = accounts.filter(a => a !== form.fromAccount);
    const toAccount = targets.includes(form.toAccount) ? form.toAccount : targets[0] || '';
    const from = { currency: currencyOf(form.fromAccount), amount: Math.abs(parseDanishNumber(form.fromAmount)) };
    const toCurrency = toAccount ? currencyOf(toAccount) : from.currency;
    const sameCurrency = from.currency === toCurrency;
    const to = { currency: toCurrency, amount: sameCurrency ? from.amount : Math.abs(parseDanishNumber(form.toAmount)) };
    const rate = form.toExternal ? null : impliedRate(from, to);

    const submit = () => {
        const cashRow = (account, { currency }, qty, note) => createRow({
            'Date': form.date, 'Type': 'Cash', 'Ticker': currency, 'Qty': qty, 'Currency': currency,
            'FxRate': currency === 'DKK' ? 1 : rate || 1, 'Account': account, 'Note': note
        });
        const isInternal = !form.toExternal && toAccount;
        const rows = [cashRow(form.fromAccount, from, -from.amount, isInternal ? `Transfer to ${toAccount}` : 'Transfer out (external)')];
        if (isInternal) rows.push(cashRow(toAccount, to, to.amount, `Transfer from ${form.fromAccount}`));
        onSubmit(rows);
    };

    return (
        <FormModal title="Cash Transfer" icon="ph-arrows-left-right" theme="blue" submitLabel="Transfer" onSubmit={submit} onClose={onClose}>
            <Field label="Date"><FlatpickrDate value={form.date} onChange={v => set('date', v)} /></Field>
            <div className="grid grid-cols-2 gap-3">
                <Field label="From Account"><Select value={form.fromAccount} onChange={v => set('fromAccount', v)} options={accounts} /></Field>
                <Field label={`Amount (${from.currency})`}><AmountInput value={form.fromAmount} onChange={v => set('fromAmount', v)} placeholder="0,00" required /></Field>
            </div>
            <label className="flex items-center gap-2 text-sm text-gray-600 cursor-pointer">
                <input type="checkbox" className="accent-blue-600" checked={form.toExternal} onChange={e => set('toExternal', e.target.checked)} />
                Transfer to external (withdrawal)
            </label>
            {!form.toExternal && (
                <div className="grid grid-cols-2 gap-3">
                    <Field label="To Account"><Select value={toAccount} onChange={v => set('toAccount', v)} options={targets} /></Field>
                    {!sameCurrency && (
                        <Field label={`Amount received (${toCurrency})`}><AmountInput value={form.toAmount} onChange={v => set('toAmount', v)} placeholder="0,00" required /></Field>
                    )}
                </div>
            )}
            {rate && (
                <div className="flex items-center gap-2 px-3 py-2 bg-blue-50 rounded-lg text-sm text-blue-700">
                    <i className="ph ph-arrows-left-right"></i>
                    <span>Implied rate: <span className="font-mono font-medium">{rate.toFixed(4)}</span> DKK per 1 {from.currency === 'DKK' ? toCurrency : from.currency}</span>
                </div>
            )}
        </FormModal>
    );
};

export const DividendModal = ({ onClose, onSubmit, accounts, accountCurrencies, tickers, initialAccount }) => {
    const [form, set] = useForm({
        date: todayDanish(), account: initialAccount, ticker: '',
        amount: '', currency: accountCurrencies[initialAccount] || 'DKK', fxRate: '1', withheldTax: ''
    });

    const submit = () => {
        const ticker = form.ticker.toUpperCase().trim();
        onSubmit([createRow({
            'Date': form.date,
            'Type': 'Dividend',
            'Ticker': ticker,
            'Qty': parseDanishNumber(form.amount),
            'FxRate': parseDanishNumber(form.fxRate) || 1,
            'Withheld Tax': parseDanishNumber(form.withheldTax),
            'Currency': form.currency,
            'Account': form.account,
            'Note': `Dividend ${ticker}`
        })]);
    };

    return (
        <FormModal title="Dividend" icon="ph-coins" theme="yellow" submitLabel="Add Dividend" onSubmit={submit} onClose={onClose}>
            <DateAndAccount form={form} set={set} accounts={accounts} />
            <Field label="Ticker"><TickerCombobox value={form.ticker} onChange={v => set('ticker', v)} tickers={tickers} /></Field>
            <div className="grid grid-cols-2 gap-3">
                <Field label="Total Dividend Amount"><AmountInput value={form.amount} onChange={v => set('amount', v)} placeholder="0,00" required /></Field>
                <Field label="Withheld Tax"><AmountInput value={form.withheldTax} onChange={v => set('withheldTax', v)} placeholder="0" /></Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
                <Field label="Currency"><Select value={form.currency} onChange={v => set('currency', v)} options={CURRENCY_OPTIONS} /></Field>
                <Field label="FX Rate"><AmountInput value={form.fxRate} onChange={v => set('fxRate', v)} /></Field>
            </div>
        </FormModal>
    );
};

export const InterestModal = ({ onClose, onSubmit, accounts, accountCurrencies, initialAccount }) => {
    const [form, set] = useForm({ date: todayDanish(), account: initialAccount, amount: '' });
    const currency = accountCurrencies[form.account] || 'DKK';

    const submit = () => onSubmit([createRow({
        'Date': form.date, 'Type': 'Cash', 'Ticker': currency, 'Qty': parseDanishNumber(form.amount),
        'Currency': currency, 'Account': form.account, 'Note': 'Interest'
    })]);

    return (
        <FormModal title="Interest" icon="ph-percent" theme="emerald" submitLabel="Add Interest" onSubmit={submit} onClose={onClose}>
            <DateAndAccount form={form} set={set} accounts={accounts} />
            <Field label={`Amount (${currency})`}><AmountInput value={form.amount} onChange={v => set('amount', v)} placeholder="0,00" required /></Field>
        </FormModal>
    );
};
