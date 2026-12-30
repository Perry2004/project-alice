// Keep the framework and shared renderers cacheable when application code changes.
export function sharedUiChunk(id: string) {
	if (
		id.includes('/node_modules/react-dom/') ||
		id.includes('/node_modules/react/')
	)
		return 'react';
	if (id.includes('/node_modules/@base-ui/')) return 'base-ui';
	if (
		id.includes('/node_modules/react-markdown/') ||
		id.includes('/node_modules/remark-gfm/')
	)
		return 'markdown';
}
