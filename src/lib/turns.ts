// One write at a time per page, none dropped: what is asked while another runs
// waits its turn, so each starts from what the one before it left.
//
// Kept free of React so it is tested once (`test:unit`).

export interface Turns {
  /** Run `run` once everything asked before it under `key` is over, however it ended. */
  take<T>(key: string, run: () => Promise<T>): Promise<T>;
  /** Wait until nothing is running or waiting. */
  settled(): Promise<void>;
}

export function createTurns(): Turns {
  /** The last one asked, by key, until it is over. */
  const last = new Map<string, Promise<unknown>>();
  return {
    take(key, run) {
      const mine = (last.get(key) ?? Promise.resolve()).then(run, run);
      const over = () => {
        if (last.get(key) === mine) last.delete(key);
      };
      last.set(key, mine);
      mine.then(over, over);
      return mine;
    },
    async settled() {
      while (last.size > 0) await Promise.allSettled(last.values());
    },
  };
}
