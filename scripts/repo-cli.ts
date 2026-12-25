import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolvePython } from './resolve-python.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const cliEntry = join(root, 'packages/cso-cli/dist/cli.js');
const libraryDir = join(root, 'library');
const libraryCalcsDir = join(libraryDir, 'calculations');
const libraryReportsPath = join(libraryDir, 'reports.json');
const pythonPkgDir = join(root, 'packages/cso-python');
const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';

interface ReportEntry {
  readonly id: string;
  readonly title: string;
  readonly source: string;
  readonly function: string;
  readonly projectRoot?: string;
}

class UsageError extends Error {}

const rootHelp = `Usage: tsx scripts/repo-cli.ts <cso|lib|repo> [arguments]

Repository developer CLI (normally invoked through npm run):
  npm run cso -- <args...>    Run the workspace @cs-object/cli with .venv Python.
  npm run lib -- <cmd>        Discover, scaffold, lint, verify, or render library/ calculations.
  npm run repo -- <cmd>       Rebuild the cso-python wheel or run sequenced checks.
Exit codes: 0 success, 1 failure, 2 invalid usage.
`;

const libHelp = `Usage: npm run lib -- <list|callers|new|verify|lint|render|test> [arguments]

Commands for library/calculations (bindings are always generated in a temp copy):
  list [--scope <prefix>] [--json]
      List library calculations with inputs, outputs, and binding imports.
  callers <id-or-path> [--json]
      List downstream library calculations importing a calculation binding.
  new <relpath> [--id <id>] [--title <title>] [--with-svg] [--json]
      Scaffold a new calculation under library/calculations and register reports.json.
  verify [--all | --affected <ref> | <id-or-path...>] [--layout] [--concurrency <n>] [--json]
      Verify library calculations without mutating library/calculations.
  lint [--all | --affected <ref> | <id-or-path...>] [--strict] [--json]
      Run static authoring lint checks against library calculations.
  render <id-or-path...> [--out-dir <dir>] [--dpi 140] [--json]
      Write checked HTML, PDF, and rasterized PNG pages under <out-dir>/<slug>/.
  test [--all | --affected <ref> | <id-or-suite-or-path...>] [--suite <name>] [--concurrency <n>] [--json]
      Run declarative multi-branch compile/verify, guard-rejection, and physics-invariant suites.
Exit codes: 0 success, 1 failure, 2 invalid usage.
`;

const repoHelp = `Usage: npm run repo -- <rebuild-wheel|check> [arguments]

Repository maintenance commands:
  rebuild-wheel [--allow-external-python]
      Build and force-reinstall cs-object from packages/cso-python into this checkout's .venv.
  check [--quick] [--allow-external-python]
      Run sequenced, dist-safe workspace checks (--quick skips Phase C).
Exit codes: 0 success, 1 failure, 2 invalid usage.
`;

function toPosix(value: string): string {
  return value.split(sep).join('/');
}

function slugify(value: string): string {
  return value
    .replace(/\.cso\.py$/, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
}

function venvPython(): string {
  return resolvePython(root);
}

function csoEnv(): NodeJS.ProcessEnv {
  return { ...process.env, PYTHON: venvPython() };
}

function ensureCliBuilt(): void {
  if (!existsSync(cliEntry)) {
    throw new Error(
      `Built CLI not found at ${cliEntry}. Run npm run build:cli first.`,
    );
  }
}

function ensurePython(): string {
  const py = venvPython();
  if ((py.includes('/') || py.includes('\\')) && !existsSync(py)) {
    throw new Error(
      `Python interpreter not found at ${py}. Set PYTHON or run workspace setup.`,
    );
  }
  return py;
}

function runInherited(
  command: string,
  args: readonly string[],
  cwd: string = root,
  env: NodeJS.ProcessEnv = csoEnv(),
): number {
  const result = spawnSync(command, [...args], {
    cwd,
    env,
    stdio: 'inherit',
  });
  if (result.error) {
    process.stderr.write(`error: ${result.error.message}\n`);
    return 1;
  }
  return result.status ?? 1;
}

function runCaptured(
  command: string,
  args: readonly string[],
  cwd: string = root,
  env: NodeJS.ProcessEnv = csoEnv(),
) {
  return spawnSync(command, [...args], {
    cwd,
    env,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

function loadReports(): ReportEntry[] {
  if (!existsSync(libraryReportsPath)) return [];
  return JSON.parse(readFileSync(libraryReportsPath, 'utf8')) as ReportEntry[];
}

function listAllPythonRelPaths(calcsDir: string = libraryCalcsDir): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (
        entry.name.startsWith('.') ||
        entry.name === '_cso_bindings' ||
        entry.name === '__pycache__' ||
        entry.name === 'node_modules'
      ) {
        continue;
      }
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.py')) {
        out.push(toPosix(relative(calcsDir, full)));
      }
    }
  };
  walk(calcsDir);
  return out.sort();
}

function skipPythonQuotedString(source: string, startIndex: number): number {
  const quote = source[startIndex];
  const isTriple =
    source[startIndex + 1] === quote && source[startIndex + 2] === quote;
  let index = startIndex + (isTriple ? 3 : 1);
  while (index < source.length) {
    const ch = source[index];
    if (ch === '\\') {
      if (source[index + 1] === '\r' && source[index + 2] === '\n') {
        index += 3;
      } else {
        index += 2;
      }
      continue;
    }
    if (isTriple) {
      if (
        ch === quote &&
        source[index + 1] === quote &&
        source[index + 2] === quote
      ) {
        return index + 3;
      }
    } else {
      if (ch === quote) return index + 1;
      if (ch === '\n') return index;
    }
    index += 1;
  }
  return source.length;
}

