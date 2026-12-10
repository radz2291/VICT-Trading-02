export interface ChartPresentation {
	background: string;
	text: string;
	grid: string;
	border: string;
	rise: string;
	fall: string;
	level: string;
	selected: string;
	overlay: string;
	fontFamily: string;
	fontSize: number;
	precision: number;
	minMove: number;
	locale: string;
	/** Crosshair time label. The chart accepts UTC epoch seconds. */
	formatTime?: (time: number) => string;
}

export const defaultChartPresentation: Readonly<ChartPresentation> =
	Object.freeze({
		background: '#101418',
		text: '#d6e2f0',
		grid: '#1c232b',
		border: '#2b2b43',
		rise: '#2f9e63',
		fall: '#d05050',
		level: '#e0c96b',
		selected: '#ffd54a',
		overlay: '#5396df',
		fontFamily: 'system-ui, sans-serif',
		fontSize: 12,
		precision: 2,
		minMove: 0.01,
		locale: 'en-GB'
	});
