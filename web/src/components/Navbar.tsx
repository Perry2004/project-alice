import { ProjectWordmark, ThemeSwitcher } from '@alice/shared';
import { Button } from '@alice/shared/components/ui/button';
import { Github } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useTheme } from '@/hooks/use-theme.ts';

export function Navbar() {
	const location = useLocation();
	const { theme, setTheme } = useTheme();

	const isHome = location.pathname === '/';
	const isTraces =
		location.pathname === '/traces' || location.pathname.startsWith('/run/');

	return (
		<header className="sticky top-0 z-40 border-b border-border/70 bg-background/85 backdrop-blur-md wonderland-header-rule">
			<div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
				<Link to="/" className="inline-flex no-underline">
					<ProjectWordmark />
				</Link>

				<nav className="flex items-center gap-1 sm:gap-2">
					<Button
						render={<Link to="/" />}
						nativeButton={false}
						variant={isHome ? 'secondary' : 'ghost'}
						size="sm"
						className="hidden text-xs min-[400px]:inline-flex sm:text-sm"
					>
						Overview
					</Button>
					<Button
						render={<Link to="/traces" />}
						nativeButton={false}
						variant={isTraces ? 'secondary' : 'ghost'}
						size="sm"
						className="text-xs sm:text-sm"
					>
						Traces
					</Button>
					<Button
						render={
							<a
								href="https://github.com/Perry2004/project-alice"
								target="_blank"
								rel="noopener noreferrer"
							/>
						}
						aria-label="GitHub"
						nativeButton={false}
						variant="ghost"
						size="sm"
						className="gap-1.5 text-xs sm:text-sm"
					>
						<Github className="size-4" />
						<span className="hidden sm:inline">GitHub</span>
					</Button>
					<ThemeSwitcher value={theme} onValueChange={setTheme} />
				</nav>
			</div>
		</header>
	);
}
