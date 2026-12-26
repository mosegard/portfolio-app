const TextField = ({ config, field, onChange, ...props }) => (
    <input
        className="w-full border p-2 rounded"
        value={config[field]}
        onChange={e => onChange({ ...config, [field]: e.target.value })}
        {...props}
    />
);

const SettingsModal = ({ ghConfig, setGhConfig, settings, setSettings, onReplaceWithCsv, onConfirm, onClose, onInspectCache }) => (
    <div className="absolute inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
        <div className="bg-white rounded-xl shadow-2xl p-6 w-96 space-y-4">
            <h2 className="font-bold text-lg">Indstillinger</h2>
            <TextField config={ghConfig} field="owner" onChange={setGhConfig} placeholder="Ejer (Bruger)" />
            <TextField config={ghConfig} field="repo" onChange={setGhConfig} placeholder="Repo-navn" />
            <TextField config={ghConfig} field="path" onChange={setGhConfig} placeholder="Filsti (data.csv)" />
            <TextField config={ghConfig} field="token" onChange={setGhConfig} type="password" placeholder="GitHub Token (Repo-adgang)" />
            <label className="flex items-center gap-2 px-3 py-2 bg-white border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 text-sm font-medium cursor-pointer">
                <i className="ph ph-upload-simple"></i> Erstat alle data med CSV-fil
                <input type="file" accept=".csv" className="hidden" onChange={e => { onReplaceWithCsv(e.target.files[0]); e.target.value = ''; }} />
            </label>
            <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer select-none">
                <input type="checkbox" className="accent-blue-600" checked={!!settings.anonymityBlur} onChange={e => setSettings(s => ({ ...s, anonymityBlur: e.target.checked }))} />
                Slør app ved tab af fokus (anonymitet)
            </label>
            <div className="flex gap-2">
                <button onClick={onConfirm} className="flex-1 bg-blue-600 text-white py-2 rounded font-medium">Ok</button>
                <button onClick={onClose} className="px-4 py-2 text-gray-500">Luk</button>
            </div>
            <button onClick={onInspectCache} className="w-full flex items-center justify-center gap-2 px-3 py-2 text-purple-700 bg-purple-50 hover:bg-purple-100 rounded-lg text-sm font-medium transition-colors">
                <i className="ph ph-database"></i> Inspect Cache Data
            </button>
        </div>
    </div>
);

export default SettingsModal;
