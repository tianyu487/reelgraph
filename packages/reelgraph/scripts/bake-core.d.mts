export function printValue(value: unknown, indent?: string): string;
export function bakeSource(input: {
  source: string;
  base: unknown;
  final: unknown;
  changes: { path: string[]; value: unknown }[];
}): { source: string; baked: string[][]; kept: { path: string[]; reason: string }[] };
