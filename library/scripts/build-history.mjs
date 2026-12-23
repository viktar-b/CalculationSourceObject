import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const DEFAULT_MAX_COMMITS_GLOBAL = 80;
const DEFAULT_MAX_COMMITS_PER_REPORT = 25;
const MAX_PATCH_LINES = 600;
const RECORD_SEP = '\x1e';
const FIELD_SEP = '\x1f';

function runGit(repoDir, args) {
  const result = spawnSync('git', args, {
    cwd: repoDir,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    shell: false,
  });
  if (result.error || result.status !== 0) {
    return undefined;
  }
  return result.stdout ?? '';
}

function parseGitDiffBlocks(rawPatch) {
  const files = [];
  if (!rawPatch?.trim()) return files;

  const lines = rawPatch.split('\n');
  let current = null;

  const flush = () => {
    if (!current) return;
    const rawLines = current.lines;
    let additions = 0;
    let deletions = 0;
    let status = 'modified';
    let oldPath;
    for (const line of rawLines) {
      if (line.startsWith('new file mode ')) status = 'added';
      else if (line.startsWith('deleted file mode ')) status = 'deleted';
      else if (line.startsWith('rename from ')) {
        status = 'renamed';
        oldPath = line.slice('rename from '.length).trim();
      } else if (line.startsWith('+') && !line.startsWith('+++')) {
        additions += 1;
      } else if (line.startsWith('-') && !line.startsWith('---')) {
        deletions += 1;
      }
    }
    const truncated = rawLines.length > MAX_PATCH_LINES;
    const keptLines = truncated ? rawLines.slice(0, MAX_PATCH_LINES) : rawLines;
    files.push({
      path: current.path,
      ...(oldPath ? { oldPath } : {}),
      status,
      additions,
      deletions,
      truncated,
      totalLines: rawLines.length,
      patch: keptLines.join('\n').trimEnd(),
    });
    current = null;
  };

  for (const line of lines) {
    if (line.startsWith('diff --git ')) {
      flush();
      const match = /^diff --git a\/(.+) b\/(.+)$/.exec(line);
      const filePath = match?.[2] ?? '';
      current = { path: filePath, lines: [line] };
    } else if (current) {
      current.lines.push(line);
    }
  }
  flush();
  return files;
}

