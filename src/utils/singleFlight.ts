/** Prevent overlapping executions without postponing the next scheduled tick. */
export function createSingleFlightGate() {
  let running = false;
  return {
    async run(task: () => Promise<void>): Promise<boolean> {
      if (running) return false;
      running = true;
      try {
        await task();
        return true;
      } finally {
        running = false;
      }
    },
  };
}
