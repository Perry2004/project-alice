export type TraceArtifact = 'world.json' | 'bundle.json' | 'world.yaml';

export interface TraceRunEntry {
	slug: string;
	runId: string;
	model: string;
	worldModel: string;
	decisionModel: string;
	thinking: string;
	turnCount: number;
	userTurns: number;
	toolCallCount: number;
	worldPagesCount: number;
	// Older archives have a single date on the story and no file inventory.
	createdAt?: string;
	artifacts?: TraceArtifact[];
}

export interface TraceStory {
	id: string;
	world: string;
	title: string;
	date?: string;
	premise?: string;
	runs: TraceRunEntry[];
}

export interface TracesManifest {
	version: 1;
	generatedAt: string;
	stories: TraceStory[];
}
