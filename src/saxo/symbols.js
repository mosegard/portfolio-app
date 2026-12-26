// Saxo writes symbols as "TICKER:mic", Yahoo Finance as "TICKER" plus an exchange suffix.
const YAHOO_SUFFIX = {
    xnas: '', xnys: '', xase: '', arcx: '', bats: '',
    xcse: '.CO', xsto: '.ST', xosl: '.OL', xhel: '.HE',
    xetr: '.DE', xfra: '.F', xams: '.AS', xpar: '.PA', xbru: '.BR', xlis: '.LS',
    xmil: '.MI', xmce: '.MC', xlon: '.L', xswx: '.SW', xvtx: '.SW',
    xwbo: '.VI', xdub: '.IR', xtse: '.TO'
};

/** Best guess at the Yahoo ticker, or '' when the exchange is unknown. */
export const toYahooTicker = (symbol, name = '') => {
    // Renamed instruments point to their successor: "**See HLUN_B:xcse (H. Lundbeck A/S)".
    const renamed = name.match(/^\*+See\s+(\w+):(\w+)/);
    const [code, mic] = renamed ? [renamed[1], renamed[2]] : (symbol || '').split(':');
    const suffix = YAHOO_SUFFIX[(mic || '').toLowerCase()];
    if (!code || suffix === undefined) return '';
    // Share classes: NOVOb -> NOVO-B, HLUN_B -> HLUN-B
    const base = code.replace(/_?([a-d])$/, (_, c) => `-${c.toUpperCase()}`).replace(/_([A-D])$/, '-$1');
    return base + suffix;
};

export const guessAssetType = (name = '') => (/\b(UCITS|ETF|ETC)\b/i.test(name) ? 'ETF' : 'Stock');
