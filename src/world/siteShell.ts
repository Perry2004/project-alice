function escapeHtml(text: string): string {
	return text
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;');
}

export function applySiteShell(
	shell: string,
	{ title, content }: { title?: string; content: string },
): string {
	const safeTitle = title ? escapeHtml(title) : '';
	// Fill every title and only the first body slot, without rescanning inserted text.
	let bodyInserted = false;
	return shell.replace(/\{\{(?:TITLE|CONTENT)\}\}/g, (slot) => {
		if (slot === '{{TITLE}}') return safeTitle;
		if (bodyInserted) return slot;
		bodyInserted = true;
		return content;
	});
}
