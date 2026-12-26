import { TAX_LIMITS, calculateDanishTax } from './utils';

export const ASK_TAX_RATE = 0.17;
export const CAPITAL_INCOME_TAX_RATE = 0.42;

const LATEST_TAX_YEAR = Object.keys(TAX_LIMITS).sort().pop();

/** 27% bracket limit for a single person. Unknown years use the latest published limit. */
export const getTaxLimit = (year) => TAX_LIMITS[String(year)] ?? TAX_LIMITS[LATEST_TAX_YEAR];

export const getHouseholdTaxLimit = (year, married) => getTaxLimit(year) * (married ? 2 : 1);

/**
 * Tax due on unrealized gains if every position was sold today. See docs/LIQUIDATION_TAX.md.
 *
 * Income already realized this year has used part of the 27% bracket and any loss carried
 * forward, so the tax is the increase from adding the unrealized gain on top of it.
 */
export const computeLiquidationBreakdown = ({
    currentVal,
    unrealizedGainNormal,
    unrealizedGainAsk,
    realizedIncomeNormal = 0,
    realizedIncomeAsk = 0,
    lossCarryForwardNormal = 0,
    lossCarryForwardAsk = 0,
    taxYear,
    married = false
}) => {
    const baseNormal = Math.max(0, realizedIncomeNormal - lossCarryForwardNormal);
    const totalNormal = Math.max(baseNormal, realizedIncomeNormal - lossCarryForwardNormal + unrealizedGainNormal);
    const baseAsk = Math.max(0, realizedIncomeAsk - lossCarryForwardAsk);
    const totalAsk = Math.max(baseAsk, realizedIncomeAsk - lossCarryForwardAsk + unrealizedGainAsk);

    const limit = getHouseholdTaxLimit(taxYear, married);
    const taxableGainNormal = totalNormal - baseNormal;
    const taxableGainAsk = totalAsk - baseAsk;
    const taxNormal = calculateDanishTax(totalNormal, limit) - calculateDanishTax(baseNormal, limit);
    const taxAsk = taxableGainAsk * ASK_TAX_RATE;
    const totalTax = taxNormal + taxAsk;

    const deductions = [
        { label: 'Aktieindkomst', basis: taxableGainNormal, val: taxNormal },
        { label: 'ASK (17%)', basis: taxableGainAsk, val: taxAsk }
    ].filter(d => d.val > 0);

    return {
        grossValue: currentVal,
        taxableGainNormal,
        taxableGainAsk,
        taxNormal,
        taxAsk,
        totalTax,
        netValue: currentVal - totalTax,
        deductions
    };
};
