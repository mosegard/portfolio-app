/**
 * Parses the Excel file from Saxo: Portefølje > Transaktioner > Eksportér > Excel.
 *
 * Worth knowing about the format:
 * - "Beløb" is always in DKK and net of commission and withheld dividend tax.
 * - "Omregningssats" is DKK per unit of the instrument's currency.
 * - There is no account column, only a customer id.
 * - Splits have no ratio, and mergers, rights issues and spin-offs have no quantity.
 */
const COLUMNS = {
    date: 'Handelsdato',
    type: 'Type',
    name: 'Instrument',
    isin: 'Instrumentets ISIN',
    currency: 'Instrumentvaluta',
    symbol: 'Instrumentsymbol',
    event: 'Begivenhed',
    amount: 'Beløb',
    orderId: 'Ordre-ID',
    rate: 'Omregningssats'
};

const TRADE = /^(Købt|Solgt)\s+(-?[\d.,]+)\s+@\s+([\d.,]+)\s+([A-Z]{3})$/;

const text = (value) => String(value ?? '').normalize('NFC').trim();

// Numbers inside "Begivenhed" use English formatting: "Solgt -3 @ 12,500.00 DKK".
const number = (value) => (typeof value === 'number' ? value : parseFloat(text(value).replace(/,/g, '')) || 0);

const isoDate = (value) => {
    if (value instanceof Date) return value.toISOString().slice(0, 10);
    const [d, m, y] = text(value).split(/[-/.]/);
    if (d?.length === 4) return `${d}-${m}-${y}`;
    return y ? `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}` : '';
};

const classify = ({ type, event, amount, orderId, trade }) => {
    if (/^Aktiesplit/i.test(event)) return 'split';
    // Corporate actions produce zero-amount bookings, some of which look like real trades.
    if (amount === 0 && !orderId) return 'internal';
    if (trade) return 'trade';
    if (/udbytte/i.test(event)) return 'dividend';
    if (/^Kildeskat.*ASK/i.test(event)) return 'askTax';
    if (/rente|interest/i.test(event)) return 'interest';
    if (/^(Ind|Ud)betaling/i.test(event)) return 'transfer';
    if (/^corporate/i.test(type)) return 'corporate';
    return 'other';
};

const parseTrade = (event, amount, rate) => {
    const match = event.match(TRADE);
    if (!match) return null;
    const qty = Math.abs(number(match[2])) * (match[1] === 'Solgt' ? -1 : 1);
    const price = number(match[3]);
    return { qty, price, currency: match[4], commissionDkk: -(qty * price * rate + amount) };
};

/** Saxo sometimes books an amount and cancels it the same day. Together they are nothing to import. */
const dropCancelled = (entries) => {
    const cancelled = new Set();
    entries.filter(e => /^Annullér/i.test(e.event)).forEach(reversal => {
        const original = entries.find(e => e !== reversal && !cancelled.has(e) && e.date === reversal.date
            && e.currency === reversal.currency && e.amount === -reversal.amount);
        if (original) [original, reversal].forEach(e => cancelled.add(e));
    });
    return entries.map(e => (cancelled.has(e) ? { ...e, kind: 'internal' } : e));
};

export class SaxoFormatError extends Error {}

/** Turns the raw sheet (array of rows) into normalized entries, oldest first. */
export const parseSaxoSheet = (sheet) => {
    const header = (sheet[0] || []).map(text);
    const index = Object.fromEntries(Object.entries(COLUMNS).map(([key, label]) => [key, header.indexOf(label)]));
    const missing = Object.keys(COLUMNS).filter(key => index[key] === -1).map(key => COLUMNS[key]);
    if (missing.length) {
        throw new SaxoFormatError(`Filen ligner ikke Saxos transaktionsrapport på dansk. Mangler: ${missing.join(', ')}.`);
    }

    const entries = sheet.slice(1).filter(row => row[index.date]).map(row => {
        const get = (key) => row[index[key]];
        const event = text(get('event'));
        const amount = number(get('amount'));
        const rate = number(get('rate')) || 1;
        const orderId = text(get('orderId')).replace(/^0$/, '');
        const trade = parseTrade(event, amount, rate);
        const type = text(get('type'));
        return {
            kind: classify({ type, event, amount, orderId, trade }),
            date: isoDate(get('date')),
            name: text(get('name')),
            isin: text(get('isin')),
            symbol: text(get('symbol')),
            event,
            amount,
            rate,
            orderId,
            currency: text(get('currency')) || 'DKK',
            ...trade
        };
    }).reverse();

    // Only trades have an id in the file. Other rows get one from their content, numbered if repeated.
    const seen = {};
    return dropCancelled(entries).map(entry => {
        const base = entry.orderId
            ? `saxo:${entry.orderId}`
            : `saxo:${[entry.date, entry.event, entry.isin, entry.currency, entry.amount].filter(v => v !== '').join('|')}`;
        seen[base] = (seen[base] || 0) + 1;
        return { ...entry, id: seen[base] > 1 ? `${base}#${seen[base]}` : base };
    });
};

export const readSaxoFile = async (file) => {
    // Loaded on demand: the Excel reader is only needed when importing.
    const { readSheet } = await import('read-excel-file/browser');
    let sheet;
    try {
        sheet = await readSheet(file);
    } catch (e) {
        console.error('Could not read Excel file', e);
        throw new SaxoFormatError('Filen kunne ikke læses. Vælg den .xlsx-fil, du har hentet fra Saxo.');
    }
    return parseSaxoSheet(sheet);
};
