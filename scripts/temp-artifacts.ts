import { rmSync } from 'node:fs';

function isTruthyEnv(value: string | undefined): boolean {
  const normalized = value?.trim().toLowerCase();
  return Boolean(normalized && normalized !== '0' && normalized !== 'false');
}

export function shouldKeepTempArtifacts(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return isTruthyEnv(env.CI) || isTruthyEnv(env.CSO_KEEP_ARTIFACTS);
}

export function cleanupTempDir(
  directory: string,
  options: {
    readonly passed: boolean;
    readonly label?: string;
    readonly env?: NodeJS.ProcessEnv;
    readonly remove?: typeof rmSync;
  },
): boolean {
  if (!options.passed || shouldKeepTempArtifacts(options.env)) {
    return false;
  }
  const label = options.label ?? 'temporary artifacts';
  const remove = options.remove ?? rmSync;
  try {
    remove(directory, {
      recursive: true,
      force: true,
      maxRetries: 3,
      retryDelay: 100,
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    process.stderr.write(
      `Warning: failed to clean up ${label} at ${directory}: ${detail}\n`,
    );
    return false;
  }
  process.stdout.write(
    `Cleaned up ${label}: ${directory} (set CSO_KEEP_ARTIFACTS=1 to retain)\n`,
  );
  return true;
}