function decodePythonStringLiteral(
  source: string,
  quoteIndex: number,
  isRaw: boolean,
): { readonly value: string; readonly nextIndex: number } {
  const quote = source[quoteIndex] ?? '"';
  const isTriple =
    source[quoteIndex + 1] === quote && source[quoteIndex + 2] === quote;
  const endIndex = skipPythonQuotedString(source, quoteIndex);
  const bodyStart = quoteIndex + (isTriple ? 3 : 1);
  const closingLen = isTriple ? 3 : 1;
  const hasClosing =
    endIndex >= bodyStart + closingLen &&
    source.slice(endIndex - closingLen, endIndex) === quote.repeat(closingLen);
  const rawBody = source.slice(
    bodyStart,
    hasClosing ? endIndex - closingLen : endIndex,
  );
  if (isRaw) return { value: rawBody, nextIndex: endIndex };
  const value = rawBody.replace(
    /\\(u[0-9A-Fa-f]{4}|U[0-9A-Fa-f]{8}|x[0-9A-Fa-f]{2}|\r?\n|[\\'"nrt])/gu,
    (match, seq: string) => {
      if (seq === '\\') return '\\';
      if (seq === "'") return "'";
      if (seq === '"') return '"';
      if (seq === 'n') return '\n';
      if (seq === 'r') return '\r';
      if (seq === 't') return '\t';
      if (seq === '\n' || seq === '\r\n') return '';
      if (seq.startsWith('u') || seq.startsWith('U') || seq.startsWith('x')) {
        return String.fromCodePoint(Number.parseInt(seq.slice(1), 16));
      }
      return match;
    },
  );
  return { value, nextIndex: endIndex };
}

function splitTopLevelCallArgs(argsSlice: string): string[] {
  const args: string[] = [];
  let depth = 0;
  let segStart = 0;
  let index = 0;
  while (index < argsSlice.length) {
    const ch = argsSlice[index];
    if (ch === '#') {
      const nl = argsSlice.indexOf('\n', index);
      index = nl === -1 ? argsSlice.length : nl + 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      index = skipPythonQuotedString(argsSlice, index);
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') depth += 1;
    else if (ch === ')' || ch === ']' || ch === '}') depth -= 1;
    else if (ch === ',' && depth === 0) {
      args.push(argsSlice.slice(segStart, index));
      segStart = index + 1;
    }
    index += 1;
  }
  if (segStart < argsSlice.length) {
    args.push(argsSlice.slice(segStart));
  }
  return args;
}

function extractStringLiteralsConcat(expr: string): string {
  let out = '';
  let index = 0;
  while (index < expr.length) {
    const ch = expr[index];
    if (ch === '#') {
      const nl = expr.indexOf('\n', index);
      index = nl === -1 ? expr.length : nl + 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      let prefixStart = index;
      while (
        prefixStart > 0 &&
        /[rRuUfFbB]/u.test(expr[prefixStart - 1] ?? '')
      ) {
        prefixStart -= 1;
      }
      const prefix =
        prefixStart === 0 || !/[A-Za-z0-9_]/u.test(expr[prefixStart - 1] ?? '')
          ? expr.slice(prefixStart, index)
          : '';
      const { value, nextIndex } = decodePythonStringLiteral(
        expr,
        index,
        /[rR]/u.test(prefix),
      );
      out += value;
      index = nextIndex;
      continue;
    }
    index += 1;
  }
  return out;
}

function extractPythonLogicalStatements(source: string): string[] {
  const statements: string[] = [];
  let current = '';
  let depth = 0;
  let index = 0;
  while (index < source.length) {
    const ch = source[index];
    if (ch === '#') {
      const nl = source.indexOf('\n', index);
      index = nl === -1 ? source.length : nl;
      continue;
    }
    if (ch === '"' || ch === "'") {
      index = skipPythonQuotedString(source, index);
      current += ' ';
      continue;
    }
    if (
      ch === '\\' &&
      (source[index + 1] === '\n' ||
        (source[index + 1] === '\r' && source[index + 2] === '\n'))
    ) {
      index += source[index + 1] === '\r' ? 3 : 2;
      current += ' ';
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') {
      depth += 1;
      current += ch;
    } else if (ch === ')' || ch === ']' || ch === '}') {
      depth = Math.max(0, depth - 1);
      current += ch;
    } else if ((ch === '\n' || ch === ';') && depth === 0) {
      const trimmed = current.trim();
      if (trimmed) statements.push(trimmed);
      current = '';
    } else {
      current += ch;
    }
    index += 1;
  }
  const trailing = current.trim();
  if (trailing) statements.push(trailing);
  return statements;
}

function parsePythonImportedNames(rawNames: string): string[] {
  const cleaned = rawNames.replace(/[()]/gu, '');
  const names: string[] = [];
  for (const item of cleaned.split(',')) {
    const trimmed = item.trim();
    if (!trimmed || trimmed === '*') continue;
    const baseName = trimmed.split(/\s+as\s+/u)[0]?.trim();
    if (baseName) names.push(baseName);
  }
  return names;
}

function extractInternalImportTargets(
  source: string,
  importerRelFromCalcs: string,
): string[] {
  const targets = new Set<string>();
  const dirParts = importerRelFromCalcs.split('/').slice(0, -1);

  const pushAbsolute = (
    modulePath: string,
    importedNames: readonly string[] = [],
  ) => {
    let normalized = modulePath;
    if (normalized === '_cso_bindings') {
      for (const name of importedNames) targets.add(name);
      return;
    }
    if (normalized.startsWith('_cso_bindings.')) {
      normalized = normalized.slice('_cso_bindings.'.length);
    } else if (!/^(?:core|standards)(?:\.|$)/u.test(normalized)) {
      if (dirParts.length > 0 && !normalized.includes('.')) {
        const siblingTarget = [...dirParts, normalized].join('/');
        targets.add(siblingTarget);
      }
      return;
    }
    const baseRel = normalized.replaceAll('.', '/');
    targets.add(baseRel);
    for (const name of importedNames) {
      targets.add(`${baseRel}/${name}`);
    }
  };

  for (const stmt of extractPythonLogicalStatements(source)) {
    const fromMatch =
      /^from\s+(\.+[A-Za-z0-9_.]*|[A-Za-z_][A-Za-z0-9_.]*)\s+import\s+(.+)$/su.exec(
        stmt,
      );
    if (fromMatch) {
      const modSpec = fromMatch[1] ?? '';
      const names = parsePythonImportedNames(fromMatch[2] ?? '');
      if (modSpec.startsWith('.')) {
        let level = 0;
        while (modSpec[level] === '.') level += 1;
        const suffix = modSpec.slice(level);
        const up = level - 1;
        if (up <= dirParts.length) {
          const baseParts = dirParts.slice(0, dirParts.length - up);
          const resolvedParts = suffix
            ? [...baseParts, ...suffix.split('.')]
            : baseParts;
          if (resolvedParts.length > 0) {
            const baseRel = resolvedParts.join('/');
            targets.add(baseRel);
            for (const name of names) {
              targets.add(`${baseRel}/${name}`);
            }
          } else {
            for (const name of names) {
              targets.add(name);
            }
          }
        }
      } else {
        pushAbsolute(modSpec, names);
      }
      continue;
    }

    const importMatch = /^import\s+(.+)$/su.exec(stmt);
    if (importMatch) {
      for (const modName of parsePythonImportedNames(importMatch[1] ?? '')) {
        pushAbsolute(modName);
      }
    }
  }

  return [...targets];
}

function extractFigureAssetRelPaths(
  source: string,
  calcRelFromCalcs: string,
  calcsDir: string,
): string[] {
  const resolvedPaths = new Set<string>();
  const calcDirAbs = dirname(join(calcsDir, calcRelFromCalcs));
  let index = 0;

  while (index < source.length) {
    const ch = source[index];
    if (ch === '#') {
      const nl = source.indexOf('\n', index);
      index = nl === -1 ? source.length : nl + 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      index = skipPythonQuotedString(source, index);
      continue;
    }
    if (
      ch === 'f' &&
      source.startsWith('figure', index) &&
      (index === 0 || !/[A-Za-z0-9_.]/u.test(source[index - 1] ?? '')) &&
      !/[A-Za-z0-9_]/u.test(source[index + 6] ?? '')
    ) {
      const prevLine = source.slice(
        Math.max(0, source.lastIndexOf('\n', index - 1) + 1),
        index,
      );
      if (/\b(?:def|import|from)\s+$/u.test(prevLine)) {
        index += 6;
        continue;
      }
      let cursor = index + 6;
      while (cursor < source.length && /[ \t]/u.test(source[cursor] ?? '')) {
        cursor += 1;
      }
      if (source[cursor] === '(') {
        const argsStart = cursor + 1;
        cursor = argsStart;
        let depth = 1;
        while (cursor < source.length && depth > 0) {
          const cur = source[cursor];
          if (cur === '#') {
            const nl = source.indexOf('\n', cursor);
            cursor = nl === -1 ? source.length : nl + 1;
            continue;
          }
          if (cur === '"' || cur === "'") {
            cursor = skipPythonQuotedString(source, cursor);
            continue;
          }
          if (cur === '(') depth += 1;
          else if (cur === ')') {
            depth -= 1;
            if (depth === 0) break;
          }
          cursor += 1;
        }
        if (depth === 0) {
          const args = splitTopLevelCallArgs(
            source.slice(argsStart, cursor),
          ).map((arg) => arg.replace(/^(?:\s|#[^\n]*\n?)*/gu, ''));
          const pathKwArg = args.find((arg) => /^path\s*=/u.test(arg));
          let targetExpr = '';
          if (pathKwArg) {
            targetExpr = pathKwArg.replace(/^path\s*=/u, '');
          } else {
            const positional = args.filter(
              (arg) =>
                arg.length > 0 && !/^[A-Za-z_][A-Za-z0-9_]*\s*=/u.test(arg),
            );
            targetExpr = positional[1] ?? '';
          }
          const rawPath = extractStringLiteralsConcat(targetExpr).trim();
          if (rawPath) {
            const resolvedAbs = resolve(calcDirAbs, rawPath);
            const relFromCalcs = toPosix(relative(calcsDir, resolvedAbs));
            if (!relFromCalcs.startsWith('..')) {
              resolvedPaths.add(relFromCalcs);
            }
          }
          index = cursor + 1;
          continue;
        }
      }
    }
    index += 1;
  }

  return [...resolvedPaths];
}

function moduleKeysForHelperRelPath(relFromCalcs: string): string[] {
  const stripped = relFromCalcs.replace(/\.py$/u, '');
  if (stripped.endsWith('/__init__')) {
    return [stripped, stripped.slice(0, -'/__init__'.length)];
  }
  return [stripped];
}

export function resolveAffectedLibrarySeeds(
  changedRelFromCalcs: readonly string[],
  calcsDir: string = libraryCalcsDir,
): string[] {
  const allPythonRelPaths = listAllPythonRelPaths(calcsDir);
  const allCalcRelPaths = allPythonRelPaths.filter((rel) =>
    rel.endsWith('.cso.py'),
  );
  const seeds = new Set<string>();
  const changedHelpers: string[] = [];
  const changedSvgs = new Set<string>();

  for (const rawRel of changedRelFromCalcs) {
    const rel = toPosix(rawRel).replace(/^\/+/u, '');
    if (!rel || rel.startsWith('..')) continue;
    if (rel.endsWith('.cso.py')) {
      if (existsSync(join(calcsDir, rel))) seeds.add(rel);
    } else if (rel.endsWith('.py')) {
      changedHelpers.push(rel);
    } else if (rel.endsWith('.svg')) {
      changedSvgs.add(rel);
    }
  }

  if (changedHelpers.length > 0) {
    const importersByTarget = new Map<string, Set<string>>();
    for (const pyRel of allPythonRelPaths) {
      const source = readFileSync(join(calcsDir, pyRel), 'utf8');
      for (const target of extractInternalImportTargets(source, pyRel)) {
        let importers = importersByTarget.get(target);
        if (!importers) {
          importers = new Set<string>();
          importersByTarget.set(target, importers);
        }
        importers.add(pyRel);
      }
    }

    const visitedHelpers = new Set<string>(changedHelpers);
    const helperQueue = [...changedHelpers];
    while (helperQueue.length > 0) {
      const helperRel = helperQueue.pop();
      if (!helperRel) continue;
      for (const key of moduleKeysForHelperRelPath(helperRel)) {
        for (const importerRel of importersByTarget.get(key) ?? []) {
          if (importerRel.endsWith('.cso.py')) {
            seeds.add(importerRel);
          } else if (!visitedHelpers.has(importerRel)) {
            visitedHelpers.add(importerRel);
            helperQueue.push(importerRel);
          }
        }
      }
    }
  }

  if (changedSvgs.size > 0) {
    for (const calcRel of allCalcRelPaths) {
      const source = readFileSync(join(calcsDir, calcRel), 'utf8');
      const figurePaths = extractFigureAssetRelPaths(source, calcRel, calcsDir);
      if (figurePaths.some((svgRel) => changedSvgs.has(svgRel))) {
        seeds.add(calcRel);
      }
    }
  }

  return [...seeds].sort();
}

function resolveLibraryTarget(spec: string): {
  readonly id: string;
  readonly relToCalcs: string;
  readonly functionName?: string;
} {
  const reports = loadReports();
  const byId = reports.find((entry) => entry.id === spec);
  if (byId) {
    const abs = resolve(libraryDir, byId.source);
    return {
      id: byId.id,
      relToCalcs: toPosix(relative(libraryCalcsDir, abs)),
      functionName: byId.function,
    };
  }
  const bySource = reports.find(
    (entry) => entry.source === spec || entry.source === `calculations/${spec}`,
  );
  if (bySource) {
    const abs = resolve(libraryDir, bySource.source);
    return {
      id: bySource.id,
      relToCalcs: toPosix(relative(libraryCalcsDir, abs)),
      functionName: bySource.function,
    };
  }
  const candidates = [
    resolve(spec),
    resolve(libraryDir, spec),
    resolve(libraryCalcsDir, spec),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate) && candidate.endsWith('.cso.py')) {
      const rel = toPosix(relative(libraryCalcsDir, candidate));
      if (!rel.startsWith('..')) {
        const matched = reports.find(
          (entry) => resolve(libraryDir, entry.source) === candidate,
        );
        return {
          id: matched?.id ?? slugify(rel),
          relToCalcs: rel,
          functionName: matched?.function,
        };
      }
    }
  }
  throw new UsageError(`Unknown library calculation '${spec}'`);
}

function collectChangedRepoFiles(
  ref: string,
  { throwOnGitFailure = false } = {},
): Set<string> {
  const diff = runCaptured('git', ['diff', '--name-only', ref], root);
  const status = runCaptured(
    'git',
    ['status', '--porcelain', '--untracked-files=all'],
    root,
  );
  if (throwOnGitFailure && diff.status !== 0 && status.status !== 0) {
    throw new UsageError(`Could not inspect git diff against '${ref}'`);
  }
  const changed = new Set<string>();
  for (const line of (diff.stdout || '').split('\n')) {
    if (line.trim()) changed.add(resolve(root, line.trim()));
  }
  for (const line of (status.stdout || '').split('\n')) {
    const rawEntry = line.slice(3).trim();
    if (!rawEntry) continue;
    const file = rawEntry.includes(' -> ')
      ? (rawEntry.split(' -> ').at(-1)?.trim() ?? '')
      : rawEntry;
    if (file) changed.add(resolve(root, file));
  }
  return changed;
}

function resolveAffectedLibraryPaths(ref: string): string[] {
  const changed = collectChangedRepoFiles(ref, { throwOnGitFailure: true });
  const changedRelFromCalcs: string[] = [];
  for (const abs of changed) {
    const rel = toPosix(relative(libraryCalcsDir, abs));
    if (!rel.startsWith('..')) changedRelFromCalcs.push(rel);
  }
  const seeds = new Set(
    resolveAffectedLibrarySeeds(changedRelFromCalcs, libraryCalcsDir),
  );
  const affected = new Set(seeds);
  const queue = [...seeds];
  while (queue.length > 0) {
    const current = queue.pop();
    if (!current) continue;
    const res = runCaptured(process.execPath, [
      cliEntry,
      'calc',
      'callers',
      join(libraryCalcsDir, current),
      '--project-root',
      libraryCalcsDir,
      '--json',
    ]);
    if (res.status !== 0) continue;
    try {
      const parsed = JSON.parse(res.stdout) as {
        callers?: { path: string }[];
      };
      for (const caller of parsed.callers ?? []) {
        if (!affected.has(caller.path)) {
          affected.add(caller.path);
          queue.push(caller.path);
        }
      }
    } catch {
      // Ignore unparseable caller output for a single file.
    }
  }
  return [...affected].sort();
}

function copyLibraryToTemp(prefix: string): {
  readonly tempRoot: string;
  readonly workCalcs: string;
} {
  const tempRoot = mkdtempSync(join(tmpdir(), prefix));
  const workCalcs = join(tempRoot, 'calculations');
  cpSync(libraryCalcsDir, workCalcs, {
    recursive: true,
    filter: (item) =>
      !item.includes('__pycache__') && !item.includes('_cso_bindings'),
  });
  return { tempRoot, workCalcs };
}

function generateBindings(workCalcs: string): void {
  const res = runCaptured(process.execPath, [cliEntry, 'bindings', workCalcs]);
  if (res.error || res.status !== 0) {
    const detail =
      res.error?.message ?? (res.stderr || res.stdout || '').trim();
    throw new Error(`Binding generation failed: ${detail}`);
  }
}

function requireValue(
  args: readonly string[],
  index: number,
  flag: string,
): string {
  const value = args[index + 1];
  if (!value || value.startsWith('--')) {
    throw new UsageError(`${flag} requires a value`);
  }
  return value;
}

function libList(args: readonly string[]): number {
  let scope: string | undefined;
  let asJson = false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    if (arg === '--json') asJson = true;
    else if (arg === '--scope') {
      scope = requireValue(args, i, '--scope').replace(/\/+$/, '');
      i += 1;
    } else if (arg.startsWith('--')) {
      throw new UsageError(`Unknown option ${arg}`);
    } else {
      throw new UsageError(`Unexpected argument ${arg}`);
    }
  }
  const res = runCaptured(process.execPath, [
    cliEntry,
    'calc',
    'list',
    libraryCalcsDir,
    '--project-root',
    libraryCalcsDir,
    '--json',
  ]);
  if (res.error || res.status !== 0) {
    if (res.stderr) process.stderr.write(res.stderr);
    if (res.stdout) process.stdout.write(res.stdout);
    return res.status ?? 1;
  }
  let parsed: {
    ok: boolean;
    root: string;
    calculations: {
      path: string;
      function?: string;
      id?: string;
      title?: string;
      outputs?: string[];
      error?: string;
    }[];
  };
  try {
    parsed = JSON.parse(res.stdout) as typeof parsed;
  } catch {
    throw new Error(
      `cso calc list returned non-JSON output: ${(res.stderr || res.stdout).trim()}`,
    );
  }
  const filtered = scope
    ? parsed.calculations.filter(
        (item) => item.path === scope || item.path.startsWith(`${scope}/`),
      )
    : parsed.calculations;
  if (asJson) {
    process.stdout.write(
      `${JSON.stringify({ ok: parsed.ok, root: parsed.root, scope: scope ?? null, count: filtered.length, calculations: filtered })}\n`,
    );
    return 0;
  }
  for (const item of filtered) {
    if (item.error && !item.function) {
      process.stdout.write(`${item.path}  ERROR: ${item.error}\n`);
      continue;
    }
    const outputs = (item.outputs ?? []).join(', ');
    process.stdout.write(
      `${item.path}:${item.function}  [${item.id || '-'}]  ${item.title || ''}  -> {${outputs}}\n`,
    );
  }
  return 0;
}

function libCallers(args: readonly string[]): number {
  let targetArg: string | undefined;
  let asJson = false;
  for (const arg of args) {
    if (arg === '--json') asJson = true;
    else if (arg.startsWith('--'))
      throw new UsageError(`Unknown option ${arg}`);
    else if (!targetArg) targetArg = arg;
    else throw new UsageError(`Unexpected argument ${arg}`);
  }
  if (!targetArg)
    throw new UsageError('A library calculation id or path is required');
  const resolved = resolveLibraryTarget(targetArg);
  const cliArgs = [
    cliEntry,
    'calc',
    'callers',
    join(libraryCalcsDir, resolved.relToCalcs),
    '--project-root',
    libraryCalcsDir,
  ];
  if (asJson) cliArgs.push('--json');
  return runInherited(process.execPath, cliArgs);
}

function libNew(args: readonly string[]): number {
  let relArg: string | undefined;
  let idArg: string | undefined;
  let titleArg: string | undefined;
  let withSvg = false;
  let asJson = false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    if (arg === '--with-svg') withSvg = true;
    else if (arg === '--json') asJson = true;
    else if (arg === '--id') {
      idArg = requireValue(args, i, '--id');
      i += 1;
    } else if (arg === '--title') {
      titleArg = requireValue(args, i, '--title');
      i += 1;
    } else if (arg.startsWith('--')) {
      throw new UsageError(`Unknown option ${arg}`);
    } else if (!relArg) {
      relArg = arg;
    } else {
      throw new UsageError(`Unexpected argument ${arg}`);
    }
  }
  if (!relArg) {
    throw new UsageError(
      'A destination path relative to library/calculations is required',
    );
  }
  const normalizedRel = relArg.endsWith('.cso.py')
    ? relArg
    : `${relArg.replace(/\/+$/, '')}/calculate.cso.py`;
  const destination = resolve(libraryCalcsDir, normalizedRel);
  const relFromCalcs = toPosix(relative(libraryCalcsDir, destination));
  if (relFromCalcs.startsWith('..')) {
    throw new UsageError('Destination must stay inside library/calculations');
  }
  const cliArgs = [
    cliEntry,
    'calc',
    'new',
    destination,
    '--register',
    libraryReportsPath,
    '--json',
  ];
  if (idArg) cliArgs.push('--id', idArg);
  if (titleArg) cliArgs.push('--title', titleArg);
  if (withSvg) cliArgs.push('--with-svg');
  const res = runCaptured(process.execPath, cliArgs);
  if (res.error || res.status !== 0) {
    if (asJson && res.stdout.trim()) process.stdout.write(res.stdout);
    else
      process.stderr.write(
        res.stderr || res.stdout || `${res.error?.message ?? 'failed'}\n`,
      );
    return res.status ?? 1;
  }
  let created: {
    ok: boolean;
    id: string;
    title: string;
    created: string[];
    registered: boolean;
  };
  try {
    created = JSON.parse(res.stdout) as typeof created;
  } catch {
    throw new Error(
      `cso calc new returned non-JSON output: ${(res.stderr || res.stdout).trim()}`,
    );
  }
  if (created.registered && existsSync(libraryReportsPath)) {
    const reports = JSON.parse(
      readFileSync(libraryReportsPath, 'utf8'),
    ) as Record<string, unknown>[];
    const entry = reports.find((item) => item.id === created.id);
    if (entry && entry.kind === undefined) {
      entry.kind =
        relFromCalcs.startsWith('core/') || relFromCalcs.includes('/clauses/')
          ? 'shared'
          : 'report';
      writeFileSync(
        libraryReportsPath,
        `${JSON.stringify(reports, null, 2)}\n`,
        'utf8',
      );
    }
  }
  const payload = {
    ...created,
    source: `calculations/${relFromCalcs}`,
  };
  if (asJson) {
    process.stdout.write(`${JSON.stringify(payload)}\n`);
  } else {
    for (const file of created.created)
      process.stdout.write(`created ${file}\n`);
    if (created.registered) {
      process.stdout.write(
        `registered ${created.id} in library/reports.json\n`,
      );
    }
  }
  return 0;
}

function parseConcurrencyArg(value: string): string {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 64) {
    throw new UsageError('--concurrency must be an integer between 1 and 64');
  }
  return String(parsed);
}

function runCalcCheckCapture(
  cliArgs: readonly string[],
  fallbackItems: readonly {
    readonly id?: string;
    readonly relToCalcs: string;
    readonly functionName?: string;
  }[],
): { readonly failed: boolean; readonly results: unknown[] } {
  const res = runCaptured(process.execPath, cliArgs);
  let failed = Boolean(res.error || res.status !== 0);
  let parsed: { ok?: boolean; results?: unknown[] } | undefined;
  try {
    parsed = JSON.parse(res.stdout) as { ok?: boolean; results?: unknown[] };
  } catch {
    // Handled below.
  }
  if (parsed?.results) {
    if (parsed.ok === false) failed = true;
    return { failed, results: parsed.results };
  }
  const message =
    res.error?.message ?? (res.stderr || res.stdout || 'failed').trim();
  return {
    failed: true,
    results: fallbackItems.map((item) => ({
      ...(item.id ? { id: item.id } : {}),
      path: item.relToCalcs,
      function: item.functionName ?? '',
      ok: false,
      diagnostics: [{ code: 'CHECK_FAILED', message }],
    })),
  };
}

function libVerify(args: readonly string[]): number {
  let all = false;
  let affectedRef: string | undefined;
  let layout = false;
  let asJson = false;
  let concurrency: string | undefined;
  const targets: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    if (arg === '--all') all = true;
    else if (arg === '--layout') layout = true;
    else if (arg === '--json') asJson = true;
    else if (arg === '--concurrency') {
      concurrency = parseConcurrencyArg(requireValue(args, i, '--concurrency'));
      i += 1;
    } else if (arg === '--affected') {
      affectedRef = requireValue(args, i, '--affected');
      i += 1;
    } else if (arg.startsWith('--')) {
      throw new UsageError(`Unknown option ${arg}`);
    } else {
      targets.push(arg);
    }
  }
  const modes =
    Number(all) + Number(Boolean(affectedRef)) + Number(targets.length > 0);
  if (modes !== 1) {
    throw new UsageError(
      'Specify exactly one of --all, --affected <ref>, or one or more <id-or-path>',
    );
  }
  if (all) {
    const scriptArgs = [join(libraryDir, 'scripts/verify-library.mjs')];
    if (!layout) scriptArgs.push('--skip-layout');
    if (concurrency) scriptArgs.push('--concurrency', concurrency);
    if (asJson) scriptArgs.push('--json');
    return runInherited(process.execPath, scriptArgs);
  }
  const reports = loadReports();
  const selectedRaw = affectedRef
    ? resolveAffectedLibraryPaths(affectedRef).map((rel) => {
        const matched = reports.find((r) => r.source === `calculations/${rel}`);
        return {
          id: matched?.id ?? slugify(rel),
          relToCalcs: rel,
          functionName: matched?.function,
        };
      })
    : targets.map((spec) => resolveLibraryTarget(spec));
  const seenTargets = new Set<string>();
  const selected = selectedRaw.filter((item) => {
    const key = `${item.relToCalcs}::${item.functionName ?? ''}`;
    if (seenTargets.has(key)) return false;
    seenTargets.add(key);
    return true;
  });
  if (selected.length === 0) {
    if (asJson) {
      process.stdout.write(
        `${JSON.stringify({ ok: true, checked: 0, results: [] })}\n`,
      );
    } else {
      process.stdout.write('No affected library calculations to verify.\n');
    }
    return 0;
  }
  const { tempRoot, workCalcs } = copyLibraryToTemp('cso-lib-verify-');
  const results: unknown[] = [];
  let failed = false;
  try {
    generateBindings(workCalcs);
    const manifestEligible = selected.filter((item) =>
      Boolean(item.functionName),
    );
    const standaloneItems = selected.filter((item) => !item.functionName);

    if (manifestEligible.length > 0) {
      const tempManifestPath = join(tempRoot, 'reports.json');
      const manifestEntries = manifestEligible.map((item) => ({
        id: item.id,
        title: item.id,
        source: `calculations/${item.relToCalcs}`,
        function: item.functionName as string,
        projectRoot: 'calculations',
      }));
      writeFileSync(
        tempManifestPath,
        `${JSON.stringify(manifestEntries, null, 2)}\n`,
        'utf8',
      );
      const cliArgs = [
        cliEntry,
        'calc',
        'check',
        '--manifest',
        tempManifestPath,
        '--json',
      ];
      if (layout) cliArgs.push('--layout');
      if (concurrency) cliArgs.push('--concurrency', concurrency);
      const outcome = runCalcCheckCapture(cliArgs, manifestEligible);
      if (outcome.failed) failed = true;
      results.push(...outcome.results);
    }

    for (const item of standaloneItems) {
      const cliArgs = [
        cliEntry,
        'calc',
        'check',
        join(workCalcs, item.relToCalcs),
        '--project-root',
        workCalcs,
        '--json',
      ];
      if (layout) cliArgs.push('--layout');
      if (concurrency) cliArgs.push('--concurrency', concurrency);
      const outcome = runCalcCheckCapture(cliArgs, [
        { relToCalcs: item.relToCalcs, functionName: item.functionName },
      ]);
      if (outcome.failed) failed = true;
      results.push(...outcome.results);
    }
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
  if (asJson) {
    process.stdout.write(
      `${JSON.stringify({ ok: !failed, checked: results.length, results })}\n`,
    );
  } else {
    for (const rawItem of results) {
      const item = rawItem as {
        path: string;
        function: string;
        ok: boolean;
        diagnostics?: unknown[];
      };
      process.stdout.write(
        `${item.ok ? 'PASS' : 'FAIL'} ${item.path}${item.function ? `:${item.function}` : ''}\n`,
      );
      if (!item.ok && item.diagnostics && item.diagnostics.length > 0) {
        process.stdout.write(`  ${JSON.stringify(item.diagnostics[0])}\n`);
      }
    }
    const passed = (results as { ok: boolean }[]).filter((r) => r.ok).length;
    process.stdout.write(
      `Checked ${results.length} library calculation(s): ${passed} passed, ${results.length - passed} failed.\n`,
    );
  }
  return failed ? 1 : 0;
}

function libLint(args: readonly string[]): number {
  let all = false;
  let affectedRef: string | undefined;
  let strict = false;
  let asJson = false;
  const targets: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    if (arg === '--all') all = true;
    else if (arg === '--strict') strict = true;
    else if (arg === '--json') asJson = true;
    else if (arg === '--affected') {
      affectedRef = requireValue(args, i, '--affected');
      i += 1;
    } else if (arg.startsWith('--')) {
      throw new UsageError(`Unknown option ${arg}`);
    } else {
      targets.push(arg);
    }
  }
  const modes =
    Number(all) + Number(Boolean(affectedRef)) + Number(targets.length > 0);
  if (modes > 1) {
    throw new UsageError(
      'Specify at most one of --all, --affected <ref>, or explicit <id-or-path> targets',
    );
  }
  if (modes === 0 || all) {
    const cliArgs = [
      cliEntry,
      'lint',
      libraryCalcsDir,
      '--project-root',
      libraryCalcsDir,
    ];
    if (strict) cliArgs.push('--strict');
    if (asJson) cliArgs.push('--json');
    return runInherited(process.execPath, cliArgs);
  }
  const relPaths = affectedRef
    ? resolveAffectedLibraryPaths(affectedRef)
    : targets.map((spec) => resolveLibraryTarget(spec).relToCalcs);
  if (relPaths.length === 0) {
    if (asJson) {
      process.stdout.write(
        `${JSON.stringify({ ok: true, root: libraryCalcsDir, checkedFiles: 0, counts: { error: 0, warning: 0, info: 0 }, findings: [] })}\n`,
      );
    } else {
      process.stdout.write('No affected library calculations to lint.\n');
    }
    return 0;
  }
  if (relPaths.length === 1) {
    const cliArgs = [
      cliEntry,
      'lint',
      join(libraryCalcsDir, relPaths[0] ?? ''),
      '--project-root',
      libraryCalcsDir,
    ];
    if (strict) cliArgs.push('--strict');
    if (asJson) cliArgs.push('--json');
    return runInherited(process.execPath, cliArgs);
  }
  const allFindings: {
    path: string;
    line: number;
    severity: 'error' | 'warning' | 'info';
    code: string;
    message: string;
    fix: string;
  }[] = [];
  const counts = { error: 0, warning: 0, info: 0 };
  let failed = false;
  for (const rel of relPaths) {
    const cliArgs = [
      cliEntry,
      'lint',
      join(libraryCalcsDir, rel),
      '--project-root',
      libraryCalcsDir,
      '--json',
    ];
    if (strict) cliArgs.push('--strict');
    const res = runCaptured(process.execPath, cliArgs);
    if (res.error || res.status !== 0) failed = true;
    let parsed:
      | {
          counts?: { error: number; warning: number; info: number };
          findings?: typeof allFindings;
          diagnostics?: { code?: string; message?: string }[];
        }
      | undefined;
    try {
      parsed = JSON.parse(res.stdout) as typeof parsed;
    } catch {
      // Handled below as a lint execution failure.
    }
    if (parsed?.counts && Array.isArray(parsed.findings)) {
      counts.error += parsed.counts.error;
      counts.warning += parsed.counts.warning;
      counts.info += parsed.counts.info;
      allFindings.push(...parsed.findings);
    } else {
      failed = true;
      const diagnosticMessage =
        parsed?.diagnostics
          ?.map((item) => item.message)
          .filter(Boolean)
          .join('; ') ||
        res.error?.message ||
        (
          res.stderr ||
          res.stdout ||
          'lint command failed without JSON output'
        ).trim();
      counts.error += 1;
      allFindings.push({
        path: rel,
        line: 0,
        severity: 'error',
        code: parsed?.diagnostics?.[0]?.code ?? 'LINT_FAILED',
        message: diagnosticMessage,
        fix: 'Inspect the CLI/Python error output and verify the PYTHON environment.',
      });
    }
  }
  if (asJson) {
    process.stdout.write(
      `${JSON.stringify({ ok: !failed, root: libraryCalcsDir, checkedFiles: relPaths.length, counts, findings: allFindings })}\n`,
    );
  } else {
    for (const item of allFindings) {
      process.stdout.write(
        `${item.path}:${item.line} [${item.severity}] ${item.code} ${item.message}\n  fix: ${item.fix}\n`,
      );
    }
    process.stdout.write(
      `Checked ${relPaths.length} file(s): ${counts.error} error(s), ${counts.warning} warning(s), ${counts.info} info.\n`,
    );
  }
  return failed ? 1 : 0;
}

