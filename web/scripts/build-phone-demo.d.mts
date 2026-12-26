export const MAX_FILE_BYTES: number;
export function buildArguments(env: Record<string, string | undefined>): string[];
export function applyProductName(directory: string, product: string): void;
export function oversizedFiles(directory: string, limit?: number): string[];
