import { CURRENCY_OPTIONS, createRowId, danishToIso } from '../utils';
import { guessAssetType, toYahooTicker } from './symbols';

const DAY_MS = 86400000;
const daysBetween = (a, b) => Math.abs(new Date(a) - new Date(b)) / DAY_MS;
const relativeDiff = (a, b) => Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b), 0.01);
const round = (value, decimals) => Number(value.toFixed(decimals));
const LINK_SEPARATOR = ';'; // one row can cover several Saxo transactions
const isCashKind = (kind) => ['interest', 'askTax', 'transfer', 'other'].includes(kind);

export const ISSUES = {
    ticker: { text: 'Angiv ticker', blocking: true },
    account: { text: 'Angiv konto', blocking: true },
    currency: { text: 'Valutaen understøttes ikke', blocking: true },
    qty: { text: 'Saxo oplyser ikke antal. Angiv det for at importere', blocking: true },
    split: { text: 'Handlet før et aktiesplit. Angiv antal efter split', blocking: true },
    oversold: { text: 'Kontoen har ikke nok aktier til salget. Vælg en anden konto, eller tilføj de manglende aktier under Transaktioner', blocking: true },
    checkAccount: { text: 'Tjek konto' },
    newTicker: { text: 'Ny ticker – tjek at den findes på Yahoo' },
    withholding: { text: 'Udbytteskat er ikke beregnet' },
    commission: { text: 'Usædvanlig kurtage' },
    unknownEvent: { text: 'Ukendt hændelse – importeres som kontantbevægelse' }
};

export const KIND_LABELS = {
    trade: 'Handel', corporate: 'Selskabshændelse', dividend: 'Udbytte',
    interest: 'Rente', askTax: 'ASK-skat', transfer: 'Overførsel', other: 'Andet'
};

// ─── Existing rows ──────────────────────────────────────────────────

const describeRow = (row, accountCurrencies) => {
    const type = String(row.Type || '').toUpperCase();
    const isDividendNote = /udbytte|dividend/i.test(row.Note || '');
    const kind = type === 'STOCK' || type === 'ETF' ? 'trade'
        : type === 'DIVIDEND' || (type === 'CASH' && isDividendNote) ? 'dividend'
        : type === 'CASH' ? 'cash' : null;
    const fx = row.FxRate || 1;
    const local = (row.Qty || 0) * (row.Price || 0);
    const taxDkk = (row['Withheld Tax'] || 0) * ((accountCurrencies[row.Account] || 'DKK') === 'DKK' ? 1 : fx);
    return {
        row, kind, local,
        iso: danishToIso(row.Date),
        ticker: row.Ticker || '',
        account: row.Account || '',
        qty: row.Qty || 0,
        grossDkk: local * fx,
        netDkk: local * fx - taxDkk
    };
};

/** Pairs entries with existing rows, best match first, using each at most once. */
const pairUp = (entries, candidates, score) => {
    const pairs = [];
    entries.forEach(entry => candidates.forEach(candidate => {
        const s = score(entry, candidate);
        if (s !== null) pairs.push({ entry, candidate, s });
    }));
    pairs.sort((a, b) => a.s - b.s);
    const matches = new Map();
    const used = new Set();
    pairs.forEach(({ entry, candidate }) => {
        if (matches.has(entry.id) || used.has(candidate)) return;
        matches.set(entry.id, candidate);
        used.add(candidate);
    });
    return matches;
};

const within = (days, tolerance, dateA, dateB, diffs) => {
    const gap = daysBetween(dateA, dateB);
    const diff = Math.min(...diffs);
    return gap <= days && diff <= tolerance ? gap / days + diff / tolerance : null;
};

// Quantity times price survives split adjustments, so it identifies a trade even if the row was split-adjusted.
const scoreTradeValue = (entry, app) =>
    Math.sign(entry.qty) === Math.sign(app.qty)
        ? within(5, 0.01, entry.date, app.iso, [relativeDiff(entry.qty * entry.price, app.local)])
        : null;