function libRender(args: readonly string[]): number {
  let outDirArg = '.scratch/renders';
  let dpi = 140;
  let asJson = false;
  const targets: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    if (arg === '--json') asJson = true;
    else if (arg === '--out-dir') {
      outDirArg = requireValue(args, i, '--out-dir');
      i += 1;
    } else if (arg === '--dpi') {
      const value = requireValue(args, i, '--dpi');
      const parsed = Number(value);
      if (!Number.isInteger(parsed) || parsed < 36 || parsed > 600) {
        throw new UsageError('--dpi must be an integer between 36 and 600');
      }
      dpi = parsed;
      i += 1;
    } else if (arg.startsWith('--')) {
      throw new UsageError(`Unknown option ${arg}`);
    } else {
      targets.push(arg);
    }
  }
  if (targets.length === 0) {
    throw new UsageError(
      'At least one library calculation id or path is required',
    );
  }
  const selected = targets.map((spec) => resolveLibraryTarget(spec));
  const outBase = resolve(outDirArg);
  mkdirSync(outBase, { recursive: true });
  const { tempRoot, workCalcs } = copyLibraryToTemp('cso-lib-render-');
  const rendered: {
    id: string;
    path: string;
    ok: boolean;
    html?: string;
    pdf?: string;
    pages: string[];
    error?: string;
  }[] = [];
  let failed = false;
  try {
    generateBindings(workCalcs);
    for (const item of selected) {
      const destDir = join(outBase, slugify(item.id));
      mkdirSync(destDir, { recursive: true });
      const sourcePath = join(workCalcs, item.relToCalcs);
      const fnName = item.functionName ?? 'calculate';
      const htmlPath = join(destDir, 'report.html');
      const pdfPath = join(destDir, 'report.pdf');
      // cso pdf already verifies execution and inspects screen/print layout in Chromium
      // before printing; emit standalone HTML afterward without a second Chromium pass.
      const pdfRes = runCaptured(process.execPath, [
        cliEntry,
        'pdf',
        sourcePath,
        '--function',
        fnName,
        '--project-root',
        workCalcs,
        '--out',
        pdfPath,
        '--no-evidence',
        '--format',
        'json',
      ]);
      if (pdfRes.error || pdfRes.status !== 0) {
        failed = true;
        rendered.push({
          id: item.id,
          path: item.relToCalcs,
          ok: false,
          pages: [],
          error: (
            pdfRes.stderr ||
            pdfRes.stdout ||
            pdfRes.error?.message ||
            'pdf failed'
          ).trim(),
        });
        continue;
      }
      const htmlRes = runCaptured(process.execPath, [
        cliEntry,
        'html',
        sourcePath,
        '--function',
        fnName,
        '--project-root',
        workCalcs,
        '--out',
        htmlPath,
        '--no-evidence',
        '--format',
        'json',
      ]);
      if (htmlRes.error || htmlRes.status !== 0) {
        failed = true;
        rendered.push({
          id: item.id,
          path: item.relToCalcs,
          ok: false,
          pdf: pdfPath,
          pages: [],
          error: (
            htmlRes.stderr ||
            htmlRes.stdout ||
            htmlRes.error?.message ||
            'html failed'
          ).trim(),
        });
        continue;
      }
      const pagesRes = runCaptured(process.execPath, [
        cliEntry,
        'render-pages',
        pdfPath,
        '--out-dir',
        destDir,
        '--dpi',
        String(dpi),
        '--json',
      ]);
      if (pagesRes.error || pagesRes.status !== 0) {
        failed = true;
        rendered.push({
          id: item.id,
          path: item.relToCalcs,
          ok: false,
          html: htmlPath,
          pdf: pdfPath,
          pages: [],
          error: (
            pagesRes.stderr ||
            pagesRes.stdout ||
            pagesRes.error?.message ||
            'render-pages failed'
          ).trim(),
        });
        continue;
      }
      let pagesParsed: { pages?: string[] } | undefined;
      try {
        pagesParsed = JSON.parse(pagesRes.stdout) as { pages?: string[] };
      } catch {
        // Handled below.
      }
      if (!Array.isArray(pagesParsed?.pages)) {
        failed = true;
        rendered.push({
          id: item.id,
          path: item.relToCalcs,
          ok: false,
          html: htmlPath,
          pdf: pdfPath,
          pages: [],
          error: `render-pages returned invalid JSON: ${(pagesRes.stderr || pagesRes.stdout).trim()}`,
        });
        continue;
      }
      rendered.push({
        id: item.id,
        path: item.relToCalcs,
        ok: true,
        html: htmlPath,
        pdf: pdfPath,
        pages: pagesParsed.pages,
      });
    }
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
  if (asJson) {
    process.stdout.write(`${JSON.stringify({ ok: !failed, dpi, rendered })}\n`);
  } else {
    for (const item of rendered) {
      if (!item.ok) {
        process.stdout.write(`FAIL ${item.id}: ${item.error}\n`);
        continue;
      }
      process.stdout.write(`PASS ${item.id} (${item.pages.length} page(s))\n`);
      for (const page of item.pages) process.stdout.write(`  ${page}\n`);
    }
  }
  return failed ? 1 : 0;
}

