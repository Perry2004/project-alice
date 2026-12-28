import { useEffect } from 'react';
import {
	getSystemTheme,
	type ResolvedTheme,
	resolveTheme,
	type ThemePreference,
	useUiStore,
} from '@/lib/store';

export const THEME_CYCLE: readonly ThemePreference[] = [
	'system',
	'light',
	'dark',
];

export function applyResolvedTheme(resolved: ResolvedTheme) {
	const root = document.documentElement;
	root.classList.remove('light', 'dark');
	root.classList.add(resolved);
}

/**
 * Apply the persisted theme synchronously before the first React render.
 */
export function initTheme() {
	applyResolvedTheme(resolveTheme(useUiStore.getState().theme));
}

export function useThemeSync() {
	const theme = useUiStore((s) => s.theme);
	const setTheme = useUiStore((s) => s.setTheme);
	const resolvedTheme = useUiStore((s) => s.resolvedTheme);
	const setResolvedTheme = useUiStore((s) => s.setResolvedTheme);

	useEffect(() => {
		const resolved = resolveTheme(theme);
		if (resolved !== resolvedTheme) setResolvedTheme(resolved);
		applyResolvedTheme(resolved);
	}, [theme, resolvedTheme, setResolvedTheme]);

	useEffect(() => {
		if (theme !== 'system') return;
		const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
		const handleChange = () => {
			const resolved = getSystemTheme();
			setResolvedTheme(resolved);
			applyResolvedTheme(resolved);
		};
		mediaQuery.addEventListener('change', handleChange);
		return () => mediaQuery.removeEventListener('change', handleChange);
	}, [theme, setResolvedTheme]);

	const nextTheme =
		THEME_CYCLE[(THEME_CYCLE.indexOf(theme) + 1) % THEME_CYCLE.length] ??
		'system';

	return { theme, resolvedTheme, nextTheme, setTheme };
}
