/**
 * The queues a run's work is spread over. Each has its own limit on how much runs at
 * once, which is how the run is paced against the ChatGPT account's usage limit. Every app on the kit names its queues this way.
 */
export const queues = (base: string) => ({
  /** Workflows, and the jobs given to the large model. */
  main: base,
  /** Reading and checking: many small jobs. */
  small: `${base}-small`,
  /** Web searches. */
  search: `${base}-search`,
});
