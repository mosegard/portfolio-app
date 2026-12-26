import { useState } from 'react';
import { ISSUES, KIND_LABELS } from '../../saxo/importPlan';
import { formatDanishNumber, formatNumber2, parseDanishNumber } from '../../utils';

const KIND_STYLES = {
    trade: 'bg-blue-50 text-blue-700',
    corporate: 'bg-purple-50 text-purple-700',
    dividend: 'bg-yellow-50 text-yellow-700',
    interest: 'bg-emerald-50 text-emerald-700',
    askTax: 'bg-rose-50 text-rose-700'
};

const formatDate = (iso) => iso.split('-').reverse().join('/');

const describeAppRow = (row) =>
    `${row['Date']} · ${row['Ticker']} · ${row['Type']} · ${formatDanishNumber(row['Qty'], 4)} × ${formatDanishNumber(row['Price'], 4)} ${row['Currency']} · ${row['Account']}`;

/** Text input that reports its value on blur or Enter, not on every keystroke. */
const CommitInput = ({ value, onCommit, className = '', ...props }) => {
    const [draft, setDraft] = useState(null);
    const commit = () => {
        if (draft !== null && draft.trim() !== value) onCommit(draft.trim());
        setDraft(null);
    };
    return (
        <input
            {...props}
            className={`border border-gray-200 rounded px-2 py-1 bg-white focus:border-blue-400 outline-none ${className}`}
            value={draft ?? value}
            onChange={e => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={e => { if (e.key === 'Enter') e.target.blur(); }}
        />
    );
};

const Section = ({ icon, color, title, hint, open = false, children }) => (
    <details className="card !p-0 group" open={open}>
        <summary className="flex items-center gap-2 px-4 py-3 cursor-pointer select-none list-none">
            <i className={`ph ${icon} ${color} text-lg`}></i>
            <span className="font-bold text-sm text-gray-800">{title}</span>
            <span className="text-xs text-gray-500 hidden sm:inline">{hint}</span>
            <i className="ph ph-caret-down text-gray-400 ml-auto transition-transform group-open:rotate-180"></i>
        </summary>
        <div className="border-t border-gray-100 overflow-x-auto">{children}</div>
    </details>
);

const HowTo = () => (
    <ol className="text-sm text-gray-600 list-decimal list-inside space-y-1.5 text-left">
        <li>Åbn <strong>Portefølje</strong> hos Saxo på en computer, og vælg <strong>Alle konti</strong>.</li>
        <li>Gå til <strong>Transaktioner</strong>, og vælg en periode, der dækker siden sidste import. Overlap gør ikke noget.</li>
        <li>Klik <strong>Eksportér</strong>, og vælg <strong>Excel</strong>. Platformen skal være på dansk.</li>
    </ol>
);

const FileDrop = ({ onFile, error }) => {
    const [dragging, setDragging] = useState(false);
    return (
        <div className="max-w-2xl mx-auto p-6 md:p-8 space-y-4">
            <label
                className={`card flex flex-col items-center gap-3 py-12 border-2 border-dashed cursor-pointer transition-colors ${dragging ? 'border-blue-400 bg-blue-50' : 'border-gray-200 hover:border-blue-300'}`}
                onDragOver={e => { e.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={e => { e.preventDefault(); setDragging(false); onFile(e.dataTransfer.files[0]); }}
            >
                <i className="ph ph-file-xls text-4xl text-blue-600"></i>
                <span className="font-bold text-gray-800">Træk Saxo-filen hertil, eller klik for at vælge</span>
                <span className="text-xs text-gray-500 text-center">Du ser alle ændringer, før noget bliver gemt. Filen forlader ikke din browser.</span>
                <input type="file" accept=".xlsx" className="hidden" onChange={e => { onFile(e.target.files[0]); e.target.value = ''; }} />
            </label>
            {error && <div className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-3">{error}</div>}
            <div className="card space-y-3">
                <h3 className="font-bold text-sm text-gray-800">Sådan henter du filen</h3>
                <HowTo />
            </div>
        </div>
    );
};

const NewItemRow = ({ item, saxo, accounts }) => {
    const { entry, row, issues } = item;
    const selected = saxo.isSelected(item);
    const needsQty = issues.includes('qty') || issues.includes('split');
    const isTrade = ['trade', 'corporate'].includes(entry.kind);
    const isShare = isTrade || entry.kind === 'dividend';
    const cost = row?.['Commission'] || row?.['Withheld Tax'];

    return (
        <tr className={`border-t border-gray-50 ${selected ? '' : 'bg-gray-50/60 text-gray-400'}`}>
            <td className="p-2 text-center">
                <input type="checkbox" className="accent-blue-600" aria-label={`Importér ${entry.event}`} checked={selected} disabled={item.blocked}
                    onChange={e => saxo.choose([entry.id], e.target.checked)} />
            </td>
            <td className="p-2 font-mono whitespace-nowrap">{formatDate(entry.date)}</td>
            <td className="p-2">
                <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold whitespace-nowrap ${KIND_STYLES[entry.kind] || 'bg-gray-100 text-gray-600'}`}>{KIND_LABELS[entry.kind]}</span>
                <span className="ml-2 whitespace-nowrap">{entry.event}</span>
                {issues.map(key => (
                    <div key={key} className={`mt-1 text-[11px] ${ISSUES[key].blocking ? 'text-red-600' : 'text-orange-600'}`}>
                        <i className="ph ph-warning"></i> {ISSUES[key].text}
                    </div>
                ))}
            </td>
            <td className="p-2">
                {isShare && <CommitInput className="w-28 font-medium" aria-label="Ticker" title={entry.name} value={item.ticker} onCommit={v => saxo.setTicker(entry.symbol, v)} />}
                {entry.kind === 'transfer' && row && (
                    <CommitInput className="w-36" aria-label="Note" title="Skriv fx &quot;Skat 2026&quot; på en skattebetaling, så den tæller med i skatterapporten" value={row['Note']} onCommit={v => saxo.override(entry.id, { note: v })} />
                )}
            </td>
            <td className="p-2 text-right font-mono whitespace-nowrap">
                {needsQty
                    ? <CommitInput className="w-20 text-right" aria-label="Antal" inputMode="decimal" value="" placeholder="Antal" onCommit={v => saxo.override(entry.id, { qty: parseDanishNumber(v) })} />
                    : row && (isTrade ? formatDanishNumber(row['Qty'], 4) : `${formatNumber2(row['Qty'])} ${row['Currency']}`)}
            </td>
            <td className="p-2 text-right font-mono whitespace-nowrap">{row && isTrade && `${formatDanishNumber(row['Price'], 4)} ${row['Currency']}`}</td>
            <td className="p-2 text-right font-mono whitespace-nowrap">{cost ? formatNumber2(cost) : ''}</td>
            <td className={`p-2 text-right font-mono whitespace-nowrap ${entry.amount >= 0 ? 'text-green-600' : 'text-red-600'}`}>{formatNumber2(entry.amount)}</td>
            <td className="p-2">
                <select aria-label="Konto" className={`border rounded px-1.5 py-1 bg-white max-w-40 ${issues.includes('checkAccount') || issues.includes('account') ? 'border-orange-300' : 'border-gray-200'}`}
                    value={item.account} onChange={e => saxo.override(entry.id, { account: e.target.value })}>
                    {!item.account && <option value="">Vælg konto</option>}
                    {accounts.map(a => <option key={a} value={a}>{a}</option>)}
                </select>
            </td>
            <td className="p-2 text-center">
                <button onClick={() => saxo.ignore(entry.id)} className="text-gray-300 hover:text-red-500" title="Ignorér denne, også ved næste import" aria-label="Ignorér"><i className="ph ph-eye-slash"></i></button>
            </td>
        </tr>
    );
};

const NewItemsTable = ({ items, saxo, accounts }) => {
    const selectable = items.filter(i => !i.blocked);
    const allSelected = selectable.length > 0 && selectable.every(saxo.isSelected);
    return (
        <table className="w-full text-xs text-left">
            <thead className="bg-gray-50 text-gray-500">
                <tr>
                    <th className="p-2 text-center">
                        <input type="checkbox" className="accent-blue-600" aria-label="Vælg alle" checked={allSelected} onChange={e => saxo.choose(selectable.map(i => i.entry.id), e.target.checked)} />
                    </th>
                    <th className="p-2">Dato</th>
                    <th className="p-2">Hændelse</th>
                    <th className="p-2">Ticker/note</th>
                    <th className="p-2 text-right">Antal/beløb</th>
                    <th className="p-2 text-right">Kurs</th>
                    <th className="p-2 text-right" title="I kontoens valuta">Kurtage/skat</th>
                    <th className="p-2 text-right">Bogført DKK</th>
                    <th className="p-2">Konto</th>
                    <th className="p-2"></th>
                </tr>
            </thead>
            <tbody>
                {[...items].reverse().map(item => <NewItemRow key={item.entry.id} item={item} saxo={saxo} accounts={accounts} />)}
            </tbody>
        </table>
    );
};

const LookalikeRow = ({ item, saxo }) => (
    <div className="flex flex-col md:flex-row md:items-center gap-2 px-4 py-3 border-t border-gray-50 first:border-0 text-xs">
        <div className="flex-1 space-y-1">
            <div><span className="inline-block w-12 font-bold text-gray-500">Saxo</span> {formatDate(item.entry.date)} · {item.ticker} · {item.entry.event} · {formatNumber2(item.entry.amount)} kr.</div>
            <div><span className="inline-block w-12 font-bold text-gray-500">Appen</span> {describeAppRow(item.match)}</div>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
            {item.row && <button onClick={() => saxo.correctRow(item)} className="px-3 py-1.5 rounded bg-blue-600 hover:bg-blue-700 text-white font-medium">Ret til Saxos tal</button>}
            <button onClick={() => saxo.override(item.entry.id, { linkTo: item.match._id })} className="px-3 py-1.5 rounded border border-gray-200 hover:bg-gray-50 font-medium">Behold mine tal</button>
            <button onClick={() => saxo.override(item.entry.id, { isNew: true })} className="px-3 py-1.5 rounded border border-blue-200 text-blue-700 hover:bg-blue-50 font-medium">Tilføj som ny</button>
        </div>
    </div>
);

const AccountDefaults = ({ defaults, accounts, onChange }) => (
    <div className="p-4 grid grid-cols-2 lg:grid-cols-4 gap-3 min-w-0">
        <datalist id="saxo-accounts">{accounts.map(a => <option key={a} value={a} />)}</datalist>
        {Object.entries(defaults).map(([key, account]) => (
            <label key={key} className="text-xs text-gray-500 space-y-1">
                <span className="block font-medium">{key === 'ASK' ? 'Aktiesparekonto' : `Konto i ${key}`}</span>
                <CommitInput className="w-full text-gray-800" list="saxo-accounts" value={account} onCommit={v => onChange(key, v)} />
            </label>
        ))}
    </div>
);

const SaxoImportView = ({ saxo, accounts, disabled, onOpenSplitTool }) => {
    const { file, plan, result, error } = saxo;
    if (!file) return <FileDrop onFile={saxo.openFile} error={error} />;

    const byStatus = (status) => plan.items.filter(i => i.status === status);
    const fresh = byStatus('new').filter(saxo.isIncluded);
    const lookalikes = byStatus('maybe').filter(saxo.isIncluded);
    const known = byStatus('exists');
    const ignored = byStatus('ignored');
    const selectedCount = fresh.filter(saxo.isSelected).length;
    const blockedCount = fresh.filter(i => i.blocked).length;
    const unlinkedCount = known.filter(i => !i.match.ImportId).length;
    const allAccounts = [...new Set([...accounts, ...Object.values(plan.defaults).filter(Boolean)])];
    const kinds = Object.keys(KIND_LABELS).filter(k => byStatus('new').some(i => i.entry.kind === k));
    const isUpToDate = fresh.length === 0 && lookalikes.length === 0;

    return (
        <div className="p-4 md:p-8 space-y-4 max-w-7xl mx-auto pb-24">
            <div className="card flex flex-wrap items-center gap-x-6 gap-y-3">
                <div className="min-w-0">
                    <div className="font-bold text-sm text-gray-800 truncate">{file.name}</div>
                    <div className="text-xs text-gray-500">{formatDate(file.entries[0]?.date ?? '')} – {formatDate(file.entries.at(-1)?.date ?? '')}</div>
                </div>
                <div className="flex gap-6 text-center">
                    {[['Nye', fresh.length, 'text-blue-600'], ['Skal tjekkes', lookalikes.length + blockedCount, 'text-orange-600'], ['Findes allerede', known.length, 'text-emerald-600']].map(([label, count, color]) => (
                        <div key={label}>
                            <div className={`text-xl font-bold tabular-nums ${count ? color : 'text-gray-300'}`}>{count}</div>
                            <div className="text-[11px] text-gray-500">{label}</div>
                        </div>
                    ))}
                </div>
                <button onClick={saxo.close} className="ml-auto px-3 py-1.5 text-sm border border-gray-200 rounded-lg text-gray-600 hover:bg-gray-50">Vælg en anden fil</button>
            </div>

            {result && (
                <div className="flex items-center gap-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-4 py-3 text-sm" role="status">
                    <i className="ph ph-check-circle text-xl"></i>
                    <span>{result.added} transaktioner tilføjet{result.linked > 0 && `, og ${result.linked} eksisterende er koblet til Saxo`}.</span>
                    {result.added > 0 && <button onClick={saxo.undoImport} className="ml-auto px-3 py-1 rounded border border-emerald-300 hover:bg-emerald-100 font-medium">Fortryd</button>}
                </div>
            )}

            {isUpToDate && !result && (
                <div className="card text-sm text-gray-600 flex items-center gap-2"><i className="ph ph-check-circle text-emerald-600 text-xl"></i> Appen har alle transaktioner fra filen.</div>
            )}

            {plan.unadjustedSplits.map(({ ticker, date }) => (
                <div key={ticker + date} className="flex items-center gap-3 bg-orange-50 border border-orange-200 text-orange-900 rounded-xl px-4 py-3 text-sm">
                    <i className="ph ph-arrows-split text-xl"></i>
                    <span><strong>{ticker}</strong> blev splittet {formatDate(date)}, men dine tidligere handler er ikke justeret.</span>
                    <button onClick={onOpenSplitTool} className="ml-auto px-3 py-1 rounded border border-orange-300 hover:bg-orange-100 font-medium whitespace-nowrap">Åbn Split-værktøj</button>
                </div>
            ))}

            {lookalikes.length > 0 && (
                <Section icon="ph-question" color="text-orange-500" title={`Måske de samme (${lookalikes.length})`} hint="Ligner noget i appen, men beløb eller ticker er forskellig" open>
                    {lookalikes.map(item => <LookalikeRow key={item.entry.id} item={item} saxo={saxo} />)}
                </Section>
            )}

            {(kinds.length > 0 || fresh.length > 0) && (
                <>
                    <Section icon="ph-wallet" color="text-gray-500" title="Konti" hint="Saxo oplyser ikke kontoen. Den udledes af valuta og beholdning, med disse som standard" open={accounts.length === 0}>
                        <AccountDefaults defaults={plan.defaults} accounts={allAccounts} onChange={saxo.setAccountDefault} />
                    </Section>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="text-gray-500">Medtag:</span>
                        {kinds.map(kind => {
                            const on = !saxo.excludedKinds.includes(kind);
                            return (
                                <button key={kind} aria-pressed={on} onClick={() => saxo.toggleKind(kind)}
                                    className={`px-2.5 py-1 rounded-full border font-medium ${on ? 'bg-blue-50 border-blue-200 text-blue-700' : 'bg-white border-gray-200 text-gray-400 line-through'}`}>
                                    {KIND_LABELS[kind]} ({byStatus('new').filter(i => i.entry.kind === kind).length})
                                </button>
                            );
                        })}
                        <label className="flex items-center gap-2 text-gray-500 sm:ml-auto">Fra dato
                            <input type="date" className="border border-gray-200 rounded px-2 py-1 bg-white text-gray-800" value={saxo.fromDate} onChange={e => saxo.setFromDate(e.target.value)} />
                        </label>
                    </div>

                    {fresh.some(i => i.entry.kind === 'transfer') && (
                        <p className="text-xs text-gray-500"><i className="ph ph-info"></i> Er en udbetaling en skattebetaling? Skriv fx <strong>Skat 2026</strong> i noten, så tæller den med i skatterapporten.</p>
                    )}

                    {fresh.length > 0 && (
                        <div className="card !p-0 overflow-x-auto"><NewItemsTable items={fresh} saxo={saxo} accounts={allAccounts} /></div>
                    )}
                </>
            )}

            {plan.onlyInApp.length > 0 && (
                <Section icon="ph-magnifying-glass" color="text-gray-500" title={`Kun i appen (${plan.onlyInApp.length})`} hint="Handler og udbytter i perioden, som Saxo ikke har. Tjek for tastefejl og dubletter">
                    <ul className="text-xs divide-y divide-gray-50">
                        {plan.onlyInApp.map(row => <li key={row._id} className="px-4 py-2">{describeAppRow(row)}</li>)}
                    </ul>
                </Section>
            )}

            {ignored.length > 0 && (
                <Section icon="ph-eye-slash" color="text-gray-400" title={`Ignoreret (${ignored.length})`} hint="Springes over ved hver import">
                    <ul className="text-xs divide-y divide-gray-50">
                        {ignored.map(({ entry, ticker }) => (
                            <li key={entry.id} className="px-4 py-2 flex items-center gap-2">
                                <span>{formatDate(entry.date)} · {ticker} {entry.event} · {formatNumber2(entry.amount)} kr.</span>
                                <button onClick={() => saxo.restore(entry.id)} className="ml-auto text-blue-600 hover:underline">Medtag igen</button>
                            </li>
                        ))}
                    </ul>
                </Section>
            )}

            {(selectedCount > 0 || unlinkedCount > 0) && (
                <div className="fixed bottom-0 left-0 right-0 md:left-64 bg-white/95 backdrop-blur border-t border-gray-200 px-4 md:px-8 py-3 flex items-center gap-4 z-20">
                    <span className="text-xs text-gray-500 hidden sm:inline">
                        {unlinkedCount > 0 && `${unlinkedCount} eksisterende rækker kobles til Saxo, så de genkendes præcist næste gang.`}
                    </span>
                    <button onClick={saxo.importSelected} disabled={disabled || saxo.isPreparing} className="ml-auto px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-gray-300 text-white font-medium text-sm">
                        {saxo.isPreparing ? 'Tjekker aktiesplit...' : selectedCount > 0 ? `Importér ${selectedCount} transaktioner` : `Kobl ${unlinkedCount} rækker`}
                    </button>
                </div>
            )}
        </div>
    );
};

export default SaxoImportView;
