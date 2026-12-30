import { Component, type ReactNode, Suspense, useState } from 'react';

interface BoundaryProps {
	children: ReactNode;
	fallback: ReactNode;
}

class SceneErrorBoundary extends Component<BoundaryProps> {
	state = { failed: false };

	static getDerivedStateFromError() {
		return { failed: true };
	}

	override render() {
		return this.state.failed ? this.props.fallback : this.props.children;
	}
}

let supported: boolean | undefined;

function supportsWebGL2() {
	if (typeof document === 'undefined') return false;
	if (supported === undefined) {
		try {
			supported = !!document.createElement('canvas').getContext('webgl2');
		} catch {
			supported = false;
		}
	}
	return supported;
}

export function SceneBoundary({ children, fallback }: BoundaryProps) {
	const [available] = useState(supportsWebGL2);
	if (!available) return fallback;

	return (
		<SceneErrorBoundary fallback={fallback}>
			<Suspense fallback={fallback}>{children}</Suspense>
		</SceneErrorBoundary>
	);
}
