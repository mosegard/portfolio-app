import { lazy, Suspense, useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';

import ErrorBoundary from './components/ErrorBoundary';
import NavMenu from './components/layout/NavMenu';
import PrivacyBlur from './components/layout/PrivacyBlur';
import SettingsModal from './components/layout/SettingsModal';
import DashboardView from './components/views/DashboardView';

import { resolveAccountCurrencies } from './accounts';
import { parseRowsCsv } from './csv';
import useGithubSync from './hooks/useGithubSync';
import useMarketData from './hooks/useMarketData';
import usePersistentState from './hooks/usePersistentState';
import usePortfolioEngine from './hooks/usePortfolioEngine';
import useSaxoImport from './hooks/useSaxoImport';
import { CURRENCY_OPTIONS, ensureRowId, rowsToTransactions, validateData } from './utils';

const views = {
    CacheInspector: () => import('./components/views/CacheInspectorView'),
    Holdings: () => import('./components/views/HoldingsView'),
    Editor: () => import('./components/views/EditorView'),
    SaxoImport: () => import('./components/views/SaxoImportView'),
    SplitTool: () => import('./components/views/SplitToolView'),
    TaxReport: () => import('./components/views/TaxReportView')
};
const CacheInspectorView = lazy(views.CacheInspector);
const HoldingsView = lazy(views.Holdings);
const EditorView = lazy(views.Editor);
const SaxoImportView = lazy(views.SaxoImport);
const SplitToolView = lazy(views.SplitTool);
const TaxReportView = lazy(views.TaxReport);

// Fetch the other views once the first is showing, so switching is instant.
const preloadViews = () => Object.values(views).forEach(load => load().catch(() => {}));

function App() {
    const [config, setConfig] = usePersistentState('portfolio_config', { askAccount: '', currencies: {}, hidden: [] });
    const [rows, setRows] = usePersistentState('portfolio_rows', []);
    const [settings, setSettings] = usePersistentState('portfolio_settings', {
        married: true,
        anonymityBlur: true,
        benchmarkTicker: ''
    });

    const [view, setView] = useState('dashboard');
    const [filterAccount, setFilterAccount] = useState('All');
    const [taxYear, setTaxYear] = useState(new Date().getFullYear().toString());
    const [mobileNavOpen, setMobileNavOpen] = useState(false);
    const [showSettings, setShowSettings] = useState(false);
    const [showCacheInspector, setShowCacheInspector] = useState(false);
    const [schemaErrors, setSchemaErrors] = useState([]);

    useEffect(() => {
        const timer = setTimeout(preloadViews, 1500);
        return () => clearTimeout(timer);
    }, []);

    // Rows cached by older versions may lack ids
    useEffect(() => {
        setRows(prev => (prev.some(r => !r._id) ? prev.map(ensureRowId) : prev));
    }, [setRows]);

    const replaceRows = useCallback((newRows) => {
        setRows(newRows);
        setSchemaErrors(validateData(newRows));
    }, [setRows]);

    const sync = useGithubSync({ rows, onRowsLoaded: replaceRows, onConfigLoaded: setConfig });

    // The editor updates at once; calculations for the rest of the app follow when the browser has time.
    const deferredRows = useDeferredValue(rows);
    const txs = useMemo(() => rowsToTransactions(deferredRows), [deferredRows]);
    const uniqueTickers = useMemo(() => [...new Set(txs.map(t => t.ticker).filter(t => t && !CURRENCY_OPTIONS.includes(t)))], [txs]);
    const accounts = useMemo(() => [...new Set(rows.map(r => r['Account']).filter(Boolean))].sort(), [rows]);
    const accountCurrencies = useMemo(() => resolveAccountCurrencies(txs, config.currencies), [txs, config.currencies]);
    const years = useMemo(() => {
        const found = new Set(txs.map(t => t.date.getFullYear().toString()));
        found.add(new Date().getFullYear().toString());
        return [...found].sort().reverse();
    }, [txs]);

    const { marketData, loading, lastUpdate, fetchMarketData } = useMarketData(txs, settings.benchmarkTicker, uniqueTickers);
    const engineConfig = useMemo(() => ({ askAccount: config.askAccount, currencies: accountCurrencies }), [config.askAccount, accountCurrencies]);
    const calc = usePortfolioEngine(txs, marketData, settings, engineConfig, years);
    const saxo = useSaxoImport({ rows, setRows, accountCurrencies, askAccount: config.askAccount });

    const navigate = (target, { account, year } = {}) => {
        setView(target);
        if (account) setFilterAccount(account);
        if (year) setTaxYear(year);
        setMobileNavOpen(false);
    };

    const handleCsvReplace = async (file) => {
        if (!file) return;
        const newRows = parseRowsCsv(await file.text());
        if (rows.length > 0 && !confirm(`Erstat alle ${rows.length} transaktioner med ${newRows.length} fra ${file.name}?`)) return;
        replaceRows(newRows);
    };

    const titles = {
        dashboard: 'Oversigt',
        holdings: 'Beholdninger',
        editor: filterAccount === 'All' ? 'Alle transaktioner' : filterAccount,
        saxo: 'Saxo-import',
        split: 'Split-værktøj',
        tax: `Skatterapport: ${taxYear}`
    };

    const navMenu = (
        <NavMenu
            view={view} onNavigate={navigate} accountCurrencies={accountCurrencies}
            accounts={accounts.filter(acc => !config.hidden.includes(acc))}
            filterAccount={filterAccount} years={years} taxYear={taxYear}
        />
    );
    const settingsButton = (
        <div className="p-4 border-t border-gray-200">
            <button onClick={() => { setShowSettings(true); setMobileNavOpen(false); }} className="w-full flex items-center justify-center gap-2 px-3 py-2 bg-white border border-gray-300 rounded-lg text-sm font-medium hover:bg-gray-50 text-gray-700">
                <i className="ph ph-gear-six"></i> Indstillinger
            </button>
        </div>
    );
    const bannerButton = 'px-3 py-1 bg-white/20 hover:bg-white/30 rounded text-xs font-medium';

    return (
        <div className="flex h-screen w-full bg-white relative font-sans text-gray-800">
            {sync.syncError && (
                <div className="absolute top-0 left-0 right-0 z-[100] bg-red-600 text-white px-4 py-3 flex items-center justify-between shadow-lg" role="alert">
                    <div className="flex items-center gap-3">
                        <i className="ph ph-warning-circle text-xl"></i>
                        <div>
                            <div className="font-semibold text-sm">{sync.syncError.message}</div>
                            <div className="text-xs text-red-100">{sync.syncError.detail}</div>
                        </div>
                    </div>
                    <div className="flex items-center gap-2">
                        {sync.syncError.isConflict ? (
                            <>
                                <button onClick={() => confirm('Hent fra GitHub og kassér ændringerne på denne enhed?') && sync.load()} className={bannerButton}>Hent fra GitHub</button>
                                <button onClick={() => confirm('Overskriv dataene på GitHub med dem på denne enhed?') && sync.save({ overwrite: true })} className={bannerButton}>Behold mine</button>
                            </>
                        ) : (
                            <>
                                <button onClick={() => setShowSettings(true)} className={bannerButton}>Indstillinger</button>
                                <button onClick={sync.syncError.isLoadError ? sync.load : () => sync.save()} className={bannerButton}>Prøv igen</button>
                            </>
                        )}
                        <button onClick={sync.dismissError} className="ml-2 text-red-200 hover:text-white" aria-label="Luk"><i className="ph ph-x"></i></button>
                    </div>
                </div>
            )}

            {showCacheInspector && <Suspense fallback={null}><CacheInspectorView onClose={() => setShowCacheInspector(false)} /></Suspense>}
            {settings.anonymityBlur && <PrivacyBlur onReveal={() => fetchMarketData()} />}

            {showSettings && (
                <SettingsModal
                    ghConfig={sync.ghConfig} setGhConfig={sync.setGhConfig}
                    settings={settings} setSettings={setSettings}
                    onReplaceWithCsv={handleCsvReplace}
                    onConfirm={() => { setShowSettings(false); sync.load(); }}
                    onClose={() => setShowSettings(false)}
                    onInspectCache={() => { setShowSettings(false); setShowCacheInspector(true); }}
                />
            )}

            <div className="hidden md:flex md:w-64 bg-gray-50 border-r border-gray-200 flex-col shrink-0">
                {navMenu}
                {settingsButton}
            </div>

            {mobileNavOpen && (
                <div className="fixed inset-0 z-50 md:hidden">
                    <div className="absolute inset-0 bg-black/40" onClick={() => setMobileNavOpen(false)}></div>
                    <div className="absolute top-0 left-0 w-64 h-full bg-white shadow-xl border-r border-gray-200 flex flex-col z-10">
                        <div className="p-5 border-b border-gray-200 flex justify-between items-center">
                            <div className="font-bold text-lg flex items-center gap-2"><i className="ph ph-wallet text-blue-600"></i> Menu</div>
                            <button onClick={() => setMobileNavOpen(false)} className="text-gray-400 hover:text-gray-700" aria-label="Luk menu"><i className="ph ph-x"></i></button>
                        </div>
                        {navMenu}
                        {settingsButton}
                    </div>
                </div>
            )}

            <div className="flex-1 flex flex-col h-full overflow-hidden bg-white">
                <div className="h-14 border-b border-gray-100 flex items-center justify-between px-4 md:px-8 shrink-0 bg-white relative">
                    <button onClick={() => setMobileNavOpen(true)} className="md:hidden p-2 -ml-2 text-gray-700 hover:text-gray-900" aria-label="Åbn menu"><i className="ph ph-list text-2xl"></i></button>
                    <h1 className="flex-1 text-xl font-bold text-gray-800 text-center md:text-left">{titles[view]}</h1>
                    <div className="flex items-center gap-2">
                        {sync.statusMsg && <span className="text-xs bg-gray-100 text-gray-600 px-2 py-1 rounded-full animate-pulse hidden sm:inline-block">{sync.statusMsg}</span>}
                        <button onClick={() => fetchMarketData(true)} className="p-2 w-10 h-10 rounded-full bg-white border border-gray-200 hover:bg-blue-50 text-blue-600 text-lg shadow-sm flex items-center justify-center" title={lastUpdate ? `Sidst opdateret: ${lastUpdate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Opdater priser'}>
                            <i className={`ph ${loading ? 'ph-spinner animate-spin' : 'ph-arrows-clockwise'}`}></i>
                        </button>
                    </div>
                </div>

                {schemaErrors.length > 0 && (
                    <div className="bg-red-50 border-b border-red-200 p-4 max-h-40 overflow-y-auto">
                        <div className="flex items-center gap-2 text-red-800 font-bold mb-2">
                            <i className="ph ph-warning-circle text-xl"></i>
                            <span>Dataintegritetsfejl ({schemaErrors.length})</span>
                            <button onClick={() => setSchemaErrors([])} className="ml-auto text-xs bg-red-100 hover:bg-red-200 px-2 py-1 rounded text-red-700">Luk</button>
                        </div>
                        <ul className="list-disc list-inside text-sm text-red-700 space-y-1 font-mono">{schemaErrors.map((e, i) => <li key={i}>{e}</li>)}</ul>
                    </div>
                )}

                <div className="flex-1 overflow-auto bg-gray-50">
                    <Suspense fallback={null}>
                    {view === 'dashboard' && <DashboardView calc={calc} marketData={marketData} settings={settings} setSettings={setSettings} uniqueTickers={uniqueTickers} years={years} />}
                    {view === 'holdings' && <HoldingsView portfolio={calc.portfolio} marketData={marketData} loading={loading} lastUpdate={lastUpdate} />}
                    {view === 'editor' && <EditorView rows={rows} setRows={setRows} filterAccount={filterAccount} accounts={accounts} accountCurrencies={accountCurrencies} tickers={uniqueTickers} statusMsg={sync.statusMsg} onOpenSaxoImport={() => navigate('saxo')} />}
                    {view === 'saxo' && <SaxoImportView saxo={saxo} accounts={accounts} disabled={sync.loading} onOpenSplitTool={() => navigate('split')} />}
                    {view === 'split' && <SplitToolView rows={rows} setRows={setRows} marketData={marketData} tickers={uniqueTickers} txs={txs} />}
                    {view === 'tax' && <TaxReportView taxYear={taxYear} settings={settings} calc={calc} />}
                    </Suspense>
                </div>
            </div>
        </div>
    );
}

export default function WrappedApp() {
    return (
        <ErrorBoundary>
            <App />
        </ErrorBoundary>
    );
}
