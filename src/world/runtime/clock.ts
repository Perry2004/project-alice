type Pace = { elapsed(): number; wait<T>(work: () => Promise<T>): Promise<T> };

// Advance from the initial scenario timestamp by actual running time without
// losing sub-second precision across pause/resume boundaries.
export class Clock {
	private offset = 0;
	private pace?: Pace;
	private baseMs: number;
	readonly initialMs: number;
	constructor(epoch: number) {
		this.initialMs = epoch;
		this.baseMs = epoch;
	}
	get seconds(): number {
		return Math.ceil(this.currentMs() / 1000);
	}
	currentMs(): number {
		if (!this.pace) return this.baseMs;
		return this.offset + this.pace.elapsed();
	}
	start(pace: Pace) {
		this.pace = pace;
		this.offset = this.baseMs - pace.elapsed();
	}
	now() {
		if (!this.pace) throw Error('Clock not started');
		return new Date(this.offset + this.pace.elapsed());
	}
	advanceTo(targetMs: number): {
		fromMs: number;
		toMs: number;
		deltaMs: number;
	} {
		if (!Number.isFinite(targetMs)) {
			throw Error('Target clock timestamp must be finite.');
		}
		const fromMs = this.currentMs();
		const deltaMs = targetMs - fromMs;
		if (deltaMs <= 0) {
			throw Error(
				`Target time (${new Date(targetMs).toISOString()}) must be strictly after current simulation time (${new Date(fromMs).toISOString()}).`,
			);
		}
		if (this.pace) {
			this.offset += deltaMs;
		} else {
			this.baseMs = targetMs;
		}
		return { fromMs, toMs: targetMs, deltaMs };
	}
	advanceBy(deltaMs: number): {
		fromMs: number;
		toMs: number;
		deltaMs: number;
	} {
		if (!Number.isFinite(deltaMs) || deltaMs <= 0) {
			throw Error('Time jump delta must be greater than zero.');
		}
		return this.advanceTo(this.currentMs() + deltaMs);
	}
	wait<T>(work: () => Promise<T>) {
		if (!this.pace) throw Error('Clock not started');
		return this.pace.wait(work);
	}
}
