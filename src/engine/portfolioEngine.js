import { calculateDanishTax, getLocalISO } from '../utils';
import { ASK_TAX_RATE, CAPITAL_INCOME_TAX_RATE, computeLiquidationBreakdown, getHouseholdTaxLimit } from '../taxEngine';
import { isActivePosition, resolveFxRate, resolvePrice } from '../valuation';

const positionKey = (ticker, account) => `${ticker}_${account}`;
const isTrade = (tx) => tx.assetType === 'Stock' || tx.assetType === 'ETF';
const shareIncomeOf = (r) => r.rubrik66 + r.rubrik38 + r.rubrik61 + r.rubrik63;

const emptyReport = () => ({
    rubrik66: 0, rubrik38: 0, rubrik345: 0, rubrik61: 0, rubrik63: 0,
    withheldTax: 0, askGain: 0, askTax: 0, paidTax: 0, paidAskTax: 0,
    totalNormalTax: 0, breakdown: { stocks: [], etfs: [], dividends: [] },
    utilizedLossNormal: 0, carriedLossNormal: 0,
    utilizedLossAsk: 0, carriedLossAsk: 0
});

const emptyResult = () => ({
    portfolio: {}, reports: {}, totalValueGraph: [], growthGraphData: [],
    currentVal: 0, currentTax: 0, costBasisTotal: 0,
    liquidation: { netResult: 0, allTimeGain: 0, lifetimeNetInvested: 0, totalHistoricTaxCost: 0, totalTaxBurden: 0, effectiveTaxRate: 0, taxBreakdown: [] },
    currentTaxBreakdown: { unrealizedGainAsk: 0, unrealizedGainNormal: 0, taxAsk: 0, taxNormal: 0 },
    unrealizedStockGain: 0, extraTaxIfSold: 0, yearlyStats: [], holdingGraphsByTicker: {}
});

// A long-only, unlevered position/portfolio can never lose more than 100% of its
// value in a single day (dailyReturn can't be < -1). If the raw modified-Dietz
// calculation produces something outside that range, it means the day's inputs are
// inconsistent (e.g. a missing stock-split adjustment, a ticker typo that split a
// holding's cost basis across two keys, or a bad price from the data source) rather
// than a real market move. Clamping (and warning) prevents one bad data point from
// permanently corrupting the cumulative TWR multiplier into a nonsensical negative
// value, which previously showed up as a permanent "cliff" in the return graphs.
const safeDailyReturn = (dailyProfit, adjustedStart, label) => {
    const raw = dailyProfit / adjustedStart;
    if (!Number.isFinite(raw) || raw < -1 || raw > 20) {
        console.warn(`[PortfolioEngine] Ignoring implausible daily return (${(raw * 100).toFixed(1)}%) for ${label}. Check for missing stock splits or ticker typos.`);
        return 0;
    }
    return raw;
};

const createContext = ({ txs, marketData, settings, config, years, today }) => {
    const todayStr = getLocalISO(today);
    const getPrice = (ticker, dateStr) => resolvePrice(ticker, dateStr, marketData, todayStr, txs);
    const getFx = (cur, dateStr) => resolveFxRate(cur, dateStr, marketData, todayStr);

    return {
        txs, today, todayStr, getPrice, getFx,
        married: !!settings?.married,
        askAccount: config.askAccount,
        years: [...years].sort(),
        /** Trade value uses the booked FX rate; commission and tax are booked in the account's own currency. */
        toDkk: (tx) => {
            const accountFx = getFx(config.currencies?.[tx.account] || 'DKK', getLocalISO(tx.date));
            return {
                trade: Math.abs(tx.qty) * tx.price * tx.fxRate,
                dividend: tx.qty * (tx.price ?? 1) * tx.fxRate,
                commission: tx.commission * accountFx,
                tax: tx.tax * accountFx
            };
        }
    };
};