const scoreCorporate = (days, tolerance) => (entry, app) =>
    Math.sign(entry.amount) === -Math.sign(app.qty)
        ? within(days, tolerance, entry.date, app.iso, [relativeDiff(-entry.amount, app.grossDkk)])
        : null;

const scoreDividend = (withheldRate) => (entry, app) => {
    const grossDkk = entry.amount / (1 - withheldRate(entry));
    return within(10, 0.03, entry.date, app.iso, [
        relativeDiff(entry.amount, app.netDkk),
        relativeDiff(entry.amount, app.grossDkk),
        relativeDiff(grossDkk, app.grossDkk)
    ]);
};

const scoreCash = (entry, app) =>
    Math.sign(entry.amount) === Math.sign(app.local)
        ? within(5, 0.006, entry.date, app.iso, [
            relativeDiff(entry.amount, app.grossDkk),
            relativeDiff(entry.amount / entry.rate, app.local)
        ])
        : null;

/** Learns which ticker the app uses for each Saxo symbol from trades present in both places. */
const learnTickers = (entries, appTrades) => {
    const votes = {};
    entries.filter(e => e.kind === 'trade').forEach(entry => {
        const tickers = new Set(appTrades
            .filter(app => scoreTradeValue(entry, app) !== null && (app.row.Currency || 'DKK') === entry.currency)
            .map(app => app.ticker));
        tickers.forEach(ticker => {
            const counts = votes[entry.symbol] ??= {};
            counts[ticker] = (counts[ticker] || 0) + 1;
        });
    });
    return Object.fromEntries(Object.entries(votes).map(([symbol, counts]) => {
        const guess = toYahooTicker(symbol);
        const [best] = Object.entries(counts).sort((a, b) => b[1] - a[1] || (b[0] === guess) - (a[0] === guess));
        return [symbol, best[0]];
    }));
};

// ─── Accounts ───────────────────────────────────────────────────────

/** Suggested account per currency plus the aktiesparekonto (ASK), based on the accounts in use. */
export const suggestAccounts = ({ rows, accountCurrencies, askAccount, currencies }) => {
    const usage = {};
    rows.forEach(r => { if (r.Account) usage[r.Account] = (usage[r.Account] || 0) + 1; });
    const accounts = Object.keys(usage).sort((a, b) => usage[b] - usage[a]);
    const ask = askAccount || accounts.find(a => /(^|[^a-zæøå])ask([^a-zæøå]|$)|aktiesparekonto/i.test(a)) || '';
    const main = accounts.find(a => a !== ask && (accountCurrencies[a] || 'DKK') === 'DKK')
        || accounts.find(a => a !== ask);

    const result = { ASK: ask || (accounts.length ? '' : 'Aktiesparekonto') };
    ['DKK', ...currencies].forEach(cur => {
        const own = accounts.find(a => a !== ask && accountCurrencies[a] === cur);
        result[cur] = own || main || (cur === 'DKK' ? 'Depot' : `${cur}-konto`);
    });
    return result;
};

// Saxo adds its currency margin to the rate when a trade is settled in another currency,
// which gives the rate more decimals than the plain market rates it uses otherwise.
const isConverted = (rate) => (String(rate).split('.')[1] || '').length > 6;

/**
 * Internal transfers appear as a withdrawal and a deposit on the same day, both labelled with the
 * same currency. Amounts are equal, or differ by the currency margin after an exchange.
 */
const findTransferPairs = (entries) => {
    const transfers = entries.filter(e => e.kind === 'transfer');
    const partner = new Map();
    transfers.filter(e => e.amount < 0).forEach(out => {
        const match = transfers
            .filter(e => e.amount > 0 && e.date === out.date && e.currency === out.currency && !partner.has(e.id)
                && relativeDiff(e.amount, -out.amount) < (e.rate === out.rate ? 0.0001 : 0.012))
            .sort((a, b) => relativeDiff(a.amount, -out.amount) - relativeDiff(b.amount, -out.amount))[0];
        if (match) {
            partner.set(out.id, match);
            partner.set(match.id, out);
        }
    });
    return partner;
};

