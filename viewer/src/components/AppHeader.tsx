import { Star } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { cn } from '@/lib/utils';

const GITHUB_REPO_URL = 'https://github.com/Perry2004/project-alice';

interface AppHeaderProps {
	title: string;
}

export function AppHeader({ title }: AppHeaderProps) {
	return (
		<header className="h-12 shrink-0 border-b px-4 flex items-center gap-2 bg-background/85 backdrop-blur-sm wonderland-header-rule">
			<SidebarTrigger />
			<Separator
				orientation="vertical"
				className="h-4 data-vertical:self-center"
			/>
			<span className="font-serif text-base font-semibold tracking-tight text-foreground truncate min-w-0">
				{title}
			</span>
			<a
				href={GITHUB_REPO_URL}
				target="_blank"
				rel="noopener noreferrer"
				aria-label="Star Project ALICE on GitHub"
				className={cn(
					buttonVariants({ variant: 'outline', size: 'sm' }),
					'ml-auto gap-1.5 text-xs font-medium hover:border-wonderland-gold/50',
				)}
			>
				<Star
					className="size-3.5 text-wonderland-gold transition-transform group-hover/button:scale-110"
					strokeWidth={1.75}
				/>
				<span className="hidden sm:inline">Star on GitHub</span>
				<span className="sm:hidden">Star</span>
			</a>
		</header>
	);
}
