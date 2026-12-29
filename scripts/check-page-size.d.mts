export const PAGE: number;
export function loadAlignments(elf: Buffer): number[];
export function check(zip: Buffer, o: { apk: boolean }): { libs: string[]; problems: string[] };
