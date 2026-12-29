// Types for scripts/cypress-results.mjs, imported by the Cypress configs and the unit tests.
export interface SpecResult {
  tests: { title: string; state: string; error: string }[];
  ms: number;
  error: string;
}
export function writeResults(on: unknown): void;
export function readResult(file: string): SpecResult | null;
export function specFailures(result: SpecResult | null, opts?: { skips?: boolean }): { title: string; error: string }[];
export function runArgs(): string[];
