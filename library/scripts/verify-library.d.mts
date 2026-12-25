export interface GuardrailPattern {
  readonly label: string;
  readonly pattern: RegExp;
}

export interface GuardrailSummary {
  readonly ok: boolean;
  readonly scannedFiles: number;
}

export const DISALLOWED_BRANDING_PATTERNS: readonly GuardrailPattern[];
export const DISALLOWED_CATALOG_STANDARDS_PATTERNS: readonly GuardrailPattern[];

export function checkBrandingGuardrail(
  targetLibraryDir?: string,
): GuardrailSummary;

export function checkCatalogStandardsGuardrail(
  targetLibraryDir?: string,
): GuardrailSummary;