/** Replays all transactions into open positions, realized gains and paid taxes. */
const processTransactions = (ctx, reports) => {
    const portfolio = {};
    const keyInfo = {};
    const tradesByYear = {};
    // Shares in ordinary depots share one average cost across accounts (gennemsnitsmetoden).
    const sharedCost = {};

    ctx.txs.forEach(tx => {
        const year = tx.date.getFullYear().toString();
        const report = reports[year] ??= emptyReport();
        const dStr = getLocalISO(tx.date);
        const key = positionKey(tx.ticker, tx.account);
        const isAsk = tx.account === ctx.askAccount;
        const isInventory = isAsk || tx.assetType === 'ETF';
        const dkk = ctx.toDkk(tx);

        if (isTrade(tx)) {
            ((tradesByYear[year] ??= {})[key] ??= []).push(tx);
            keyInfo[key] ??= { ticker: tx.ticker, account: tx.account, cur: tx.currency, isInventory, isAsk };
        }

        const pos = portfolio[key] ??= {
            ticker: tx.ticker, qty: 0, cost: 0, avg: 0, acc: tx.account, cur: tx.currency,
            firstBuyDate: null, currentHoldingStartDate: null, txs: [], totalBoughtDKK: 0, totalSoldDKK: 0
        };
        pos.txs.push(tx);
        if (!isInventory) sharedCost[tx.ticker] ??= { qty: 0, cost: 0, avg: 0 };
        const shared = sharedCost[tx.ticker];

        if (tx.type === 'DIVIDEND') {
            if (isAsk) {
                report.askGain += dkk.dividend;
            } else {
                report[tx.currency === 'DKK' ? 'rubrik61' : 'rubrik63'] += dkk.dividend;
                report.withheldTax += dkk.tax || 0;
                report.breakdown.dividends.push({ date: dStr, ticker: tx.ticker, account: tx.account, amount: dkk.dividend, withheldTax: dkk.tax || 0 });
            }
        } else if (tx.qty < 0 && (tx.assetType === 'Cash' || tx.type === 'TRANSFER' || !tx.ticker)) {
            const note = (tx.raw?.['Note'] || '').toLowerCase();
            const paidFor = reports[note.match(/(?:skat|tax).*?(\d{4})/)?.[1]];
            if (paidFor) {
                paidFor[isAsk || note.includes('ask') ? 'paidAskTax' : 'paidTax'] += Math.abs(tx.qty * tx.fxRate);
            }
        } else if (tx.type === 'BUY') {
            const cost = dkk.trade + dkk.commission;
            if (!pos.firstBuyDate || tx.date < pos.firstBuyDate) pos.firstBuyDate = tx.date;
            if (Math.abs(pos.qty) < 0.001) pos.currentHoldingStartDate = tx.date;
            pos.qty += tx.qty;
            pos.totalBoughtDKK += cost;
            const pool = isInventory ? pos : shared;
            if (!isInventory) shared.qty += tx.qty;
            pool.cost += cost;
            pool.avg = pool.qty ? pool.cost / pool.qty : 0;
        } else if (tx.type === 'SELL') {
            const sellQty = Math.abs(tx.qty);
            const proceeds = dkk.trade - dkk.commission;
            pos.qty -= sellQty;
            pos.totalSoldDKK += proceeds;
            if (isInventory) {
                pos.cost -= sellQty * pos.avg;
            } else {
                const costBasis = sellQty * shared.avg;
                shared.qty -= sellQty;
                shared.cost -= costBasis;
                report.rubrik66 += proceeds - costBasis;
                report.breakdown.stocks.push({ date: dStr, ticker: tx.ticker, account: tx.account, qty: sellQty, gain: proceeds - costBasis, costBasis, proceeds });
            }
        }
    });

    Object.entries(portfolio).forEach(([key, pos]) => {
        if (!keyInfo[key]?.isInventory && sharedCost[pos.ticker]) {
            pos.avg = sharedCost[pos.ticker].avg;
            pos.cost = pos.qty * pos.avg;
        }
    });

    return { portfolio, keyInfo, tradesByYear };
};

