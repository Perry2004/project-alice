import { ProjectWordmark, ThemeSwitcher } from '@alice/shared';
import { Button } from '@alice/shared/components/ui/button';
import { Separator } from '@alice/shared/components/ui/separator';
import {
	SidebarTrigger,
	useSidebar,
} from '@alice/shared/components/ui/sidebar';
import { ChevronRight, Diamond, Spade, Star } from 'lucide-react';
import { useUiStore } from '@/lib/store';

export function AppHeader({ title }: { title: string | null }) {
	const mode = useUiStore((s) => s.mode);
	const theme = useUiStore((s) => s.theme);
	const setTheme = useUiStore((s) => s.setTheme);
	const { isMobile, open } = useSidebar();

	return (
		<header className="wonderland-header-rule flex h-14 shrink-0 items-center gap-2 border-b bg-background/85 px-3 backdrop-blur-md sm:gap-3 sm:px-5">
			<SidebarTrigger />
			{(isMobile || !open) && <ProjectWordmark />}
			<div className="hidden min-w-0 items-center gap-2 sm:flex">
				<Separator
					orientation="vertical"
					className="mr-1 h-4 data-vertical:self-center"
				/>
				{mode === 'runs' ? (
					<Spade
						aria-hidden="true"
						className="size-4 shrink-0 fill-current text-wonderland-indigo"
					/>
				) : (
					<Diamond
						aria-hidden="true"
						className="size-4 shrink-0 fill-current text-wonderland-ruby"
					/>
				)}
				<span className="font-serif text-lg font-medium">
					{mode === 'runs' ? 'Runs' : 'Worlds'}
				</span>
				{title && (
					<>
						<ChevronRight className="size-3.5 shrink-0 text-wonderland-gold" />
						<span
							className="truncate font-mono text-xs text-muted-foreground"
							title={title}
						>
							{title}
						</span>
					</>
				)}
			</div>
			<Button
				render={
					<a
						href="https://github.com/Perry2004/project-alice"
						target="_blank"
						rel="noopener noreferrer"
					/>
				}
				nativeButton={false}
				aria-label="Star Project ALICE on GitHub"
				variant="ghost"
				size="sm"
				className="ml-auto gap-2 px-2"
			>
				<Star
					className="size-4 text-wonderland-gold transition-transform group-hover/button:scale-110"
					strokeWidth={1.75}
				/>
				<span className="hidden sm:inline">Star on GitHub</span>
			</Button>
			<ThemeSwitcher value={theme} onValueChange={setTheme} />
		</header>
	);
}
