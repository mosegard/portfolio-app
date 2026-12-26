import Papa from 'papaparse';
import { CSV_COLUMNS, normalizeAllRows, parseDanishDate } from './utils';

const parse = (csv) => Papa.parse(csv, { header: true, skipEmptyLines: true }).data;

export const parseRowsCsv = (csv) => normalizeAllRows(parse(csv));

export const rowsToCsv = (rows) => {
    const sorted = [...rows].sort((a, b) => (parseDanishDate(a['Date']) || 0) - (parseDanishDate(b['Date']) || 0));
    return Papa.unparse(sorted, { columns: CSV_COLUMNS });
};

export const parseSettingsCsv = (csv) => {
    const config = { askAccount: '', currencies: {}, hidden: [] };
    parse(csv).forEach(row => {
        const type = (row['Type'] || '').trim().toUpperCase();
        const key = (row['Key'] || '').trim();
        const val = (row['Value'] || '').trim();
        if (type === 'ASK') config.askAccount = val;
        if (type === 'CURRENCY') config.currencies[key] = val;
        if (type === 'HIDDEN') config.hidden.push(key);
    });
    return config;
};