const createAccountPicker = ({ entries, defaults, accountCurrencies, saxoAccounts, appTrades, tickerOf }) => {
    const accounts = [...new Set([...saxoAccounts, ...Object.values(defaults).filter(Boolean)])];
    const currencyOf = (account) => accountCurrencies[account]
        || Object.keys(defaults).find(cur => cur !== 'ASK' && defaults[cur] === account) || 'DKK';
    const inCurrency = (cur) => accounts.filter(a => currencyOf(a) === cur);
    const trades = appTrades.filter(t => accounts.includes(t.account)).map(({ iso, ticker, account, qty }) => ({ iso, ticker, account, qty }));
    const partners = findTransferPairs(entries);
    const askTaxes = entries.filter(e => e.kind === 'askTax');
    const askDeposits = entries.filter(e => e.amount > 0 && e.rate === 1 && partners.get(e.id)?.rate === 1);

    const holdersOn = (ticker, iso) => {
        const held = {};
        trades.forEach(t => {
            if (t.ticker === ticker && t.iso <= iso) held[t.account] = (held[t.account] || 0) + t.qty;
        });
        return Object.entries(held).filter(([, qty]) => qty > 0.001).sort((a, b) => b[1] - a[1]);
    };

    const choose = (candidates, preferred) => {
        if (candidates.length === 1) return { account: candidates[0], sure: true };
        const account = candidates.includes(preferred) || !candidates.length ? preferred : candidates[0];
        return { account: account || '', sure: false };
    };

    const settlementAccounts = (entry) =>
        entry.currency === 'DKK' || isConverted(entry.rate) ? inCurrency('DKK') : inCurrency(entry.currency);

    const forTrade = (entry, qty) => {
        const ticker = tickerOf(entry);
        const settling = settlementAccounts(entry);
        const fallback = settling.includes(defaults[entry.currency]) ? defaults[entry.currency] : defaults.DKK;
        const settlingAmong = (candidates) => candidates.filter(a => settling.includes(a));
        // A purchase right after a transfer of about the same size to the aktiesparekonto was made there.
        const fundedByAskDeposit = entry.amount < 0 && settling.includes(defaults.ASK) && askDeposits.some(d =>
            d.date <= entry.date && daysBetween(d.date, entry.date) <= 7 && relativeDiff(d.amount, -entry.amount) < 0.05);
        if (fundedByAskDeposit) return { account: defaults.ASK, sure: false };
        if (qty < 0) {
            const holders = holdersOn(ticker, entry.date).filter(([, held]) => held >= -qty * 0.999).map(([a]) => a);
            if (holders.length) return choose(settlingAmong(holders).length ? settlingAmong(holders) : holders, fallback);
        }
        const traded = [...new Set(trades.filter(t => t.ticker === ticker).map(t => t.account))];
        // Settled in a currency no known account has, so it probably belongs to an account missing in the app.
        if (!settling.length) return { account: fallback, sure: false };
        return choose(settlingAmong(traded).length ? settlingAmong(traded) : settling, fallback);
    };

    // Several accounts holding the same share each get their own dividend, proportional to the holding.
    const forDividend = (entry) => {
        const ticker = tickerOf(entry);
        const monthEarlier = new Date(new Date(entry.date) - 35 * DAY_MS).toISOString().slice(0, 10);
        const holders = holdersOn(ticker, entry.date).length ? holdersOn(ticker, entry.date) : holdersOn(ticker, monthEarlier);
        const siblings = entries
            .filter(e => e.kind === 'dividend' && e.date === entry.date && tickerOf(e) === ticker)
            .sort((a, b) => b.amount - a.amount);
        if (holders.length && siblings.length === holders.length) {
            const rank = siblings.indexOf(entry);
            const perShare = siblings.map((s, i) => s.amount / holders[i][1]);
            return { account: holders[rank][0], sure: Math.max(...perShare) <= Math.min(...perShare) * 1.1 };
        }
        const traded = [...new Set(trades.filter(t => t.ticker === ticker).map(t => t.account))];
        return choose(holders.length ? holders.map(([a]) => a) : traded, holders[0]?.[0] || defaults.DKK);
    };

    const foreignByRate = (rate) => defaults[rate > 7.4 && rate < 7.5 ? 'EUR' : 'USD'] || defaults.DKK;

    const forTransfer = (entry) => {
        const partner = partners.get(entry.id);
        if (!partner) {
            return entry.currency === 'DKK'
                ? choose(inCurrency('DKK').filter(a => a !== defaults.ASK), defaults.DKK)
                : choose(inCurrency(entry.currency), defaults[entry.currency] || defaults.DKK);
        }
        const isOut = entry.amount < 0;
        const out = isOut ? entry : partner;
        const deposit = isOut ? partner : entry;
        const from = out.currency !== 'DKK' ? defaults[out.currency] || defaults.DKK
            : out.rate !== 1 ? foreignByRate(out.rate) : defaults.DKK;
        const paysAskTax = askTaxes.some(t => relativeDiff(-t.amount, deposit.amount) < 0.001 && daysBetween(t.date, deposit.date) <= 7);
        const staysInDkk = out.rate === 1 && deposit.rate === 1;
        const to = defaults.ASK && (paysAskTax || staysInDkk) ? defaults.ASK
            : deposit.rate === 1 || relativeDiff(deposit.rate, out.rate) < 0.012 ? defaults.DKK
            : foreignByRate(deposit.rate);
        return { account: isOut ? from : to, sure: false };
    };

    return {
        currencyOf,
        addTrade: (entry, account, qty) => trades.push({ iso: entry.date, ticker: tickerOf(entry), account, qty }),
        heldOn: (ticker, account, iso) => holdersOn(ticker, iso).find(([a]) => a === account)?.[1] || 0,
        pick: (entry, qty) => {
            switch (entry.kind) {
                case 'trade':
                case 'corporate': return forTrade(entry, qty);
                case 'dividend': return forDividend(entry);
                case 'askTax': return { account: defaults.ASK || '', sure: !!defaults.ASK };
                case 'interest': {
                    const picked = choose(inCurrency(entry.currency).filter(a => a !== defaults.ASK), defaults[entry.currency] || defaults.DKK);
                    const severalAccounts = entries.some(e => e !== entry && e.kind === 'interest' && e.date === entry.date && e.currency === entry.currency);
                    return { ...picked, sure: picked.sure && !severalAccounts };
                }
                default: return forTransfer(entry);
            }
        }
    };
};

