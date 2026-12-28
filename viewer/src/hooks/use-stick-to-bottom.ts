import { useCallback, useEffect, useRef, useState } from 'react';

const DEFAULT_THRESHOLD_PX = 64;

/**
 * Tracks scroll position for a ScrollArea viewport, exposes a reactive
 * `showScrollToBottom` flag (when scrolled up away from the bottom),
 * and when `autoFollow` is true keeps the viewport pinned to the bottom
 * as content grows.
 */
export function useStickToBottom(
	autoFollow: boolean,
	options?: {
		stick?: boolean;
		onStickChange?: (stick: boolean) => void;
		threshold?: number;
	},
) {
	const threshold = options?.threshold ?? DEFAULT_THRESHOLD_PX;
	const stickRef = useRef(options?.stick ?? true);
	stickRef.current = options?.stick ?? true;
	const viewportRef = useRef<HTMLDivElement>(null);
	const contentRef = useRef<HTMLDivElement>(null);
	const isAtBottomRef = useRef(stickRef.current);
	const onStickChangeRef = useRef(options?.onStickChange);
	onStickChangeRef.current = options?.onStickChange;
	const [showScrollToBottom, setShowScrollToBottom] = useState(false);

	const updateStick = useCallback((next: boolean, persistChange: boolean) => {
		const changed = isAtBottomRef.current !== next;
		isAtBottomRef.current = next;
		if (persistChange && changed) {
			onStickChangeRef.current?.(next);
		}
	}, []);

	const scrollToBottom = useCallback(
		(behavior: ScrollBehavior = 'auto') => {
			const viewport = viewportRef.current;
			if (!viewport) return;
			updateStick(true, true);
			setShowScrollToBottom(false);
			viewport.scrollTo({ top: viewport.scrollHeight, behavior });
		},
		[updateStick],
	);

	useEffect(() => {
		const viewport = viewportRef.current;
		const content = contentRef.current;
		if (!viewport || !content) return;

		const prevOverflowAnchor = viewport.style.overflowAnchor;
		if (autoFollow) {
			viewport.style.overflowAnchor = 'none';
		}

		let lastScrollTop = viewport.scrollTop;
		let lastScrollHeight = viewport.scrollHeight;
		let rafId: number | null = null;

		const distanceFromBottom = () =>
			viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;

		const syncButton = () => {
			const hasOverflow = viewport.scrollHeight - viewport.clientHeight > 120;
			const shouldShow = hasOverflow && !isAtBottomRef.current;
			setShowScrollToBottom((prev) =>
				prev === shouldShow ? prev : shouldShow,
			);
		};

		const pinToBottom = () => {
			viewport.scrollTop = viewport.scrollHeight;
			lastScrollTop = viewport.scrollTop;
			lastScrollHeight = viewport.scrollHeight;
			syncButton();
		};

		const schedulePin = () => {
			if (!autoFollow || !isAtBottomRef.current) {
				syncButton();
				return;
			}
			pinToBottom();
			if (rafId !== null) cancelAnimationFrame(rafId);
			rafId = requestAnimationFrame(() => {
				rafId = null;
				if (isAtBottomRef.current) pinToBottom();
			});
		};

		if (autoFollow) {
			isAtBottomRef.current = stickRef.current;
			if (stickRef.current) {
				schedulePin();
			} else {
				syncButton();
			}
		} else {
			isAtBottomRef.current = distanceFromBottom() <= threshold;
			syncButton();
		}

		const onScroll = () => {
			const { scrollTop, scrollHeight } = viewport;
			const distance = distanceFromBottom();
			const scrolledUp = scrollTop < lastScrollTop - 2;
			const contentGrew = scrollHeight > lastScrollHeight;

			if (scrolledUp && distance > threshold) {
				updateStick(false, autoFollow);
			} else if (distance <= threshold) {
				updateStick(true, autoFollow);
			} else if (autoFollow && contentGrew && isAtBottomRef.current) {
				pinToBottom();
				return;
			} else if (!autoFollow && distance > threshold) {
				updateStick(false, false);
			}

			lastScrollTop = scrollTop;
			lastScrollHeight = scrollHeight;
			syncButton();
		};

		viewport.addEventListener('scroll', onScroll, { passive: true });

		const observer = new ResizeObserver(() => {
			schedulePin();
		});
		observer.observe(content);

		return () => {
			viewport.removeEventListener('scroll', onScroll);
			observer.disconnect();
			if (rafId !== null) cancelAnimationFrame(rafId);
			if (autoFollow) {
				viewport.style.overflowAnchor = prevOverflowAnchor;
			}
		};
	}, [autoFollow, threshold, updateStick]);

	return { viewportRef, contentRef, showScrollToBottom, scrollToBottom };
}
