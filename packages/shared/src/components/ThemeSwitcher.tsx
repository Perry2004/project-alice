import { Check, Monitor, Moon, Sun } from 'lucide-react';
import { useState } from 'react';
import {
	type ThemePreference,
	useDocumentTheme,
} from '../hooks/use-document-theme.ts';
import { Button } from './ui/button.tsx';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover.tsx';

const themes = {
	light: { label: 'Light', icon: Sun, color: 'text-wonderland-indigo' },
	dark: { label: 'Dark', icon: Moon, color: 'text-wonderland-gold' },
	system: { label: 'System', icon: Monitor, color: 'text-wonderland-teal' },
};

export function ThemeSwitcher({
	value,
	onValueChange,
}: {
	value: ThemePreference;
	onValueChange: (value: ThemePreference) => void;
}) {
	const resolved = useDocumentTheme(value);
	const [open, setOpen] = useState(false);
	const { label, icon: CurrentIcon, color } = themes[value];
	const title =
		value === 'system' ? `Theme: System (${resolved})` : `Theme: ${label}`;

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger
				render={
					<Button
						type="button"
						variant="outline"
						size="icon-sm"
						aria-label={title}
						title={title}
					/>
				}
			>
				<CurrentIcon className={`size-4 ${color}`} />
			</PopoverTrigger>
			<PopoverContent
				align="end"
				sideOffset={8}
				className="w-40 gap-0.5 rounded-xl border p-1.5"
				aria-label="Theme mode"
			>
				{(Object.keys(themes) as ThemePreference[]).map((key) => {
					const { icon: Icon, label, color } = themes[key];
					const active = value === key;
					return (
						<Button
							key={key}
							type="button"
							aria-pressed={active}
							variant={active ? 'secondary' : 'ghost'}
							size="sm"
							onClick={() => {
								onValueChange(key);
								setOpen(false);
							}}
							className="w-full justify-start gap-2.5 px-2.5 font-normal"
						>
							<Icon className={`size-3.5 ${color}`} />
							{label}
							{active && (
								<Check className="ml-auto size-3.5 text-wonderland-teal" />
							)}
						</Button>
					);
				})}
			</PopoverContent>
		</Popover>
	);
}
