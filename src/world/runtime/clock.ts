type Pace = { elapsed(): number; wait<T>(work: () => Promise<T>): Promise<T> };

// Advance from the initial whole-second guest time by actual running time.
export class Clock {
	private offset = 0;
	private pace?: Pace;
	readonly seconds: number;
	constructor(epoch: number) {
		this.seconds = Math.floor(epoch / 1000);
	}
	start(pace: Pace) {
		this.pace = pace;
		this.offset = this.seconds * 1000 - pace.elapsed();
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
