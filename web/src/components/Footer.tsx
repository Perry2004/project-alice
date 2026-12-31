import { Github, Spade } from 'lucide-react';
import { Link } from 'react-router-dom';

export function Footer() {
	return (
		<footer className="border-t border-border/70 bg-background/60">
			<div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 py-8 text-sm text-muted-foreground md:flex-row sm:px-6">
				<div className="flex flex-wrap items-center justify-center gap-2 text-center">
					<Spade
						className="size-4 fill-current text-wonderland-gold"
						aria-hidden="true"
					/>
					<span className="font-serif text-sm font-medium text-foreground">
						Project ALICE
					</span>
					<span className="hidden text-border md:block">·</span>
					<span className="w-full md:w-auto">
						Real environment, fake information.
					</span>
				</div>
				<div className="flex items-center gap-4">
					<Link to="/" className="hover:text-foreground transition-colors">
						Overview
					</Link>
					<Link
						to="/traces"
						className="hover:text-foreground transition-colors"
					>
						Traces
					</Link>
					<a
						href="https://github.com/Perry2004/project-alice"
						target="_blank"
						rel="noopener noreferrer"
						className="inline-flex items-center gap-1 hover:text-foreground transition-colors"
					>
						<Github className="size-3.5" />
						GitHub (MIT)
					</a>
				</div>
			</div>
		</footer>
	);
}
