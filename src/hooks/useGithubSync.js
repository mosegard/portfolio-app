import { useCallback, useEffect, useRef, useState } from 'react';
import { parseRowsCsv, parseSettingsCsv, rowsToCsv } from '../csv';
import { readFile, writeFile } from '../github';
import usePersistentState from './usePersistentState';

const SETTINGS_PATH = 'portfolio-settings.csv';
const AUTOSAVE_DELAY = 3000;

/** Loads rows from GitHub at startup and saves changes back shortly after they are made. */
export default function useGithubSync({ rows, onRowsLoaded, onConfigLoaded }) {
    const [ghConfig, setGhConfig] = usePersistentState('gh_config', {
        owner: '',
        repo: 'portfolio',
        path: 'portfolio-data.csv',
        token: ''
    });
    const [statusMsg, setStatusMsg] = useState('');
    const [syncError, setSyncError] = useState(null); // { message, detail, isConflict, isLoadError }
    const [loading, setLoading] = useState(false);

    // sha and remoteText describe the file as last seen on GitHub; savedCsv is the same data
    // as this app would write it, used to tell whether there is anything to save.
    const synced = useRef({ sha: null, remoteText: null, savedCsv: null });
    const latestRows = useRef(rows);
    useEffect(() => { latestRows.current = rows; }, [rows]);
    const isConfigured = !!(ghConfig.token && ghConfig.owner && ghConfig.repo);

    const flashStatus = useCallback((msg) => {
        setStatusMsg(msg);
        setTimeout(() => setStatusMsg(current => (current === msg ? '' : current)), 2000);
    }, []);

    const load = useCallback(async () => {
        if (!ghConfig.token) return;
        setLoading(true);
        setStatusMsg('Henter...');
        setSyncError(null);
        try {
            const [data, settings] = await Promise.all([
                readFile(ghConfig, ghConfig.path),
                readFile(ghConfig, SETTINGS_PATH, { optional: true })
            ]);
            const loadedRows = parseRowsCsv(data.text);
            synced.current = { sha: data.sha, remoteText: data.text, savedCsv: rowsToCsv(loadedRows) };
            // Usually nothing has changed since last time. Keeping the rows avoids recalculating everything.
            if (synced.current.savedCsv !== rowsToCsv(latestRows.current)) onRowsLoaded(loadedRows);
            if (settings) onConfigLoaded(parseSettingsCsv(settings.text));
            flashStatus('Hentet');
        } catch (e) {
            console.error('GitHub load failed:', e);
            setSyncError({ message: 'Kunne ikke hente fra GitHub', detail: e.message, isLoadError: true });
            setStatusMsg('');
        } finally {
            setLoading(false);
        }
    }, [ghConfig, onRowsLoaded, onConfigLoaded, flashStatus]);

    const save = useCallback(async ({ overwrite = false, onlyIfChanged = false } = {}) => {
        if (!ghConfig.token) return;
        const csv = rowsToCsv(rows);
        if (onlyIfChanged && csv === synced.current.savedCsv) return;
        setStatusMsg('Gemmer...');
        try {
            let sha = await writeFile(ghConfig, ghConfig.path, csv, synced.current.sha);
            if (!sha) {
                // The file changed on GitHub. Only replace it if that can't lose anyone's changes.
                const latest = await readFile(ghConfig, ghConfig.path);
                const isSafe = latest.text === synced.current.remoteText || latest.text === csv;
                if (!isSafe && !overwrite) {
                    setSyncError({
                        message: 'Der er andre ændringer på GitHub',
                        detail: 'Dataene er ændret fra en anden enhed, så dine ændringer her er ikke gemt på GitHub endnu.',
                        isConflict: true
                    });
                    setStatusMsg('');
                    return;
                }
                sha = await writeFile(ghConfig, ghConfig.path, csv, latest.sha);
                if (!sha) throw new Error('Filen blev ændret under gemning. Prøv igen.');
            }
            synced.current = { sha, remoteText: csv, savedCsv: csv };
            setSyncError(null);
            flashStatus('Gemt');
        } catch (e) {
            console.error('GitHub save failed:', e);
            setSyncError({ message: 'Kunne ikke gemme på GitHub', detail: e.message });
            setStatusMsg('');
        }
    }, [rows, ghConfig, flashStatus]);

    const latestSave = useRef(save);
    useEffect(() => { latestSave.current = save; }, [save]);

    useEffect(() => {
        if (isConfigured) load();
        // Only at startup; later loads are started from Settings or the error banner.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        synced.current.savedCsv ??= rowsToCsv(rows);
        if (!isConfigured || loading || rows.length === 0) return;
        const timer = setTimeout(() => latestSave.current({ onlyIfChanged: true }), AUTOSAVE_DELAY);
        return () => clearTimeout(timer);
    }, [rows, isConfigured, loading]);

    return { ghConfig, setGhConfig, statusMsg, syncError, dismissError: () => setSyncError(null), loading, load, save };
}