// ─── New rows ───────────────────────────────────────────────────────

const toDanishDate = (iso) => iso.split('-').reverse().join('/');

const createWithheldRate = (isAsk) => (entry) => {
    const country = entry.isin.slice(0, 2);
    if (country === 'US') return 0.15;
    if (country === 'DK') return isAsk ? 0.15 : 0.27;
    return 0;
};

const buildRow = ({ entry, ticker, assetType, account, accountCurrency, qty, price, isAsk }) => {
    // Commission and withheld tax are stored in the account's currency.
    const accountRate = accountCurrency === 'DKK' ? 1 : entry.rate;
    const base = {
        Date: toDanishDate(entry.date), Account: account, ImportId: entry.id,
        Commission: 0, 'Withheld Tax': 0
    };

    if (entry.kind === 'trade' || entry.kind === 'corporate') {
        return {
            ...base, Type: assetType, Ticker: ticker, Qty: qty, Price: price,
            Currency: entry.currency, FxRate: entry.rate,
            Commission: round((entry.commissionDkk || 0) / accountRate, 2),
            Note: `${qty < 0 ? 'Salg' : 'Køb'} ${ticker} (Saxo${entry.kind === 'corporate' ? `: ${entry.event}` : ''})`
        };
    }
    if (entry.kind === 'dividend') {
        const grossDkk = entry.amount / (1 - createWithheldRate(isAsk)(entry));
        return {
            ...base, Type: 'Dividend', Ticker: ticker, Qty: round(grossDkk / entry.rate, 4), Price: 1,
            Currency: entry.currency, FxRate: entry.rate,
            'Withheld Tax': round((grossDkk - entry.amount) / accountRate, 2),
            Note: `Udbytte ${ticker} (Saxo)`
        };
    }
    const notes = {
        interest: 'Renter (Saxo)',
        // The engine reads the tax year from the note. ASK tax is paid the year after.
        askTax: `ASK skat ${Number(entry.date.slice(0, 4)) - 1} (Saxo)`,
        transfer: `${entry.event} (Saxo)`
    };
    return {
        ...base, Type: 'Cash', Ticker: accountCurrency, Price: 1, Currency: accountCurrency,
        Qty: round(entry.amount / accountRate, 2), FxRate: accountRate,
        Note: notes[entry.kind] || `${entry.event} (Saxo)`
    };
};

