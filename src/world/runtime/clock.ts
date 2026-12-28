type Pace = { elapsed(): number; wait<T>(work: () => Promise<T>): Promise<T> };

// Advance from the initial scenario timestamp by actual running time without
// losing sub-second precision across pause/resume boundaries.
export class Clock {
	private offset = 0;
	private pace?: Pace;
	readonly initialMs: number;
	readonly seconds: number;
	constructor(epoch: number) {
		this.initialMs = epoch;
		this.seconds = Math.ceil(epoch / 1000);
	}
	start(pace: Pace) {
		this.pace = pace;
		this.offset = this.initialMs - pace.elapsed();
	}
	now() {
		if (!this.pace) throw Error('Clock not started');
		return new Date(this.offset + this.pace.elapsed());
	}
	wait<T>(work: () => Promise<T>) {
		if (!this.pace) throw Error('Clock not started');
		return this.pace.wait(work);
	}
}
