import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type AppMode = 'runs' | 'worlds';
export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';
export type RunTab = 'trace' | 'world-pages';
export type WorldTab =
	'seed-pages' | 'home-files' | 'lore' | 'enchant-trace' | 'raw-yaml';
export type RawSource = 'bundle' | 'world' | 'enchant';

export function getSystemTheme(): ResolvedTheme {
	if (typeof window === 'undefined') return 'light';
	return window.matchMedia('(prefers-color-scheme: dark)').matches
		? 'dark'
		: 'light';
}

export function resolveTheme(pref: ThemePreference): ResolvedTheme {
	return pref === 'system' ? getSystemTheme() : pref;
}

interface UiStore {
	theme: ThemePreference;
	resolvedTheme: ResolvedTheme;
	mode: AppMode;
	selectedRunId: string | null;
	selectedWorldName: string | null;
	worldFilter: string | null;

	runActiveTab: RunTab;
	runShowThinking: boolean;
	runShowTools: boolean;
	runShowSystem: boolean;
	runExpandAll: boolean | null;
	runStickToBottom: boolean;

	worldActiveTab: WorldTab;
	worldRawSource: RawSource;
	enchantShowThinking: boolean;
	enchantShowTools: boolean;
	enchantExpandAll: boolean | null;
	enchantStickToBottom: boolean;

	setTheme: (theme: ThemePreference) => void;
	setResolvedTheme: (resolved: ResolvedTheme) => void;
	setMode: (mode: AppMode) => void;
	setSelectedRunId: (id: string | null) => void;
	setSelectedWorldName: (name: string | null) => void;
	setWorldFilter: (world: string | null) => void;

	setRunActiveTab: (tab: RunTab) => void;
	setRunShowThinking: (show: boolean) => void;
	setRunShowTools: (show: boolean) => void;
	setRunShowSystem: (show: boolean) => void;
	toggleRunExpandAll: () => void;
	setRunStickToBottom: (stick: boolean) => void;

	setWorldActiveTab: (tab: WorldTab) => void;
	setWorldRawSource: (source: RawSource) => void;
	setEnchantShowThinking: (show: boolean) => void;
	setEnchantShowTools: (show: boolean) => void;
	toggleEnchantExpandAll: () => void;
	setEnchantStickToBottom: (stick: boolean) => void;
}

export const useUiStore = create<UiStore>()(
	persist(
		(set) => ({
			theme: 'system',
			resolvedTheme: getSystemTheme(),
			mode: 'runs',
			selectedRunId: null,
			selectedWorldName: null,
			worldFilter: null,

			runActiveTab: 'trace',
			runShowThinking: true,
			runShowTools: true,
			runShowSystem: true,
			runExpandAll: null,
			runStickToBottom: true,

			worldActiveTab: 'seed-pages',
			worldRawSource: 'bundle',
			enchantShowThinking: true,
			enchantShowTools: true,
			enchantExpandAll: null,
			enchantStickToBottom: true,

			setTheme: (theme) => set({ theme, resolvedTheme: resolveTheme(theme) }),
			setResolvedTheme: (resolvedTheme) => set({ resolvedTheme }),
			setMode: (mode) => set({ mode }),
			setSelectedRunId: (selectedRunId) => set({ selectedRunId }),
			setSelectedWorldName: (selectedWorldName) => set({ selectedWorldName }),
			setWorldFilter: (worldFilter) => set({ worldFilter }),

			setRunActiveTab: (runActiveTab) => set({ runActiveTab }),
			setRunShowThinking: (runShowThinking) => set({ runShowThinking }),
			setRunShowTools: (runShowTools) => set({ runShowTools }),
			setRunShowSystem: (runShowSystem) => set({ runShowSystem }),
			toggleRunExpandAll: () =>
				set((s) => ({ runExpandAll: s.runExpandAll !== true })),
			setRunStickToBottom: (runStickToBottom) => set({ runStickToBottom }),

			setWorldActiveTab: (worldActiveTab) => set({ worldActiveTab }),
			setWorldRawSource: (worldRawSource) => set({ worldRawSource }),
			setEnchantShowThinking: (enchantShowThinking) =>
				set({ enchantShowThinking }),
			setEnchantShowTools: (enchantShowTools) => set({ enchantShowTools }),
			toggleEnchantExpandAll: () =>
				set((s) => ({ enchantExpandAll: s.enchantExpandAll !== true })),
			setEnchantStickToBottom: (enchantStickToBottom) =>
				set({ enchantStickToBottom }),
		}),
		{
			name: 'alice-viewer-ui',
			partialize: ({
				resolvedTheme: _,
				runExpandAll: __,
				enchantExpandAll: ___,
				...persisted
			}) => persisted,
			onRehydrateStorage: () => (state) => {
				if (state) {
					state.setResolvedTheme(resolveTheme(state.theme));
				}
			},
		},
	),
);