// ─── Plan ───────────────────────────────────────────────────────────

/**
 * Compares a Saxo export with the rows already in the app.
 *
 * Every entry becomes an item with a status:
 *   exists  already in the app (matched on ImportId, or on date, ticker and amount)
 *   maybe   resembles an existing row, but amounts differ
 *   new     missing in the app; `row` is what would be added
 *   ignored dismissed by the user
 *   info    Saxo bookkeeping that never needs a row
 *
 * overrides: { [entryId]: { account, qty, note, linkTo, isNew } }
 * splits:    { [ticker]: [{ date, ratio }] } from Yahoo, or null where the lookup failed
 */
export const buildImportPlan = ({
    entries, rows, accountCurrencies, askAccount = '', accountDefaults = {},
    tickerMap = {}, ignoredIds = [], overrides = {}, splits = {}
}) => {
    const appRows = rows.map(r => describeRow(r, accountCurrencies)).filter(a => a.kind && a.iso);
    const byImportId = new Map(appRows.flatMap(a => (a.row.ImportId ? a.row.ImportId.split(LINK_SEPARATOR).map(id => [id, a]) : [])));
    const byRowId = new Map(appRows.map(a => [a.row._id, a]));
    const appTrades = appRows.filter(a => a.kind === 'trade');
    const appTickers = new Set(appRows.filter(a => a.kind !== 'cash').map(a => a.ticker));

    const learned = learnTickers(entries, appTrades);
    const tickerOf = (entry) => tickerMap[entry.symbol] ?? learned[entry.symbol]
        ?? toYahooTicker(entry.symbol.replace(/_T:/, ':'), entry.name);

    // 1. Match against existing rows
    const actionable = entries.filter(e => !['internal', 'split'].includes(e.kind));
    const matches = new Map();
    actionable.forEach(e => {
        const linked = byImportId.get(e.id) || byRowId.get(overrides[e.id]?.linkTo);
        if (linked) matches.set(e.id, linked);
    });
    const taken = new Set(matches.values());
    const open = (kinds) => actionable.filter(e => kinds(e.kind) && !matches.has(e.id) && !overrides[e.id]?.isNew);
    const free = (kind) => appRows.filter(a => a.kind === kind && !a.row.ImportId && !taken.has(a));
    const commit = (found) => found.forEach((app, id) => { matches.set(id, app); taken.add(app); });
    const sameTicker = (score) => (entry, app) => (tickerOf(entry) === app.ticker ? score(entry, app) : null);
    const isTradeKind = (k) => k === 'trade';
    const isDividendKind = (k) => k === 'dividend';
    const isCorporateKind = (k) => k === 'corporate';

    commit(pairUp(open(isTradeKind), free('trade'), sameTicker(scoreTradeValue)));
    commit(pairUp(open(isDividendKind), free('dividend'), sameTicker(scoreDividend(createWithheldRate(false)))));
    const dividendGroups = Object.values(Object.groupBy(open(isDividendKind), e => `${e.date} ${tickerOf(e)}`)).filter(g => g.length > 1);
    dividendGroups.forEach(group => {
        const total = { ...group[0], amount: group.reduce((sum, e) => sum + e.amount, 0) };
        const app = pairUp([total], free('dividend'), sameTicker(scoreDividend(createWithheldRate(false)))).get(total.id);
        if (app) commit(new Map(group.map(e => [e.id, app])));
    });
    commit(pairUp(open(isCorporateKind), free('trade'), sameTicker(scoreCorporate(10, 0.005))));
    commit(pairUp(open(isCashKind), free('cash'), scoreCash));

    // 2. Near misses: right share but wrong amount, or right amount but wrong share
    const wrongTicker = pairUp(open(isDividendKind), free('dividend'), (e, a) =>
        tickerOf(e) !== a.ticker ? within(2, 0.002, e.date, a.iso, [relativeDiff(e.amount, a.netDkk)]) : null);
    const lookalikes = new Map([
        ...pairUp(open(isTradeKind), free('trade'), sameTicker((e, a) =>
            Math.sign(e.qty) === Math.sign(a.qty) ? within(5, 1, e.date, a.iso, [0]) : null)),
        ...pairUp(open(isDividendKind), free('dividend'), sameTicker((e, a) => within(10, 1, e.date, a.iso, [0]))),
        ...wrongTicker,
        ...pairUp(open(isCorporateKind), free('trade'), sameTicker(scoreCorporate(45, 0.05)))
    ]);

    // 3. Build rows for the rest, oldest first so holdings accumulate
    const linkedAccounts = new Set([...matches.values()].map(a => a.account));
    // The app may also hold accounts at other banks. Those with matching rows are the ones at Saxo.
    const isSaxoAccount = (account) => !linkedAccounts.size || linkedAccounts.has(account) || account === askAccount;
    const suggested = suggestAccounts({
        rows: rows.filter(r => isSaxoAccount(r.Account)), accountCurrencies, askAccount,
        currencies: [...new Set(entries.map(e => e.currency))]
    });
    const defaults = { ...suggested, ...Object.fromEntries(Object.entries(accountDefaults).filter(([, v]) => v)) };
    const saxoAccounts = Object.keys(accountCurrencies).filter(isSaxoAccount);
    const picker = createAccountPicker({ entries: actionable, defaults, accountCurrencies, saxoAccounts, appTrades, tickerOf });
    const ignored = new Set(ignoredIds);

    // Yahoo's prices are split-adjusted, so quantities must be too. Saxo only lists splits of shares
    // held at the time and gives no ratio, so its events merely reveal when Yahoo's list falls short.
    const splitFactor = (entry, ticker) => {
        const later = (splits[ticker] || []).filter(s => s.date > entry.date);
        if (later.length) return later.reduce((product, s) => product * s.ratio, 1);
        return entries.some(e => e.kind === 'split' && e.symbol === entry.symbol && e.date > entry.date) ? null : 1;
    };

    const buildNew = (entry) => {
        const override = overrides[entry.id] || {};
        const issues = [];
        const needsTicker = !isCashKind(entry.kind);
        const ticker = needsTicker ? tickerOf(entry) : '';

        let qty = entry.qty;
        let price = entry.price;
        if (entry.kind === 'trade') {
            const factor = splitFactor(entry, ticker);
            if (override.qty) qty = Math.sign(entry.qty) * Math.abs(override.qty);
            else if (factor) qty = round(entry.qty * factor, 6);
            else issues.push('split');
            price = (entry.qty * entry.price) / qty;
        }

        const direction = entry.kind === 'corporate' ? -Math.sign(entry.amount) : qty;
        const picked = picker.pick(entry, direction);
        const account = override.account ?? picked.account;
        if (entry.kind === 'corporate') {
            const sharesHeld = entry.amount > 0 ? picker.heldOn(ticker, account, entry.date) : 0;
            const shares = Math.abs(override.qty || sharesHeld);
            if (!shares) issues.push('qty');
            qty = direction * shares;
            price = shares ? round(Math.abs(entry.amount) / entry.rate / shares, 6) : 0;
        }

        const existing = needsTicker && appRows.find(a => a.ticker === ticker && a.kind === 'trade');
        const assetType = existing ? existing.row.Type : guessAssetType(entry.name);
        const accountCurrency = picker.currencyOf(account);
        const isAsk = !!account && account === defaults.ASK;

        if (needsTicker && !ticker) issues.push('ticker');
        else if (needsTicker && appTickers.size && !appTickers.has(ticker)) issues.push('newTicker');
        if (!account) issues.push('account');
        else if (!picked.sure && !override.account) issues.push('checkAccount');
        if (!CURRENCY_OPTIONS.includes(entry.currency)) issues.push('currency');
        if (entry.kind === 'dividend' && !['US', 'DK', 'IE', 'LU'].includes(entry.isin.slice(0, 2))) issues.push('withholding');
        if (qty < 0 && account && picker.heldOn(ticker, account, entry.date) < -qty * 0.999) issues.push('oversold');
        if (entry.kind === 'trade') {
            const gross = Math.abs(entry.qty * entry.price * entry.rate);
            if (entry.commissionDkk < -1 || entry.commissionDkk > Math.max(gross * 0.02, 100)) issues.push('commission');
        }
        if (entry.kind === 'other') issues.push('unknownEvent');

        const blocked = issues.some(i => ISSUES[i].blocking);
        const row = blocked ? null : buildRow({ entry, ticker, assetType, account, accountCurrency, qty, price, isAsk });
        if (row && override.note) row.Note = override.note;
        if (row && (entry.kind === 'trade' || entry.kind === 'corporate')) picker.addTrade(entry, account, qty);
        return { ticker, account, qty, price, issues, blocked, row };
    };

    const items = entries.map(entry => {
        if (entry.kind === 'internal' || entry.kind === 'split') return { entry, status: 'info' };
        const match = matches.get(entry.id);
        if (match) return { entry, status: 'exists', match: match.row };
        if (ignored.has(entry.id)) return { entry, status: 'ignored', ticker: tickerOf(entry) };
        const lookalike = lookalikes.get(entry.id);
        return { entry, status: lookalike ? 'maybe' : 'new', match: lookalike?.row, ...buildNew(entry) };
    });

    // 4. Reconcile the other way
    const [from, to] = [entries[0]?.date, entries.at(-1)?.date];
    const shown = new Set([...taken, ...lookalikes.values()]);
    const onlyInApp = appRows
        .filter(a => a.kind !== 'cash' && !a.row.ImportId && !shown.has(a) && linkedAccounts.has(a.account) && a.iso >= from && a.iso <= to)
        .map(a => a.row);

    const unadjustedSplits = entries.filter(e => e.kind === 'split').reduce((acc, split) => {
        const stale = actionable.some(e => e.kind === 'trade' && e.symbol === split.symbol && e.date < split.date
            && matches.has(e.id) && relativeDiff(Math.abs(matches.get(e.id).qty), Math.abs(e.qty)) < 0.001);
        const ticker = tickerOf(split);
        if (stale && !acc.some(s => s.ticker === ticker && s.date === split.date)) acc.push({ ticker, date: split.date });
        return acc;
    }, []);

    return { items, defaults, onlyInApp, unadjustedSplits };
};

/** Adds the chosen new rows and links matched rows, so the next import recognizes them exactly. */
export const applyImport = (rows, plan, selectedIds) => {
    const links = new Map();
    plan.items.filter(i => i.status === 'exists' && !i.match.ImportId).forEach(({ match, entry }) => {
        links.set(match._id, [...(links.get(match._id) || []), entry.id]);
    });
    const now = Date.now();
    const added = plan.items
        .filter(i => i.row && ['new', 'maybe'].includes(i.status) && selectedIds.has(i.entry.id))
        .map((i, n) => ({ ...i.row, _id: createRowId(), _createdAt: now + n }));
    const linked = rows.map(r => (links.has(r._id) ? { ...r, ImportId: links.get(r._id).join(LINK_SEPARATOR) } : r));
    return { rows: [...added.reverse(), ...linked], added: added.length, linked: links.size };
};

/** Replaces the existing row an item resembles with Saxo's figures. */
export const replaceWithSaxo = (rows, item) =>
    rows.map(r => (r._id === item.match._id ? { ...r, ...item.row } : r));
