import { isAbsolute, relative, sep } from 'node:path';

export function isPathContained(root: string, candidate: string): boolean {
  const within = relative(root, candidate);
  return (
    within !== '..' && !within.startsWith(`..${sep}`) && !isAbsolute(within)
  );
}

export function assertContainedPath(
  root: string,
  candidate: string,
  label: string,
  container = 'the project directory',
): void {
  if (!isPathContained(root, candidate)) {
    throw new Error(`${label} resolves outside ${container}`);
  }
}
