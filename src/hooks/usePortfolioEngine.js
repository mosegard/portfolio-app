import { useMemo } from 'react';
import { computePortfolio } from '../engine/portfolioEngine';

export default function usePortfolioEngine(txs, marketData, settings, config, years) {
    return useMemo(
        () => computePortfolio({ txs, marketData, settings, config, years }),
        [txs, marketData, settings, config, years]
    );
}
