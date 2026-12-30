export type TrafficStageId =
	'microvm' | 'gateway' | 'state' | 'clock' | 'observability';

export interface Selection {
	activeStage: TrafficStageId;
	onSelectStage: (stage: TrafficStageId) => void;
}

export const nodes = {
	microvm: {
		label: 'Real microVM',
		stage: 'microvm',
		light: '#473ca8',
		dark: '#aaa1ff',
	},
	gateway: {
		label: 'Host gateway',
		stage: 'gateway',
		light: '#126193',
		dark: '#57daff',
	},
	clock: {
		label: 'World clock',
		stage: 'clock',
		light: '#a96b1d',
		dark: '#efba60',
	},
	generate: {
		label: 'Generate / augment',
		stage: 'state',
		light: '#ad580e',
		dark: '#ffbb50',
	},
	web: {
		label: 'Passthrough',
		stage: 'gateway',
		light: '#06756d',
		dark: '#31edd0',
	},
	block: {
		label: 'Blocked',
		stage: 'gateway',
		light: '#aa243e',
		dark: '#ff637a',
	},
	trace: {
		label: 'Trace viewer',
		stage: 'observability',
		light: '#156a80',
		dark: '#46c9e3',
	},
} as const;

export type NodeId = keyof typeof nodes;
type Location = [x: number, y: number];
type Placement = [
	x: number,
	y: number,
	radius: number,
	labelX: number,
	labelY: number,
];
type Arc = [Location, Location, Location, Location];

export interface Route {
	branch: NodeId;
	path: Arc;
	returning?: boolean;
}

interface Layout {
	width: number;
	height: number;
	placements: Record<NodeId, Placement>;
	routes: Route[];
}

// Design coordinates are shared by the camera, the keyboard-accessible labels
// and the non-WebGL diagram. Return lanes run from the destination back to the VM.
export const landscape: Layout = {
	width: 1100,
	height: 452,
	placements: {
		microvm: [143, 203, 68, 143, 83],
		gateway: [482, 203, 88, 482, 77],
		clock: [311, 92, 36, 311, 34],
		generate: [814, 90, 51, 891, 90],
		web: [814, 225, 50, 891, 225],
		block: [814, 358, 47, 891, 358],
		trace: [312, 364, 129, 312, 411],
	},
	routes: [
		{
			branch: 'microvm',
			path: [
				[194, 191],
				[271, 167],
				[342, 167],
				[424, 191],
			],
		},
		{
			branch: 'microvm',
			returning: true,
			path: [
				[424, 220],
				[341, 242],
				[271, 242],
				[192, 220],
			],
		},
		{
			branch: 'generate',
			path: [
				[531, 173],
				[615, 149],
				[624, 65],
				[814, 78],
			],
		},
		{
			branch: 'generate',
			returning: true,
			path: [
				[814, 96],
				[649, 85],
				[613, 173],
				[534, 190],
			],
		},
		{
			branch: 'web',
			path: [
				[545, 197],
				[630, 186],
				[709, 208],
				[789, 212],
			],
		},
		{
			branch: 'web',
			returning: true,
			path: [
				[789, 239],
				[702, 244],
				[651, 216],
				[544, 217],
			],
		},
		{
			branch: 'block',
			path: [
				[537, 235],
				[648, 256],
				[647, 357],
				[771, 357],
			],
		},
		{
			branch: 'clock',
			path: [
				[342, 99],
				[404, 102],
				[380, 127],
				[441, 157],
			],
		},
		{
			branch: 'trace',
			path: [
				[143, 254],
				[143, 333],
				[126, 364],
				[187, 364],
			],
		},
		{
			branch: 'trace',
			path: [
				[482, 272],
				[482, 326],
				[503, 364],
				[437, 364],
			],
		},
	],
};

export const portrait: Layout = {
	width: 390,
	height: 484,
	placements: {
		microvm: [88, 94, 42, 88, 25],
		gateway: [225, 222, 56, 233, 143],
		clock: [300, 74, 30, 300, 25],
		generate: [65, 380, 35, 65, 444],
		web: [195, 380, 34, 195, 444],
		block: [325, 380, 32, 325, 444],
		trace: [80, 234, 52, 80, 271],
	},
	routes: [
		{
			branch: 'microvm',
			path: [
				[115, 82],
				[169, 87],
				[142, 162],
				[192, 185],
			],
		},
		{
			branch: 'microvm',
			returning: true,
			path: [
				[189, 203],
				[128, 189],
				[152, 119],
				[111, 110],
			],
		},
		{
			branch: 'generate',
			path: [
				[198, 244],
				[163, 305],
				[53, 282],
				[61, 371],
			],
		},
		{
			branch: 'generate',
			returning: true,
			path: [
				[70, 373],
				[72, 299],
				[171, 318],
				[212, 250],
			],
		},
		{
			branch: 'web',
			path: [
				[222, 248],
				[220, 306],
				[187, 298],
				[187, 360],
			],
		},
		{
			branch: 'web',
			returning: true,
			path: [
				[203, 360],
				[205, 302],
				[237, 312],
				[237, 248],
			],
		},
		{
			branch: 'block',
			path: [
				[245, 244],
				[266, 300],
				[325, 297],
				[325, 350],
			],
		},
		{
			branch: 'clock',
			path: [
				[300, 99],
				[329, 128],
				[310, 174],
				[260, 186],
			],
		},
		{
			branch: 'trace',
			path: [
				[73, 126],
				[71, 183],
				[25, 173],
				[30, 234],
			],
		},
		{
			branch: 'trace',
			path: [
				[181, 220],
				[153, 220],
				[152, 234],
				[131, 234],
			],
		},
	],
};

export function isFocused(id: NodeId, stage: TrafficStageId) {
	return nodes[id].stage === stage && id !== 'block' && id !== 'web';
}

export const nodeIds = Object.keys(nodes) as NodeId[];
