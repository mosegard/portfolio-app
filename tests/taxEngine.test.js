import { describe, it, expect } from 'vitest';
import { calculateDanishTax } from '../src/utils';
import { computeLiquidationBreakdown, getTaxLimit, ASK_TAX_RATE } from '../src/taxEngine';

// --- calculateDanishTax ---

describe('calculateDanishTax', () => {
  const limit = 61000; // 2024 limit for single

  it('returns 0 for zero or negative amounts', () => {
    expect(calculateDanishTax(0, limit)).toBe(0);
    expect(calculateDanishTax(-5000, limit)).toBe(0);
  });

  it('applies 27% for amounts within the limit', () => {
    expect(calculateDanishTax(50000, limit)).toBeCloseTo(50000 * 0.27);
    expect(calculateDanishTax(61000, limit)).toBeCloseTo(61000 * 0.27);
  });

  it('applies 27% below limit and 42% above limit', () => {
    const amount = 100000;
    const expected = (limit * 0.27) + ((amount - limit) * 0.42);
    expect(calculateDanishTax(amount, limit)).toBeCloseTo(expected);
  });

  it('handles very small amounts correctly', () => {
    expect(calculateDanishTax(1, limit)).toBeCloseTo(0.27);
  });

  it('handles amounts exactly at the boundary', () => {
    expect(calculateDanishTax(limit, limit)).toBeCloseTo(limit * 0.27);
    expect(calculateDanishTax(limit + 1, limit)).toBeCloseTo(limit * 0.27 + 0.42);
  });
});

// --- computeLiquidationBreakdown ---

