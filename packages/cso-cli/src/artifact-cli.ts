import { buildArtifactProject } from './artifact.ts';

try {
  buildArtifactProject();
} catch (error) {
  process.stderr.write(
    `${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
}