function resolveAffectedTestSuites(ref: string): string[] {
  const testsDir = join(libraryDir, 'tests');
  const suites = new Set<string>();
  for (const abs of collectChangedRepoFiles(ref)) {
    const rel = toPosix(relative(testsDir, abs));
    if (
      !rel.startsWith('..') &&
      rel.endsWith('.cases.json') &&
      existsSync(abs)
    ) {
      suites.add(rel);
    }
  }
  return [...suites].sort();
}

function libTest(args: readonly string[]): number {
  let all = false;
  let affectedRef: string | undefined;
  let concurrency: string | undefined;
  let asJson = false;
  const suites: string[] = [];
  const targets: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    if (arg === '--all') all = true;
    else if (arg === '--json') asJson = true;
    else if (arg === '--suite') {
      suites.push(requireValue(args, i, '--suite'));
      i += 1;
    } else if (arg === '--concurrency') {
      concurrency = parseConcurrencyArg(requireValue(args, i, '--concurrency'));
      i += 1;
    } else if (arg === '--affected') {
      affectedRef = requireValue(args, i, '--affected');
      i += 1;
    } else if (arg.startsWith('--')) {
      throw new UsageError(`Unknown option ${arg}`);
    } else {
      targets.push(arg);
    }
  }
  const modes =
    Number(all) + Number(Boolean(affectedRef)) + Number(targets.length > 0);
  if (modes > 1) {
    throw new UsageError(
      'Specify at most one of --all, --affected <ref>, or explicit <id-or-suite-or-path> targets',
    );
  }
  const scriptArgs = [join(libraryDir, 'scripts/test-library.mjs')];
  if (concurrency) scriptArgs.push('--concurrency', concurrency);
  if (asJson) scriptArgs.push('--json');
  for (const suite of suites) scriptArgs.push('--suite', suite);

  if (affectedRef) {
    const affectedCalcs = resolveAffectedLibraryPaths(affectedRef);
    const affectedSuites = resolveAffectedTestSuites(affectedRef);
    const filters = [...affectedCalcs, ...affectedSuites];
    if (filters.length === 0 && suites.length === 0) {
      if (asJson) {
        process.stdout.write(
          `${JSON.stringify({
            ok: true,
            suites: 0,
            cases: { total: 0, passed: 0, failed: 0 },
            rejections: { total: 0, passed: 0, failed: 0 },
            invariants: { total: 0, passed: 0, failed: 0 },
            results: [],
          })}\n`,
        );
      } else {
        process.stdout.write('No affected library tests to run.\n');
      }
      return 0;
    }
    scriptArgs.push(...filters);
  } else if (targets.length > 0) {
    scriptArgs.push(...targets);
  }
  return runInherited(process.execPath, scriptArgs);
}

