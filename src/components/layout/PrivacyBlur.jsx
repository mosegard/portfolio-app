import { useEffect, useState } from 'react';

/** Covers the app when the window loses focus, until the user asks to see the content again. */
const PrivacyBlur = ({ onReveal }) => {
    const [active, setActive] = useState(() => !document.hasFocus());

    useEffect(() => {
        const onBlur = () => setActive(true);
        window.addEventListener('blur', onBlur);
        return () => window.removeEventListener('blur', onBlur);
    }, []);

    if (!active) return null;
    return (
        <div className="anonymity-blur-overlay">
            <div className="anonymity-blur-icon" title="Klik for at vise" onClick={() => { setActive(false); onReveal(); }}>
                <i className="ph ph-eye-slash"></i>
                <span>Vis indhold</span>
            </div>
        </div>
    );
};

export default PrivacyBlur;