/** Lagerbeskatning: ETFs and everything on the aktiesparekonto are taxed on the yearly change in value. */
const applyInventoryTaxation = (ctx, reports, { keyInfo, tradesByYear }) => {
    const inventory = Object.entries(keyInfo).filter(([, info]) => info.isInventory);
    const runningQty = {};

    ctx.years.forEach(year => {
        const report = reports[year];

        inventory.forEach(([key, { ticker, account, cur, isAsk }]) => {
            const valueOn = (qty, dateStr) => qty * ctx.getPrice(ticker, dateStr) * ctx.getFx(cur, dateStr);

            const primoQty = runningQty[key] || 0;
            const primoVal = valueOn(primoQty, `${year - 1}-12-31`);
            let ultimoQty = primoQty;
            let netFlows = 0;
            const transactions = [];

            (tradesByYear[year]?.[key] || []).forEach(tx => {
                ultimoQty += tx.qty;
                const dkk = ctx.toDkk(tx);
                const isBuy = tx.type === 'BUY';
                const amount = isBuy ? dkk.trade + dkk.commission : dkk.trade - dkk.commission;
                netFlows += isBuy ? amount : -amount;
                transactions.push({ date: getLocalISO(tx.date), type: isBuy ? 'Køb' : 'Salg', qty: Math.abs(tx.qty), amount });
            });
            runningQty[key] = ultimoQty;

            const ultimoVal = valueOn(ultimoQty, `${year}-12-31`);
            if (primoVal === 0 && ultimoVal === 0 && netFlows === 0) return;

            const gain = ultimoVal - primoVal - netFlows;
            if (isAsk) {
                report.askGain += gain;
            } else {
                report.rubrik38 += gain;
                report.breakdown.etfs.push({ ticker, account, gain, primoQty, primoVal, ultimoQty, ultimoVal, netFlows, transactions });
            }
        });
    });
};

/** Offsets gains with losses carried forward from earlier years and computes the tax for each year. */
const applyYearlyTax = (ctx, reports) => {
    let lossNormal = 0;
    let lossAsk = 0;

    const offset = (income, loss) => {
        if (income < 0) return { utilized: 0, carried: loss - income };
        const utilized = Math.min(loss, income);
        return { utilized, carried: loss - utilized };
    };

    ctx.years.forEach(year => {
        const r = reports[year];
        const income = shareIncomeOf(r);
        const normal = offset(income, lossNormal);
        const ask = offset(r.askGain, lossAsk);
        lossNormal = normal.carried;
        lossAsk = ask.carried;

        r.utilizedLossNormal = normal.utilized;
        r.carriedLossNormal = normal.carried;
        r.utilizedLossAsk = ask.utilized;
        r.carriedLossAsk = ask.carried;

        r.totalNormalTax = calculateDanishTax(Math.max(0, income - normal.utilized), getHouseholdTaxLimit(year, ctx.married));
        if (r.rubrik345 > 0) r.totalNormalTax += r.rubrik345 * CAPITAL_INCOME_TAX_RATE;
        r.askTax = Math.max(0, r.askGain - ask.utilized) * ASK_TAX_RATE;
    });
};

const compoundReturn = (multiplier, value, prevValue, flow, label) => {
    const adjustedStart = prevValue + flow * 0.5;
    if (adjustedStart <= 1) return multiplier;
    return multiplier * (1 + safeDailyReturn(value - prevValue - flow, adjustedStart, label));
};

