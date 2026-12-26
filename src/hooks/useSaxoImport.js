import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { readSaxoFile, SaxoFormatError } from '../saxo/parseSaxoExport';
import { applyImport, buildImportPlan, replaceWithSaxo } from '../saxo/importPlan';
import { fetchSplits } from '../yahoo';
import usePersistentState from './usePersistentState';

/**
 * State for one import: the parsed file, the user's corrections and the resulting plan.
 * Lives in App, so it survives switching to another view and back.
 */
export default function useSaxoImport({ rows, setRows, accountCurrencies, askAccount }) {
    // Remembered between imports
    const [memory, setMemory] = usePersistentState('saxo_import', {
        accountDefaults: {}, tickerMap: {}, ignoredIds: [], excludedKinds: []
    });
    const [file, setFile] = useState(null); // { name, entries }
    const [error, setError] = useState('');
    const [overrides, setOverrides] = useState({});
    const [choices, setChoices] = useState({}); // { [entryId]: boolean }, where the user differs from the default
    const [fromDate, setFromDate] = useState('');
    const [splits, setSplits] = useState({});
    const [result, setResult] = useState(null); // { added, linked, ids }

    const plan = useMemo(() => file && buildImportPlan({
        entries: file.entries, rows, accountCurrencies, askAccount, overrides, splits,
        accountDefaults: memory.accountDefaults,
        tickerMap: memory.tickerMap,
        ignoredIds: memory.ignoredIds
    }), [file, rows, accountCurrencies, askAccount, overrides, splits, memory]);

    // New trades must be adjusted for later splits. Each ticker is looked up once, from its first new trade.
    const awaitingSplits = useMemo(() => plan?.items.filter(i =>
        i.entry.kind === 'trade' && ['new', 'maybe'].includes(i.status) && i.ticker && splits[i.ticker] === undefined
    ) || [], [plan, splits]);
    const requestedSplits = useRef(new Set());
    useEffect(() => {
        awaitingSplits.forEach(async ({ entry, ticker }) => {
            if (requestedSplits.current.has(ticker)) return;
            requestedSplits.current.add(ticker);
            const found = await fetchSplits(ticker, entry.date).catch(e => {
                console.warn(`Could not fetch splits for ${ticker}:`, e.message);
                return null;
            });
            setSplits(prev => ({ ...prev, [ticker]: found }));
        });
    }, [awaitingSplits]);

    const isIncluded = useCallback((item) =>
        !memory.excludedKinds.includes(item.entry.kind) && (!fromDate || item.entry.date >= fromDate),
    [memory.excludedKinds, fromDate]);

    const isSelected = useCallback((item) =>
        item.status === 'new' && !item.blocked && isIncluded(item) && (choices[item.entry.id] ?? true),
    [choices, isIncluded]);

    const openFile = async (selected) => {
        if (!selected) return;
        setError('');
        setResult(null);
        try {
            const entries = await readSaxoFile(selected);
            setFile({ name: selected.name, entries });
            setOverrides({});
            setChoices({});
        } catch (e) {
            if (!(e instanceof SaxoFormatError)) console.error(e);
            setError(e instanceof SaxoFormatError ? e.message : 'Noget gik galt under læsning af filen.');
        }
    };

    const importSelected = () => {
        const ids = new Set(plan.items.filter(isSelected).map(i => i.entry.id));
        const next = applyImport(rows, plan, ids);
        setRows(next.rows);
        setResult({ added: next.added, linked: next.linked, ids });
        setChoices({});
    };

    const undoImport = () => {
        setRows(prev => prev.filter(r => !result.ids.has(r.ImportId)));
        setResult(null);
    };

    const updateMemory = (key, update) => setMemory(prev => ({ ...prev, [key]: update(prev[key]) }));

    return {
        file, error, plan, result, fromDate, setFromDate,
        isPreparing: awaitingSplits.length > 0,
        excludedKinds: memory.excludedKinds,
        isIncluded, isSelected, openFile, importSelected, undoImport,
        close: () => { setFile(null); setResult(null); setError(''); },
        correctRow: (item) => setRows(prev => replaceWithSaxo(prev, item)),
        override: (id, changes) => setOverrides(prev => ({ ...prev, [id]: { ...prev[id], ...changes } })),
        choose: (ids, value) => setChoices(prev => ({ ...prev, ...Object.fromEntries(ids.map(id => [id, value])) })),
        setTicker: (symbol, ticker) => updateMemory('tickerMap', map => ({ ...map, [symbol]: ticker })),
        setAccountDefault: (key, account) => updateMemory('accountDefaults', d => ({ ...d, [key]: account })),
        toggleKind: (kind) => updateMemory('excludedKinds', k => (k.includes(kind) ? k.filter(x => x !== kind) : [...k, kind])),
        ignore: (id) => updateMemory('ignoredIds', ids => [...ids, id]),
        restore: (id) => updateMemory('ignoredIds', ids => ids.filter(x => x !== id))
    };
}
