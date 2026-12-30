import type { ActiveRunState } from '@alice/shared';
import { Button } from '@alice/shared/components/ui/button';
import { Textarea } from '@alice/shared/components/ui/textarea';
import { Loader2, Send, Square } from 'lucide-react';

const COMPOSER_PLACEHOLDER: Record<ActiveRunState['status'], string> = {
	booting: 'Booting VM...',
	running: 'Agent running...',
	idle: 'Send a prompt... (Enter to send, Shift+Enter for newline)',
	ended: 'Session ended.',
	error: 'Session encountered an error.',
};

export function RunComposer({
	status,
	draft,
	onDraftChange,
	onSend,
	onAbort,
	isSending,
	isAborting,
}: {
	status: ActiveRunState['status'];
	draft: string;
	onDraftChange: (value: string) => void;
	onSend: () => void;
	onAbort: () => void;
	isSending: boolean;
	isAborting: boolean;
}) {
	return (
		<div className="shrink-0 border-t border-wonderland-gold/35 bg-background/85 py-3 backdrop-blur-md">
			<div className="mx-auto flex max-w-4xl items-end gap-2 px-4 sm:px-6">
				<Textarea
					value={draft}
					onChange={(e) => onDraftChange(e.target.value)}
					onKeyDown={(e) => {
						if (
							e.key === 'Enter' &&
							!e.shiftKey &&
							!e.nativeEvent.isComposing
						) {
							e.preventDefault();
							onSend();
						}
					}}
					disabled={status !== 'idle' || isSending}
					placeholder={COMPOSER_PLACEHOLDER[status]}
					rows={2}
					aria-label="Prompt"
					className="min-h-11 max-h-36 resize-none bg-card"
				/>
				{status === 'running' ? (
					<Button
						variant="destructive"
						disabled={isAborting}
						onClick={onAbort}
						className="shrink-0"
					>
						<Square className="size-3.5" />
						Stop
					</Button>
				) : (
					<Button
						disabled={status !== 'idle' || !draft.trim() || isSending}
						variant="gilt"
						onClick={onSend}
						className="shrink-0"
					>
						{isSending ? (
							<Loader2 className="size-4 animate-spin" />
						) : (
							<Send className="size-4" />
						)}
						Send
					</Button>
				)}
			</div>
		</div>
	);
}
