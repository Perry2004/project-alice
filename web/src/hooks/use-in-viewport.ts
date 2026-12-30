import { type RefObject, useEffect, useState } from 'react';

export function useInViewport(
	ref: RefObject<Element | null>,
	rootMargin = '120px',
): boolean {
	const [inView, setInView] = useState(true);

	useEffect(() => {
		const el = ref.current;
		if (!el || typeof IntersectionObserver === 'undefined') return;
		const observer = new IntersectionObserver(
			(entries) => {
				const entry = entries[0];
				if (entry) setInView(entry.isIntersecting);
			},
			{ rootMargin, threshold: 0.01 },
		);
		observer.observe(el);
		return () => observer.disconnect();
	}, [ref, rootMargin]);

	return inView;
}
