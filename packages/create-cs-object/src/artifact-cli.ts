import { buildArtifactProject } from '@cs-object/cli/artifact';

try {
  buildArtifactProject();
} catch (error) {
  process.stderr.write(
    `${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
}
