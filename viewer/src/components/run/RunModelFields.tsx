import {
	type PublicAppConfig,
	THINKING_LEVELS,
	type ThinkingLevel,
} from '@alice/shared';
import { Input } from '@alice/shared/components/ui/input';
import { Label } from '@alice/shared/components/ui/label';
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@alice/shared/components/ui/select';

type ThinkingProps =
	| {
			mode: 'new-run';
			thinking: ThinkingLevel | '';
			setThinking: (level: ThinkingLevel | '') => void;
	  }
	| {
			mode: 'resume';
			thinking: ThinkingLevel;
			setThinking: (level: ThinkingLevel) => void;
	  };

type ModelFieldsProps = ThinkingProps & {
	config?: PublicAppConfig;
	model: string;
	setModel: (value: string) => void;
	worldModel: string;
	setWorldModel: (value: string) => void;
	decisionModel: string;
	setDecisionModel: (value: string) => void;
};

export function RunModelFields(props: ModelFieldsProps) {
	const { mode, config, thinking } = props;
	const defaultLabel = `Default (${config?.roles.agent.thinking ?? config?.thinking ?? 'low'})`;
	const modelInput = (
		name: string,
		label: string,
		value: string,
		setValue: (next: string) => void,
		placeholder: string,
	) => (
		<div className="min-w-0 space-y-1.5">
			<Label htmlFor={`${mode}-${name}`} className="text-xs">
				{label}
			</Label>
			<Input
				id={`${mode}-${name}`}
				value={value}
				onChange={(e) => setValue(e.target.value)}
				placeholder={placeholder}
				className="h-8 font-mono text-xs"
			/>
		</div>
	);

	return (
		<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
			{modelInput(
				'model',
				'Agent Model',
				props.model,
				props.setModel,
				config?.roles.agent.model || 'default',
			)}
			<div className="min-w-0 space-y-1.5">
				<Label htmlFor={`${mode}-thinking`} className="text-xs">
					Thinking
				</Label>
				<Select
					value={thinking || '__default__'}
					onValueChange={(next) => {
						const level = THINKING_LEVELS.find((value) => value === next);
						if (level) props.setThinking(level);
						else if (mode === 'new-run') props.setThinking('');
					}}
				>
					<SelectTrigger
						id={`${mode}-thinking`}
						size="sm"
						className="w-full text-xs"
					>
						<SelectValue>{thinking || defaultLabel}</SelectValue>
					</SelectTrigger>
					<SelectContent>
						{mode === 'new-run' && (
							<SelectItem value="__default__" className="text-xs">
								{defaultLabel}
							</SelectItem>
						)}
						{THINKING_LEVELS.map((level) => (
							<SelectItem key={level} value={level} className="text-xs">
								{level}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			</div>
			{modelInput(
				'world-model',
				'World Model',
				props.worldModel,
				props.setWorldModel,
				config?.roles.world.model || 'default',
			)}
			{modelInput(
				'decision-model',
				'Decision Model',
				props.decisionModel,
				props.setDecisionModel,
				config?.roles.decision.model || 'same as agent',
			)}
		</div>
	);
}
