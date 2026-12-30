// Types for scripts/cypress-results.mjs, imported by the Cypress configs and the unit tests.
export interface SpecResult {
  tests: { title: string; state: string; error: string }[];
  ms: number;
  error: string;
}
export function writeResults(on: unknown): void;
export const WHOLE: string;
export function resultName(spec: string, attempt: number): string;
export function drawMaps(on: unknown): void;
export function runEnv(file: string): Record<string, string | undefined>;
export function readResult(file: string): SpecResult | null;
export function specFailures(result: SpecResult | null, opts?: { skips?: boolean }): { title: string; error: string }[];
export function runArgs(): string[];