function parsePrNumber(subject) {
  const match = /\(#(\d+)\)/.exec(subject);
  return match?.[1] ? Number(match[1]) : undefined;
}

function parseGitLogCommits(repoDir, maxCommits) {
  const stdout = runGit(repoDir, [
    'log',
    '--no-merges',
    '-n',
    String(maxCommits),
    '-p',
    '--unified=3',
    '--no-ext-diff',
    '--no-color',
    '-M',
    `--format=${RECORD_SEP}%H${FIELD_SEP}%h${FIELD_SEP}%aI${FIELD_SEP}%an${FIELD_SEP}%s${RECORD_SEP}`,
    '--',
    'library/calculations',
  ]);
  if (!stdout) return [];

  const commits = [];
  const chunks = stdout.split(RECORD_SEP);
  // Format yields pairs: [empty, header, patch, header, patch, ...]
  for (let i = 1; i < chunks.length; i += 2) {
    const header = (chunks[i] ?? '').trim();
    const patchBody = chunks[i + 1] ?? '';
    if (!header) continue;
    const [sha = '', shortSha = '', date = '', author = '', ...subjectParts] =
      header.split(FIELD_SEP);
    const subject = subjectParts.join(FIELD_SEP).trim();
    const files = parseGitDiffBlocks(patchBody);
    if (!sha || files.length === 0) continue;
    const prNumber = parsePrNumber(subject);
    commits.push({
      sha,
      shortSha,
      date,
      author,
      subject,
      ...(prNumber !== undefined ? { prNumber } : {}),
      files,
    });
  }
  return commits;
}

function collectBranchDiffByPath(repoDir) {
  const headSha = runGit(repoDir, ['rev-parse', 'HEAD'])?.trim();
  if (!headSha) return { baseRef: undefined, byPath: new Map() };

  let baseRef;
  let mergeBase;
  for (const candidate of ['origin/main', 'main']) {
    const base = runGit(repoDir, ['merge-base', 'HEAD', candidate])?.trim();
    if (base) {
      baseRef = candidate;
      mergeBase = base;
      break;
    }
  }

  const byPath = new Map();
  // Compare working tree + branch against merge-base when HEAD != base,
  // or uncommitted working-tree edits against HEAD when on main.
  const diffTarget = mergeBase && mergeBase !== headSha ? mergeBase : 'HEAD';
  const rawDiff = runGit(repoDir, [
    'diff',
    '--unified=3',
    '--no-ext-diff',
    '--no-color',
    '-M',
    diffTarget,
    '--',
    'library/calculations',
  ]);
  if (rawDiff) {
    for (const file of parseGitDiffBlocks(rawDiff)) {
      byPath.set(file.path, file);
    }
  }
  return {
    baseRef: diffTarget === 'HEAD' ? 'HEAD' : baseRef,
    byPath,
  };
}

function trackedRepoPathsForReport(libraryDir, report) {
  const primary = `library/${report.source}`;
  const paths = [primary];
  const relDir = dirname(report.source);
  for (const sibling of ['inputs.py', 'diagram.svg']) {
    const diskPath = join(libraryDir, relDir, sibling);
    if (existsSync(diskPath)) {
      paths.push(`library/${relDir}/${sibling}`);
    }
  }
  return paths;
}

export function buildLibraryHistory(libraryDir, options = {}) {
  const repoDir = resolve(libraryDir, '..');
  const maxCommits = options.maxCommits ?? DEFAULT_MAX_COMMITS_GLOBAL;
  const maxPerReport =
    options.maxPerReport ?? DEFAULT_MAX_COMMITS_PER_REPORT;

  const reports = JSON.parse(
    readFileSync(join(libraryDir, 'reports.json'), 'utf8'),
  );
  const headSha = runGit(repoDir, ['rev-parse', 'HEAD'])?.trim() ?? '';
  const headShortSha =
    runGit(repoDir, ['rev-parse', '--short', 'HEAD'])?.trim() ?? '';
  const branchName =
    runGit(repoDir, ['rev-parse', '--abbrev-ref', 'HEAD'])?.trim() ?? '';
  const shallow =
    runGit(repoDir, ['rev-parse', '--is-shallow-repository'])?.trim() ===
    'true';

  const allCommits = parseGitLogCommits(repoDir, maxCommits);
  const { baseRef, byPath: branchDiffByPath } =
    collectBranchDiffByPath(repoDir);

  const commitsByPath = new Map();
  for (const commit of allCommits) {
    for (const file of commit.files) {
      let list = commitsByPath.get(file.path);
      if (!list) {
        list = [];
        commitsByPath.set(file.path, list);
      }
      list.push({ commit, file });
    }
  }

  const byId = new Map();
  const summaries = [];

  for (const report of reports) {
    const trackedPaths = trackedRepoPathsForReport(libraryDir, report);
    const trackedSet = new Set(trackedPaths);

    // Group matching file diffs by commit SHA preserving newest-first order.
    const seenCommits = new Map();
    for (const trackedPath of trackedPaths) {
      for (const { commit, file } of commitsByPath.get(trackedPath) ?? []) {
        let entry = seenCommits.get(commit.sha);
        if (!entry) {
          entry = {
            sha: commit.sha,
            shortSha: commit.shortSha,
            date: commit.date,
            author: commit.author,
            subject: commit.subject,
            ...(commit.prNumber !== undefined
              ? { prNumber: commit.prNumber }
              : {}),
            files: [],
          };
          seenCommits.set(commit.sha, entry);
        }
        if (!entry.files.some((item) => item.path === file.path)) {
          entry.files.push(file);
        }
      }
    }

    const reportCommits = Array.from(seenCommits.values())
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, maxPerReport)
      .map((entry) => {
        const sortedFiles = [...entry.files].sort((a, b) => {
          if (a.path === trackedPaths[0]) return -1;
          if (b.path === trackedPaths[0]) return 1;
          return a.path.localeCompare(b.path);
        });
        const additions = sortedFiles.reduce(
          (sum, item) => sum + item.additions,
          0,
        );
        const deletions = sortedFiles.reduce(
          (sum, item) => sum + item.deletions,
          0,
        );
        return {
          ...entry,
          additions,
          deletions,
          files: sortedFiles,
        };
      });

    const branchFiles = [];
    for (const trackedPath of trackedSet) {
      const diff = branchDiffByPath.get(trackedPath);
      if (diff) branchFiles.push(diff);
    }
    branchFiles.sort((a, b) => {
      if (a.path === trackedPaths[0]) return -1;
      if (b.path === trackedPaths[0]) return 1;
      return a.path.localeCompare(b.path);
    });

    const branchDiff =
      branchFiles.length > 0
        ? {
            baseRef: baseRef ?? 'main',
            additions: branchFiles.reduce(
              (sum, item) => sum + item.additions,
              0,
            ),
            deletions: branchFiles.reduce(
              (sum, item) => sum + item.deletions,
              0,
            ),
            files: branchFiles,
          }
        : undefined;

    const latest = reportCommits[0];
    byId.set(report.id, {
      id: report.id,
      title: report.title,
      group: report.group ?? 'Calculations',
      source: trackedPaths[0],
      trackedFiles: trackedPaths,
      headSha,
      headShortSha,
      branchName,
      shallow,
      ...(branchDiff ? { branchDiff } : {}),
      commits: reportCommits,
    });

    summaries.push({
      id: report.id,
      title: report.title,
      group: report.group ?? 'Calculations',
      source: trackedPaths[0],
      commitCount: reportCommits.length,
      hasBranchDiff: branchDiff !== undefined,
      ...(branchDiff
        ? {
            branchAdditions: branchDiff.additions,
            branchDeletions: branchDiff.deletions,
          }
        : {}),
      ...(latest
        ? {
            latestCommit: {
              sha: latest.sha,
              shortSha: latest.shortSha,
              date: latest.date,
              subject: latest.subject,
              additions: latest.additions,
              deletions: latest.deletions,
              ...(latest.prNumber !== undefined
                ? { prNumber: latest.prNumber }
                : {}),
            },
          }
        : {}),
    });
  }

  const index = {
    generatedAt: new Date().toISOString(),
    headSha,
    headShortSha,
    branchName,
    baseRef,
    shallow,
    reports: summaries,
  };

  return { index, byId };
}

export function writeLibraryHistory(libraryDir, outDir, options = {}) {
  const { index, byId } = buildLibraryHistory(libraryDir, options);
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  writeFileSync(
    join(outDir, 'index.json'),
    JSON.stringify(index),
    'utf8',
  );
  for (const [id, payload] of byId) {
    writeFileSync(
      join(outDir, `${id}.json`),
      JSON.stringify(payload),
      'utf8',
    );
  }
  return { reportCount: byId.size, shallow: index.shallow };
}
