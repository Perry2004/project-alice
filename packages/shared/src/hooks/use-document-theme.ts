import { useLayoutEffect, useSyncExternalStore } from 'react';

type ResolvedTheme = 'light' | 'dark';
export type ThemePreference = ResolvedTheme | 'system';

const colorScheme = '(prefers-color-scheme: dark)';

function systemTheme(): ResolvedTheme {
	return window.matchMedia(colorScheme).matches ? 'dark' : 'light';
}

function subscribe(onChange: () => void) {
	const query = window.matchMedia(colorScheme);
	query.addEventListener('change', onChange);
	return () => query.removeEventListener('change', onChange);
}

// Both apps call this before mounting React to avoid a flash of the wrong theme.
export function applyTheme(preference: ThemePreference) {
	const resolved = preference === 'system' ? systemTheme() : preference;
	const { classList } = document.documentElement;
	classList.toggle('dark', resolved === 'dark');
	classList.toggle('light', resolved === 'light');
}

export function useDocumentTheme(preference: ThemePreference) {
	const system = useSyncExternalStore(
		subscribe,
		systemTheme,
		() => 'light' as const,
	);
	const resolved = preference === 'system' ? system : preference;
	useLayoutEffect(() => applyTheme(resolved), [resolved]);
	return resolved;
}
