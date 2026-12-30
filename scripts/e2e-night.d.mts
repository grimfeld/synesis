// Types for scripts/e2e-night.mjs, imported by its unit test.
import type { SpecResult } from "./cypress-results.mjs";
export interface Failure {
  spec: string;
  title: string;
  error: string;
  /** Failed one try of two. */
  flaky: boolean;
}
export interface Verdict {
  specs: number;
  tests: number;
  ms: number;
  failures: Failure[];
}
export function listSpecs(suite?: "e2e" | "component", root?: string): { spec: string; size: number }[];
export function split(specs: { spec: string; size: number }[], shards: number): string[][];
export function judge(specs: string[], read: (spec: string, attempt: number) => SpecResult | null, jobs?: Record<string, string>): Verdict;
export function markdown(verdict: Verdict, opts?: { runUrl?: string; commit?: string }): string;