/** Replays the portfolio day by day to produce the value, net value and time-weighted return graphs. */
const buildHistory = (ctx, reports, keyInfo) => {
    const { txs, today, getPrice, getFx, askAccount, married } = ctx;
    const startStr = getLocalISO(txs[0].date);
    const totalValueGraph = [{ date: startStr, value: 0, invested: 0, netValue: 0 }];
    const growthGraphData = [{ date: startStr, value: 0 }];
    const holdingGraphsByTicker = {};

    // Shares in ordinary depots share one average cost across accounts. Everything else has its own.
    const holdings = {};
    const costPools = {};
    const poolFor = (key, ticker) => costPools[keyInfo[key].isInventory ? key : ticker] ??= { qty: 0, cost: 0, taxCost: 0 };

    // Income so far this year, excluding gains that are still unrealized
    let realized = { normal: 0, ask: 0 };
    let txCursor = 0;
    let twr = 1;
    let prevValue = 0;
    let lastYear = null;
    let latestTax = null;

    const valueOf = (h, dStr) => h.qty * getPrice(h.ticker, dStr) * getFx(h.cur, dStr);

    /** Lagerbeskattede positions start each year at the value they ended the last one with. */
    const startTaxYear = (year) => {
        realized = { normal: 0, ask: 0 };
        Object.entries(holdings).forEach(([key, h]) => {
            if (keyInfo[key].isInventory) h.pool.taxCost = valueOf(h, `${year - 1}-12-31`);
        });
    };

    for (const d = new Date(txs[0].date); d <= today; d.setDate(d.getDate() + 1)) {
        const dStr = getLocalISO(d);
        const year = d.getFullYear();
        if (lastYear && year > lastYear) startTaxYear(year);
        lastYear = year;

        let dayFlow = 0;
        const tickerFlow = {};

        while (txCursor < txs.length && txs[txCursor].date <= d) {
            const tx = txs[txCursor++];
            const dkk = ctx.toDkk(tx);

            if (isTrade(tx)) {
                const key = positionKey(tx.ticker, tx.account);
                const h = holdings[key] ??= {
                    qty: 0, cur: tx.currency, ticker: tx.ticker, acc: tx.account, pool: poolFor(key, tx.ticker)
                };
                let flow;
                if (tx.type === 'BUY') {
                    flow = dkk.trade + dkk.commission;
                    h.pool.cost += flow;
                    h.pool.taxCost += flow;
                } else {
                    flow = -(dkk.trade - dkk.commission);
                    const share = h.pool.qty > 0 ? Math.abs(tx.qty) / h.pool.qty : 0;
                    realized[tx.account === askAccount ? 'ask' : 'normal'] += -flow - h.pool.taxCost * share;
                    h.pool.cost -= h.pool.cost * share;
                    h.pool.taxCost -= h.pool.taxCost * share;
                }
                h.qty += tx.qty;
                h.pool.qty += tx.qty;
                dayFlow += flow;
                tickerFlow[tx.ticker] = (tickerFlow[tx.ticker] || 0) + flow;
            } else if (tx.type === 'DIVIDEND') {
                dayFlow -= dkk.dividend - dkk.tax;
                realized[tx.account === askAccount ? 'ask' : 'normal'] += dkk.dividend;
            }
        }

        let value = 0;
        let invested = 0;
        let gainAsk = 0;
        let gainNormal = 0;
        const byTicker = {};

        Object.values(holdings).forEach(h => {
            if (Math.abs(h.qty) <= 0.0001) return;
            const posVal = valueOf(h, dStr);
            const share = h.pool.qty ? h.qty / h.pool.qty : 0;
            const cost = h.pool.cost * share;
            value += posVal;
            invested += cost;

            const gain = posVal - h.pool.taxCost * share;
            if (h.acc === askAccount) gainAsk += gain;
            else gainNormal += gain;

            const t = byTicker[h.ticker] ??= { value: 0, invested: 0 };
            t.value += posVal;
            t.invested += cost;
        });

        latestTax = {
            gainAsk,
            gainNormal,
            ...computeLiquidationBreakdown({
                currentVal: value,
                unrealizedGainNormal: gainNormal,
                unrealizedGainAsk: gainAsk,
                realizedIncomeNormal: realized.normal,
                realizedIncomeAsk: realized.ask,
                lossCarryForwardNormal: reports[year - 1]?.carriedLossNormal ?? 0,
                lossCarryForwardAsk: reports[year - 1]?.carriedLossAsk ?? 0,
                taxYear: year,
                married
            })
        };

        twr = compoundReturn(twr, value, prevValue, dayFlow, `portfolio on ${dStr}`);
        prevValue = value;

        if (twr !== 1 || value > 0) {
            totalValueGraph.push({ date: dStr, value, invested, netValue: latestTax.netValue });
            growthGraphData.push({ date: dStr, value: (twr - 1) * 100 });
        }

        Object.entries(byTicker).forEach(([ticker, t]) => {
            if (!t.value) return;
            const g = holdingGraphsByTicker[ticker] ??= { twr: 1, prev: 0, value: [], growth: [] };
            g.twr = compoundReturn(g.twr, t.value, g.prev, tickerFlow[ticker] || 0, `${ticker} on ${dStr}`);
            g.prev = t.value;
            g.value.push({ date: dStr, value: t.value, invested: t.invested });
            g.growth.push({ date: dStr, value: (g.twr - 1) * 100 });
        });
    }

    return { totalValueGraph, growthGraphData, holdingGraphsByTicker, latestTax };
};

