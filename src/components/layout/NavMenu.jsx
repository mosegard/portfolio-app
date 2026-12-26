const NavMenu = ({ view, onNavigate, accounts, accountCurrencies, filterAccount, years, taxYear }) => {
    const item = (key, icon, label, { active = view === key, params } = {}) => (
        <button type="button" onClick={() => onNavigate(key, params)} className={`nav-item w-full text-left ${active ? 'active' : ''}`}>
            <i className={`ph ${icon} text-lg`}></i> {label}
        </button>
    );

    return (
        <nav className="flex-1 overflow-y-auto p-3 space-y-2">
            {item('dashboard', 'ph-chart-line-up', 'Oversigt')}
            {item('holdings', 'ph-briefcase', 'Beholdninger')}
            <div>
                {item('editor', 'ph-list-dashes', 'Transaktioner', { active: view === 'editor' && filterAccount === 'All', params: { account: 'All' } })}
                <div className="mt-1 space-y-0.5">
                    {accounts.map(acc => (
                        <button key={acc} type="button" onClick={() => onNavigate('editor', { account: acc })} className={`sub-nav-item w-full ${view === 'editor' && filterAccount === acc ? 'active' : ''} !flex justify-between items-center pr-2`}>
                            <span className="truncate" title={acc}>{acc}</span>
                            <span className="text-[10px] font-mono text-gray-400 bg-gray-100 px-1 rounded ml-2">{accountCurrencies[acc] || 'DKK'}</span>
                        </button>
                    ))}
                </div>
            </div>
            {item('saxo', 'ph-download-simple', 'Saxo-import')}
            <div>
                {item('tax', 'ph-bank', 'Skatterapport')}
                <div className="mt-1 space-y-0.5">
                    {years.map(y => (
                        <button type="button" key={y} onClick={() => onNavigate('tax', { year: y })} className={`sub-nav-item ${view === 'tax' && taxYear === y ? 'active' : ''}`}>{y}</button>
                    ))}
                </div>
            </div>
            {item('split', 'ph-arrows-split', 'Split-værktøj')}
        </nav>
    );
};

export default NavMenu;