describe('computeLiquidationBreakdown', () => {
  it('returns zero tax when there are no gains', () => {
    const result = computeLiquidationBreakdown({
      currentVal: 500000,
      unrealizedGainNormal: 0,
      unrealizedGainAsk: 0,
      taxYear: '2026',
    });
    expect(result.grossValue).toBe(500000);
    expect(result.totalTax).toBe(0);
    expect(result.netValue).toBe(500000);
    expect(result.deductions).toHaveLength(0);
  });

  it('returns zero tax when gains are negative (losses)', () => {
    const result = computeLiquidationBreakdown({
      currentVal: 300000,
      unrealizedGainNormal: -20000,
      unrealizedGainAsk: -5000,
      taxYear: '2026',
    });
    expect(result.totalTax).toBe(0);
    expect(result.netValue).toBe(300000);
    expect(result.taxableGainNormal).toBe(0);
    expect(result.taxableGainAsk).toBe(0);
  });

  it('computes ASK tax at 17% flat rate', () => {
    const result = computeLiquidationBreakdown({
      currentVal: 200000,
      unrealizedGainNormal: 0,
      unrealizedGainAsk: 50000,
      taxYear: '2026',
    });
    expect(result.taxAsk).toBeCloseTo(50000 * 0.17);
    expect(result.taxNormal).toBe(0);
    expect(result.totalTax).toBeCloseTo(8500);
    expect(result.netValue).toBeCloseTo(200000 - 8500);
    expect(result.deductions).toHaveLength(1);
    expect(result.deductions[0].label).toContain('ASK');
  });

  it('computes normal share income tax with progressive rates', () => {
    const limit = getTaxLimit('2026'); // 79400
    const gain = 150000; // exceeds limit
    const expectedTax = (limit * 0.27) + ((gain - limit) * 0.42);

    const result = computeLiquidationBreakdown({
      currentVal: 1000000,
      unrealizedGainNormal: gain,
      unrealizedGainAsk: 0,
      taxYear: '2026',
    });
    expect(result.taxNormal).toBeCloseTo(expectedTax);
    expect(result.taxAsk).toBe(0);
    expect(result.netValue).toBeCloseTo(1000000 - expectedTax);
    expect(result.deductions).toHaveLength(1);
    expect(result.deductions[0].label).toContain('Aktieindkomst');
  });

  it('applies loss carryforward to reduce taxable ASK gain', () => {
    const result = computeLiquidationBreakdown({
      currentVal: 200000,
      unrealizedGainNormal: 0,
      unrealizedGainAsk: 30000,
      lossCarryForwardAsk: 10000,
      taxYear: '2026',
    });
    expect(result.taxableGainAsk).toBe(20000);
    expect(result.taxAsk).toBeCloseTo(20000 * 0.17);
  });

  it('applies loss carryforward to reduce taxable normal gain', () => {
    const result = computeLiquidationBreakdown({
      currentVal: 500000,
      unrealizedGainNormal: 80000,
      unrealizedGainAsk: 0,
      lossCarryForwardNormal: 30000,
      taxYear: '2026',
    });
    expect(result.taxableGainNormal).toBe(50000);
    expect(result.taxNormal).toBeCloseTo(50000 * 0.27); // below 79400 limit
  });

  it('loss carryforward exceeding gain results in zero tax', () => {
    const result = computeLiquidationBreakdown({
      currentVal: 500000,
      unrealizedGainNormal: 20000,
      unrealizedGainAsk: 5000,
      lossCarryForwardNormal: 50000,
      lossCarryForwardAsk: 10000,
      taxYear: '2026',
    });
    expect(result.taxableGainNormal).toBe(0);
    expect(result.taxableGainAsk).toBe(0);
    expect(result.totalTax).toBe(0);
    expect(result.netValue).toBe(500000);
  });

  it('doubles tax limit when married', () => {
    const limit = getTaxLimit('2026'); // 79400
    const gain = 100000; // within doubled limit (158800)

    const single = computeLiquidationBreakdown({
      currentVal: 500000,
      unrealizedGainNormal: gain,
      unrealizedGainAsk: 0,
      taxYear: '2026',
      married: false,
    });

    const married = computeLiquidationBreakdown({
      currentVal: 500000,
      unrealizedGainNormal: gain,
      unrealizedGainAsk: 0,
      taxYear: '2026',
      married: true,
    });

    // Single: gain exceeds limit → some at 42%
    expect(single.taxNormal).toBeCloseTo((limit * 0.27) + ((gain - limit) * 0.42));
    // Married: gain within doubled limit → all at 27%
    expect(married.taxNormal).toBeCloseTo(gain * 0.27);
    // Married pays less
    expect(married.taxNormal).toBeLessThan(single.taxNormal);
  });

  it('combines ASK and normal tax correctly', () => {
    const limit = getTaxLimit('2026');
    const result = computeLiquidationBreakdown({
      currentVal: 1000000,
      unrealizedGainNormal: 200000,
      unrealizedGainAsk: 100000,
      taxYear: '2026',
    });

    const expectedNormal = (limit * 0.27) + ((200000 - limit) * 0.42);
    const expectedAsk = 100000 * 0.17;

    expect(result.taxNormal).toBeCloseTo(expectedNormal);
    expect(result.taxAsk).toBeCloseTo(expectedAsk);
    expect(result.totalTax).toBeCloseTo(expectedNormal + expectedAsk);
    expect(result.netValue).toBeCloseTo(1000000 - expectedNormal - expectedAsk);
    expect(result.deductions).toHaveLength(2);
  });

  it('netValue identity: grossValue - totalTax = netValue', () => {
    const scenarios = [
      { currentVal: 500000, unrealizedGainNormal: 100000, unrealizedGainAsk: 50000 },
      { currentVal: 0, unrealizedGainNormal: 0, unrealizedGainAsk: 0 },
      { currentVal: 1000000, unrealizedGainNormal: 0, unrealizedGainAsk: 200000 },
      { currentVal: 750000, unrealizedGainNormal: -10000, unrealizedGainAsk: 30000 },
    ];

    scenarios.forEach(params => {
      const result = computeLiquidationBreakdown({ ...params, taxYear: '2026' });
      expect(result.netValue).toBeCloseTo(result.grossValue - result.totalTax);
    });
  });

  it('deductions sum equals totalTax', () => {
    const result = computeLiquidationBreakdown({
      currentVal: 800000,
      unrealizedGainNormal: 120000,
      unrealizedGainAsk: 60000,
      taxYear: '2026',
    });
    const deductionSum = result.deductions.reduce((acc, d) => acc + d.val, 0);
    expect(deductionSum).toBeCloseTo(result.totalTax);
  });
});

// --- getTaxLimit ---

describe('getTaxLimit', () => {
  it('returns known limits for specific years', () => {
    expect(getTaxLimit('2026')).toBe(79400);
    expect(getTaxLimit('2025')).toBe(67500);
    expect(getTaxLimit('2024')).toBe(61000);
  });

  it('falls back to 2026 limit for unknown years', () => {
    expect(getTaxLimit('2030')).toBe(79400);
    expect(getTaxLimit('1990')).toBe(79400);
  });
});