const buildYearlyStats = (ctx, { totalValueGraph, growthGraphData }) => {
    const currentYear = ctx.today.getFullYear();
    const firstYear = parseInt(totalValueGraph[0].date.slice(0, 4), 10);
    const lastYear = parseInt(totalValueGraph.at(-1).date.slice(0, 4), 10);
    const firstFrom = (data, dateStr) => data.find(p => p.date >= dateStr);
    const lastInYear = (data, year) => data.findLast(p => p.date.startsWith(String(year)));

    const stats = [];
    for (let y = lastYear; y >= firstYear; y--) {
        const start = firstFrom(growthGraphData, `${y}-01-01`);
        const end = y === currentYear
            ? growthGraphData.at(-1)
            : firstFrom(growthGraphData, `${y}-12-31`) ?? lastInYear(growthGraphData, y);
        const yearReturn = start && end ? ((1 + end.value / 100) / (1 + start.value / 100) - 1) * 100 : 0;

        const startValue = (firstFrom(totalValueGraph, `${y - 1}-12-31`) ?? lastInYear(totalValueGraph, y - 1))?.value ?? 0;
        const endValue = (firstFrom(totalValueGraph, `${y}-12-31`) ?? (y === currentYear ? totalValueGraph.at(-1) : null))?.value ?? 0;

        let netInvested = 0;
        let flowIn = 0;
        let flowOut = 0;
        ctx.txs.filter(tx => tx.date.getFullYear() === y).forEach(tx => {
            const dkk = ctx.toDkk(tx);
            if (tx.type === 'BUY') netInvested += dkk.trade + dkk.commission;
            else if (tx.type === 'SELL') netInvested -= dkk.trade - dkk.commission;
            else if (tx.type === 'DIVIDEND') netInvested -= dkk.dividend - dkk.tax;

            if (tx.assetType === 'Cash' && tx.type !== 'DIVIDEND' && tx.type !== 'INTEREST') {
                const val = tx.qty * tx.fxRate;
                if (val > 0) flowIn += val;
                else flowOut += val;
            }
        });

        stats.push({
            year: y,
            return: yearReturn,
            flow: flowIn + flowOut,
            gainAbs: endValue - startValue - netInvested,
            breakdown: { in: flowIn, out: flowOut }
        });
    }
    return stats;
};

