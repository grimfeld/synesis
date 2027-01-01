// Types for scripts/component-shards.mjs, imported by its unit test.
export function componentSpecs(): string[];
export function shardSpecs(specs: string[], shards: number, seconds?: Record<string, number>): string[][];
export function parseShard(text: string): [shard: number, shards: number];
