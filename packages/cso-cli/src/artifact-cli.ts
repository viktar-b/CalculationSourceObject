import { artifactCommand } from './artifact.ts';

process.exitCode = artifactCommand(process.argv.slice(2));