const summarize = (ctx, reports, { portfolio, keyInfo }, history, yearlyStats) => {
    const { latestTax } = history;
    let currentVal = 0;
    let costBasisTotal = 0;
    let unrealizedStockGain = 0;

    Object.entries(portfolio).forEach(([key, pos]) => {
        if (!isActivePosition(pos)) return;
        const val = pos.qty * ctx.getPrice(pos.ticker, ctx.todayStr) * ctx.getFx(pos.cur, ctx.todayStr);
        const cost = pos.qty * pos.avg;
        currentVal += val;
        costBasisTotal += cost;
        if (!keyInfo[key]?.isInventory) unrealizedStockGain += val - cost;
    });

    const netResult = history.totalValueGraph.at(-1).netValue;
    const currentTax = Math.max(0, currentVal - netResult);

    const totals = Object.values(reports).reduce((acc, r) => ({
        gain: acc.gain + shareIncomeOf(r) + r.rubrik345 + r.askGain,
        normalTax: acc.normalTax + r.totalNormalTax,
        askTax: acc.askTax + r.askTax,
        withheld: acc.withheld + r.withheldTax
    }), { gain: 0, normalTax: 0, askTax: 0, withheld: 0 });

    const allTimeGain = totals.gain + unrealizedStockGain;
    const totalHistoricTaxCost = totals.normalTax + totals.askTax;

    // This year's report already includes the ETFs' and aktiesparekonto's gain so far, so selling
    // everything today would only add the tax on shares.
    const year = ctx.today.getFullYear();
    const income = shareIncomeOf(reports[year]) - (reports[year - 1]?.carriedLossNormal ?? 0);
    const limit = getHouseholdTaxLimit(year, ctx.married);
    const taxOn = (amount) => calculateDanishTax(Math.max(0, amount), limit);
    const extraTaxIfSold = Math.max(0, taxOn(income + unrealizedStockGain) - taxOn(income));
    const totalTaxBurden = totalHistoricTaxCost + extraTaxIfSold;

    return {
        currentVal,
        currentTax,
        extraTaxIfSold,
        costBasisTotal,
        unrealizedStockGain,
        currentTaxBreakdown: {
            unrealizedGainAsk: latestTax?.gainAsk ?? 0,
            unrealizedGainNormal: latestTax?.gainNormal ?? 0,
            taxAsk: latestTax?.taxAsk ?? 0,
            taxNormal: latestTax?.taxNormal ?? 0
        },
        liquidation: {
            netResult,
            allTimeGain,
            lifetimeNetInvested: yearlyStats.reduce((sum, y) => sum + y.flow, 0),
            totalHistoricTaxCost,
            totalTaxBurden,
            effectiveTaxRate: allTimeGain > 0 ? (totalTaxBurden / allTimeGain) * 100 : 0,
            taxBreakdown: [
                { label: 'Skat betalt af udbytte', val: totals.withheld, icon: 'ph-coins', color: 'text-green-600', bg: 'bg-green-50' },
                { label: 'Skat af aktigevinster', val: Math.max(0, totals.normalTax - totals.withheld), icon: 'ph-receipt', color: 'text-blue-600', bg: 'bg-blue-50' },
                { label: 'ASK Skat', val: totals.askTax, icon: 'ph-piggy-bank', color: 'text-teal-600', bg: 'bg-teal-50' },
                { label: 'Urealiserede gevinster (aktier)', val: extraTaxIfSold, icon: 'ph-magic-wand', color: 'text-purple-600', bg: 'bg-purple-50', italic: true }
            ]
        }
    };
};

/** Pure calculation behind usePortfolioEngine. txs must be sorted by date (see rowsToTransactions). */
export function computePortfolio({ txs, marketData, settings, config, years, today = new Date() }) {
    if (!Array.isArray(txs) || txs.length === 0) return emptyResult();

    const ctx = createContext({ txs, marketData, settings, config, years, today });
    const reports = Object.fromEntries(ctx.years.map(y => [y, emptyReport()]));

    const positions = processTransactions(ctx, reports);
    applyInventoryTaxation(ctx, reports, positions);
    applyYearlyTax(ctx, reports);
    const history = buildHistory(ctx, reports, positions.keyInfo);
    const yearlyStats = buildYearlyStats(ctx, history);

    return {
        portfolio: positions.portfolio,
        reports,
        totalValueGraph: history.totalValueGraph,
        growthGraphData: history.growthGraphData,
        holdingGraphsByTicker: history.holdingGraphsByTicker,
        yearlyStats,
        ...summarize(ctx, reports, positions, history, yearlyStats)
    };
}
