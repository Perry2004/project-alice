import { applyTheme, type ThemePreference } from '@alice/shared';
import { useState } from 'react';

const STORAGE_KEY = 'alice-web-theme';

function getStoredThemePreference(): ThemePreference {
	try {
		const saved = window.localStorage.getItem(STORAGE_KEY);
		if (saved === 'light' || saved === 'dark') return saved;
	} catch {
		// Browsers can disable local storage.
	}
	return 'system';
}

export function initTheme() {
	applyTheme(getStoredThemePreference());
}

export function useTheme() {
	const [theme, setPreference] = useState(getStoredThemePreference);
	function setTheme(next: ThemePreference) {
		setPreference(next);
		try {
			window.localStorage.setItem(STORAGE_KEY, next);
		} catch {
			// Keep the chosen theme for this session.
		}
	}
	return { theme, setTheme };
}
