/**
 * Per-runtime async promise-chain lock that strictly serializes mutating
 * HTTP requests (POST, PUT, PATCH, DELETE, etc.) and lets read (GET/HEAD)
 * requests wait for any in-flight or queued mutations to finish committing.
 */
export class MutationLock {
	private tail: Promise<void> = Promise.resolve();
	private pending = 0;

	/**
	 * Queue a mutating operation so it executes strictly after all previously
	 * queued mutations have settled (whether resolved or rejected).
	 */
	runMutation<T>(fn: () => Promise<T>): Promise<T> {
		this.pending += 1;
		const prev = this.tail;
		let release: () => void = () => {};
		const next = new Promise<void>((resolve) => {
			release = resolve;
		});
		this.tail = next;

		return prev.then(fn).finally(() => {
			this.pending -= 1;
			release();
		});
	}

	/**
	 * Wait for all mutations already in-flight or queued when this read arrives
	 * to finish committing before proceeding.
	 */
	async waitForMutations(): Promise<void> {
		if (this.pending === 0) return;
		await this.tail;
	}
}
