import { createReplayClock } from './clock.js';
import { assertGranularity, createDataSession } from './data.js';
import type { BarsSource, Granularity, InstrumentRules } from './types.js';

/** Snapshot at an explicit market close. The caller selects the current/replay cutoff. */
export function readMarketFrame(options: {
	source: BarsSource;
	rules: InstrumentRules;
	asOf: number;
	granularity: Granularity;
}) {
	const { source, rules, asOf, granularity } = options;
	const clock = createReplayClock({ start: asOf, horizon: asOf });
	if (source.bars.length === 0) {
		assertGranularity(rules.baseTimeframe, granularity);
		return {
			symbol: rules.symbol,
			granularity,
			servedUntil: asOf,
			bars: [],
			missing: [],
			status: 'empty-source' as const
		};
	}
	const session = createDataSession({ source, rules, clock });
	const result = session.bars({ granularity });
	return {
		symbol: result.symbol,
		granularity,
		servedUntil: result.servedUntil,
		bars: result.bars,
		missing: session.availabilityAt(),
		status: result.bars.length
			? ('available' as const)
			: ('no-complete-bars' as const)
	};
}