function libCommand(args: readonly string[]): number {
  const [sub, ...rest] = args;
  if (!sub || sub === '--help' || rest.includes('--help')) {
    process.stdout.write(libHelp);
    return 0;
  }
  if (sub === 'verify' && rest.includes('--all')) {
    return libVerify(rest);
  }
  ensureCliBuilt();
  ensurePython();
  if (sub === 'list') return libList(rest);
  if (sub === 'callers') return libCallers(rest);
  if (sub === 'new') return libNew(rest);
  if (sub === 'verify') return libVerify(rest);
  if (sub === 'lint') return libLint(rest);
  if (sub === 'render') return libRender(rest);
  if (sub === 'test') return libTest(rest);
  throw new UsageError(`Unknown lib subcommand '${sub}'`);
}

function isInsideCheckout(filePath: string): boolean {
  if (!filePath.includes('/') && !filePath.includes('\\')) return false;
  const dir = dirname(resolve(filePath));
  if (!existsSync(dir)) return false;
  const realRoot = realpathSync(root);
  const realDir = realpathSync(dir);
  const rel = relative(realRoot, realDir);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

function repoRebuildWheel(args: readonly string[] = []): number {
  let allowExternalPython = false;
  for (const arg of args) {
    if (arg === '--allow-external-python') allowExternalPython = true;
    else throw new UsageError(`Unknown option ${arg}`);
  }
  const py = ensurePython();
  if (!allowExternalPython && !isInsideCheckout(py)) {
    throw new Error(
      `Refusing to reinstall cs-object into Python outside this checkout (${py}). Create a checkout-local .venv (for example, python3 -m venv .venv) or pass --allow-external-python if mutating that interpreter is intentional.`,
    );
  }
  const wheelDir = mkdtempSync(join(tmpdir(), 'cso-wheel-'));
  try {
    const buildStatus = runInherited(py, [
      '-m',
      'pip',
      'wheel',
      '--no-deps',
      '-w',
      wheelDir,
      pythonPkgDir,
    ]);
    if (buildStatus !== 0) return buildStatus;
    const wheel = readdirSync(wheelDir).find(
      (name) => name.startsWith('cs_object-') && name.endsWith('.whl'),
    );
    if (!wheel) {
      throw new Error(`No cs_object-*.whl produced in ${wheelDir}`);
    }
    const installStatus = runInherited(py, [
      '-m',
      'pip',
      'install',
      '--force-reinstall',
      '--no-deps',
      join(wheelDir, wheel),
    ]);
    if (installStatus !== 0) return installStatus;
  } finally {
    rmSync(wheelDir, { recursive: true, force: true });
  }
  return runInherited(py, [
    '-I',
    '-c',
    'import cso_python; print(cso_python.__file__)',
  ]);
}

function repoCheck(args: readonly string[]): number {
  let quick = false;
  let allowExternalPython = false;
  for (const arg of args) {
    if (arg === '--quick') quick = true;
    else if (arg === '--allow-external-python') allowExternalPython = true;
    else throw new UsageError(`Unknown option ${arg}`);
  }
  const wheelStatus = repoRebuildWheel(
    allowExternalPython ? ['--allow-external-python'] : [],
  );
  if (wheelStatus !== 0) return wheelStatus;
  // Build each workspace once (typecheck builds core + react; CLI and initializer build
  // next) and skip pretest rebuilds inside test:projects to match CI sequencing.
  const steps: { label: string; cmd: string; args: string[] }[] = [
    { label: 'test:python', cmd: npmCmd, args: ['run', 'test:python'] },
    { label: 'typecheck', cmd: npmCmd, args: ['run', 'typecheck'] },
    { label: 'lint', cmd: npmCmd, args: ['run', 'lint'] },
    {
      label: 'build @cs-object/cli',
      cmd: npmCmd,
      args: ['run', 'build', '--workspace', '@cs-object/cli'],
    },
    {
      label: 'build create-cs-object',
      cmd: npmCmd,
      args: ['run', 'build', '--workspace', 'create-cs-object'],
    },
    {
      label: 'test:projects',
      cmd: npmCmd,
      args: ['--ignore-scripts', 'run', 'test:projects'],
    },
    {
      label: 'build demo',
      cmd: npmCmd,
      args: ['exec', '--no', '--', 'tsx', 'scripts/demo.ts', 'build'],
    },
    {
      label: 'build @cs-object/library',
      cmd: npmCmd,
      args: ['run', 'build', '--workspace', '@cs-object/library'],
    },
    { label: 'test:ci', cmd: npmCmd, args: ['run', 'test:ci'] },
    { label: 'test:pr-title', cmd: npmCmd, args: ['run', 'test:pr-title'] },
    {
      label: 'test:integration',
      cmd: npmCmd,
      args: ['run', 'test:integration'],
    },
    {
      label: 'verify-library --skip-layout',
      cmd: process.execPath,
      args: [join(libraryDir, 'scripts/verify-library.mjs'), '--skip-layout'],
    },
    {
      label: 'test-library',
      cmd: process.execPath,
      args: [join(libraryDir, 'scripts/test-library.mjs')],
    },
  ];
  if (!quick) {
    steps.push(
      {
        label: 'test:library-archives',
        cmd: npmCmd,
        args: ['run', 'test:library-archives'],
      },
      { label: 'test:isolation', cmd: npmCmd, args: ['run', 'test:isolation'] },
      { label: 'test:packages', cmd: npmCmd, args: ['run', 'test:packages'] },
    );
  }
  for (const step of steps) {
    process.stdout.write(`\n==> ${step.label}\n`);
    const status = runInherited(step.cmd, step.args);
    if (status !== 0) return status;
  }
  return 0;
}

function repoCommand(args: readonly string[]): number {
  const [sub, ...rest] = args;
  if (!sub || sub === '--help' || rest.includes('--help')) {
    process.stdout.write(repoHelp);
    return 0;
  }
  if (sub === 'rebuild-wheel') return repoRebuildWheel(rest);
  if (sub === 'check') return repoCheck(rest);
  throw new UsageError(`Unknown repo subcommand '${sub}'`);
}

function main(): number {
  const [mode, ...rest] = process.argv.slice(2);
  if (!mode || mode === '--help') {
    process.stdout.write(rootHelp);
    return 0;
  }
  if (mode === 'cso') {
    ensureCliBuilt();
    return runInherited(process.execPath, [cliEntry, ...rest]);
  }
  if (mode === 'lib') return libCommand(rest);
  if (mode === 'repo') return repoCommand(rest);
  throw new UsageError(`Unknown mode '${mode}'`);
}

const isDirectExecution =
  Boolean(process.argv[1]) &&
  realpathSync(resolve(process.argv[1] as string)) ===
    realpathSync(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  try {
    process.exitCode = main();
  } catch (error) {
    const cliArgs = process.argv.slice(2);
    const wantsJson = cliArgs[0] === 'lib' && cliArgs.includes('--json');
    if (error instanceof UsageError) {
      if (wantsJson) {
        process.stdout.write(
          `${JSON.stringify({ ok: false, error: error.message })}\n`,
        );
      } else {
        process.stderr.write(`usage error: ${error.message}\n`);
      }
      process.exitCode = 2;
    } else {
      const message = error instanceof Error ? error.message : String(error);
      if (wantsJson) {
        process.stdout.write(
          `${JSON.stringify({ ok: false, error: message })}\n`,
        );
      } else {
        process.stderr.write(`error: ${message}\n`);
      }
      process.exitCode = 1;
    }
  }
}
