// Replay the original G3 oracle, relocating only the old checkout paths to the installed artifact and fixture.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const fixture =
	join(root, 'docs/evidence/G2/fixture').replaceAll('\\', '/') + '/';
const installed = join(resolve(process.argv[2]), 'package.json').replaceAll(
	'\\',
	'/'
);
const oldRoot = 'C:/Users/RZ1/Desktop/RZ/260927-VCT-Trading/';
const historical = readFileSync(
	join(root, 'docs/evidence/G3/verifier/v2-poison-verify.mjs'),
	'utf8'
);
const adapted = historical
	.replace(oldRoot + 'packages/trading-kit/package.json', installed)
	.replace(oldRoot + 'docs/evidence/G2/fixture/', fixture);
assert(!adapted.includes(oldRoot));
const scratch = mkdtempSync(join(tmpdir(), 'vtrade-poison-'));
const path = join(scratch, 'verify.mjs');
writeFileSync(path, adapted);
execFileSync(process.execPath, [path], { cwd: scratch, windowsHide: true });
const results = JSON.parse(
	readFileSync(join(scratch, 'v2-poison-verify-results.json'))
);
const { baseline, alternate, ownVariantC, midHistoryD } = results.potency;
assert.notEqual(baseline.fullHistoryMax, alternate.fullHistoryMax);
assert.notEqual(baseline.sma20Final, alternate.sma20Final);
assert.notEqual(baseline.fullHistoryMax, ownVariantC.fullHistoryMax);
assert.notEqual(baseline.fullHistoryMax, midHistoryD.fullHistoryMax);
assert.equal(results.rows.length, 9);
for (const row of results.rows) {
	if (row.block === 'committed-pair+variantC') {
		assert(
			row.statusA === 'succeeded' &&
				row.statusB === 'succeeded' &&
				row.statusC === 'succeeded'
		);
		assert(
			row.identicalBaselineVsAlternate &&
				row.identicalBaselineVsOwnVariantC &&
				row.oracleAllBarsMatch
		);
	} else if (row.block === 'mid-history-mutation-D') {
		assert(
			row.identicalAtEarlierHorizon &&
				row.naiveDiffersAtLaterHorizon_whenHistorySeesMutation
		);
		assert(row.naiveFullHistoryPotency_atEarlierHorizon.responds);
	} else {
		assert.equal(row.block, 'gaps-in-capped-history');
		assert.equal(row.status, 'succeeded');
		assert.equal(row.barsInRun, row.oracleBars);
		assert.equal(row.scriptMax, row.oracleMax);
		assert(row.unavailable.length);
	}
}
console.log(JSON.stringify(results, null, 2));
