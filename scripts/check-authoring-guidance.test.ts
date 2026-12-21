import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const fenceRe = /^```[\s\S]*?^```/gm;
const linkRe = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
const headingRe = /^(#{1,6})\s+(.+?)\s*$/gm;
const inlineCodeRe = /`([^`\n]+)`/g;

const ignoredDirs = new Set([
  '.git',
  '.next',
  '.pytest_cache',
  '.ruff_cache',
  '.scratch',
  '.venv',
  '__pycache__',
  'artifacts',
  'build',
  'dist',
  'node_modules',
  'output',
]);

// These trees contain relative links resolved only once materialized into a
// downstream project directory; they are checked in materialized temp trees below.
const materializedOnlyPrefixes = [
  'packages/create-cs-object/template/',
  'packages/create-cs-object/artifact-template/',
  'packages/cso-python/src/cso_python/authoring/skills/',
];

function toPosix(filePath: string): string {
  return filePath.split(sep).join('/');
}

function readLf(filePath: string): string {
  return readFileSync(filePath, 'utf8').replaceAll('\r\n', '\n');
}

function stripFences(markdown: string): string {
  return markdown.replace(fenceRe, '');
}

function resolvePython(): string {
  const configured = process.env.PYTHON?.trim();
  if (configured) return configured;
  return join(
    root,
    '.venv',
    process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python',
  );
}

function walkMarkdownFiles(
  baseDir: string,
  excludeMaterialized = false,
): string[] {
  const found: string[] = [];
  const visit = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (ignoredDirs.has(entry.name) || entry.name.endsWith('.egg-info')) {
        continue;
      }
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(full);
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        if (excludeMaterialized) {
          const rel = toPosix(relative(baseDir, full));
          if (
            materializedOnlyPrefixes.some((prefix) => rel.startsWith(prefix))
          ) {
            continue;
          }
        }
        found.push(full);
      }
    }
  };
  visit(baseDir);
  return found.sort();
}

function headingAnchors(markdown: string): Set<string> {
  const anchors = new Set<string>();
  const seen = new Map<string, number>();
  for (const match of stripFences(markdown).matchAll(headingRe)) {
    const raw = (match[2] ?? '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replaceAll('`', '')
      .trim()
      .toLowerCase();
    const slug = raw.replace(/[^a-z0-9 _-]/g, '').replaceAll(' ', '-');
    const count = seen.get(slug) ?? 0;
    seen.set(slug, count + 1);
    anchors.add(count === 0 ? slug : `${slug}-${count}`);
  }
  return anchors;
}

function assertLinksResolve(filePath: string): void {
  const content = readLf(filePath);
  for (const match of stripFences(content).matchAll(linkRe)) {
    const target = match[1] ?? '';
    if (
      !target ||
      target.startsWith('http://') ||
      target.startsWith('https://') ||
      target.startsWith('mailto:')
    ) {
      continue;
    }
    const [relPart = '', anchor = ''] = target.split('#');
    const dest = relPart ? resolve(dirname(filePath), relPart) : filePath;
    assert.ok(existsSync(dest), `Broken link '${target}' in ${filePath}`);
    if (anchor && statSync(dest).isFile() && dest.endsWith('.md')) {
      const anchors = headingAnchors(readLf(dest));
      assert.ok(
        anchors.has(anchor),
        `Missing anchor '#${anchor}' in ${dest} (referenced from ${filePath})`,
      );
    }
  }
}

function listSkillDirs(base: string): string[] {
  return readdirSync(base, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

function extractFrontmatterDescription(body: string): {
  readonly text: string;
  readonly hasBlankLine: boolean;
} {
  const lines = body.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    if (!line.startsWith('description:')) continue;
    const raw = line.slice('description:'.length).trim();
    if (raw === '>' || raw === '|' || raw === '>-' || raw === '|-') {
      const parts: string[] = [];
      let sawContent = false;
      let sawBlankAfterContent = false;
      let hasBlankLine = false;
      for (let j = i + 1; j < lines.length; j += 1) {
        const follow = lines[j] ?? '';
        if (follow.startsWith(' ') || follow.startsWith('\t')) {
          if (follow.trim()) {
            if (sawBlankAfterContent) hasBlankLine = true;
            parts.push(follow.trim());
            sawContent = true;
          } else if (sawContent) {
            sawBlankAfterContent = true;
          }
        } else if (follow.trim() === '') {
          if (sawContent) sawBlankAfterContent = true;
        } else {
          break;
        }
      }
      return { text: parts.join(' ').trim(), hasBlankLine };
    }
    return {
      text: raw.replace(/^["']|["']$/g, '').trim(),
      hasBlankLine: false,
    };
  }
  return { text: '', hasBlankLine: false };
}

test('docs/authoring.md stays a lean redirect with no stale document version 3', () => {
  const path = join(root, 'docs/authoring.md');
  const content = readLf(path);
  const lines = content.trimEnd().split('\n').length;
  assert.ok(lines < 70, `docs/authoring.md has ${lines} lines (expected < 70)`);
  assert.equal(/document version 3/i.test(content), false);
});

test('all relative markdown links and anchors resolve across every repository markdown file', () => {
  const files = walkMarkdownFiles(root, true);
  assert.ok(
    files.length >= 60,
    `Expected at least 60 repository markdown files, found ${files.length}`,
  );
  for (const file of files) {
    assertLinksResolve(file);
  }
});

test('all relative markdown links and anchors resolve inside materialized full and artifact templates', () => {
  const py = resolvePython();
  const tempRoot = mkdtempSync(join(tmpdir(), 'cso-template-links-'));
  try {
    // 1. Full local project template + wheel-exported authoring guidance and skills.
    const fullProject = join(tempRoot, 'full-project');
    cpSync(join(root, 'packages/create-cs-object/template'), fullProject, {
      recursive: true,
    });
    const exported = spawnSync(
      py,
      [
        '-I',
        '-X',
        'utf8',
        '-m',
        'cso_python',
        'authoring',
        '--out-dir',
        fullProject,
      ],
      { encoding: 'utf8' },
    );
    assert.ifError(exported.error);
    assert.equal(
      exported.status,
      0,
      `Failed to export authoring guidance via ${py}: ${exported.stderr || exported.stdout}`,
    );
    const fullMdFiles = walkMarkdownFiles(fullProject);
    assert.ok(
      fullMdFiles.length >= 10,
      'Expected materialized full-project docs',
    );
    for (const file of fullMdFiles) {
      assertLinksResolve(file);
    }

    // 2. Artifact template + shared starter entries + bundled cso_python guidance
    //    (matching packages/create-cs-object/tsup.config.ts staging filter).
    const artifactProject = join(tempRoot, 'artifact-project');
    cpSync(
      join(root, 'packages/create-cs-object/artifact-template'),
      artifactProject,
      { recursive: true },
    );
    for (const shared of ['calculations', 'reports.json', 'brief.md']) {
      cpSync(
        join(root, 'packages/create-cs-object/template', shared),
        join(artifactProject, shared),
        { recursive: true },
      );
    }
    const bundledPython = join(artifactProject, '.cso/python/cso_python');
    mkdirSync(dirname(bundledPython), { recursive: true });
    cpSync(join(root, 'packages/cso-python/src/cso_python'), bundledPython, {
      recursive: true,
      filter: (file) => {
        const normalized = toPosix(file);
        return (
          !normalized.endsWith('__pycache__') &&
          !normalized.endsWith('.pyc') &&
          !normalized.endsWith('/authoring/skills') &&
          !normalized.includes('/authoring/skills/') &&
          !normalized.endsWith('/authoring/examples') &&
          !normalized.includes('/authoring/examples/')
        );
      },
    });
    const artifactMdFiles = walkMarkdownFiles(artifactProject).filter(
      (file) => !toPosix(relative(artifactProject, file)).startsWith('.cso/'),
    );
    assert.ok(
      artifactMdFiles.length >= 4,
      'Expected materialized artifact-project docs',
    );
    for (const file of artifactMdFiles) {
      assertLinksResolve(file);
    }
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('backticked repository paths in AGENTS.md and .agents docs exist on disk', () => {
  const files = [
    join(root, 'AGENTS.md'),
    ...walkMarkdownFiles(join(root, '.agents')),
  ];
  const repoPathRe =
    /^(?:packages|apps|docs|scripts|tests|library|examples|\.agents|\.github)\/[^\s`]+$/;
  let checked = 0;
  for (const file of files) {
    const content = stripFences(readLf(file));
    for (const match of content.matchAll(inlineCodeRe)) {
      const token = (match[1] ?? '').trim();
      if (!repoPathRe.test(token) || /[*<>{}]/.test(token)) continue;
      const cleaned = token.replace(/#.*$/, '').replace(/\/$/, '');
      checked += 1;
      assert.ok(
        existsSync(join(root, cleaned)),
        `Stale backticked repo path '${token}' in ${relative(root, file)}`,
      );
    }
  }
  assert.ok(
    checked >= 15,
    `Expected at least 15 backticked repo paths, checked ${checked}`,
  );
});

test('.agents/README.md index stays in bidirectional parity with .agents/skills and .agents/workflows', () => {
  const readmePath = join(root, '.agents/README.md');
  const readmeContent = stripFences(readLf(readmePath));
  const links = [...readmeContent.matchAll(linkRe)].map((m) => m[1] ?? '');

  const indexedSkills = new Set(
    links
      .map((target) => /^skills\/([^/]+)\/SKILL\.md$/.exec(target)?.[1])
      .filter((name): name is string => Boolean(name)),
  );
  const actualSkills = new Set(listSkillDirs(join(root, '.agents/skills')));
  assert.deepEqual(
    [...indexedSkills].sort(),
    [...actualSkills].sort(),
    '.agents/README.md skill links must match .agents/skills/* directories 1:1',
  );

  const indexedWorkflows = new Set(
    links
      .map((target) => /^workflows\/([^/#]+\.md)$/.exec(target)?.[1])
      .filter((name): name is string => Boolean(name)),
  );
  const workflowFiles = readdirSync(join(root, '.agents/workflows'))
    .filter((name) => name.endsWith('.md'))
    .sort();
  for (const indexed of indexedWorkflows) {
    assert.ok(
      workflowFiles.includes(indexed),
      `.agents/README.md links missing workflow workflows/${indexed}`,
    );
  }
  for (const file of workflowFiles) {
    if (indexedWorkflows.has(file)) continue;
    // Unindexed workflow files are permitted only as tiny redirect stubs to a live skill.
    const full = join(root, '.agents/workflows', file);
    const body = readLf(full).trimEnd();
    const lines = body.split('\n').length;
    assert.ok(
      lines <= 5 && /\(\.\.\/skills\/[^)]+\/SKILL\.md\)/.test(body),
      `Unindexed workflow .agents/workflows/${file} must either be linked in .agents/README.md or be a <=5-line redirect stub to ../skills/*/SKILL.md`,
    );
  }
});

test('npm run scripts cited in root guidance exist in the owning package.json', () => {
  const rootPkg = JSON.parse(readLf(join(root, 'package.json'))) as {
    scripts?: Record<string, string>;
    workspaces?: string[];
  };
  const rootScripts = new Set(Object.keys(rootPkg.scripts ?? {}));
  const workspaceScripts = new Map<string, Set<string>>();
  for (const wsDir of rootPkg.workspaces ?? []) {
    const wsPkg = JSON.parse(readLf(join(root, wsDir, 'package.json'))) as {
      name: string;
      scripts?: Record<string, string>;
    };
    workspaceScripts.set(wsPkg.name, new Set(Object.keys(wsPkg.scripts ?? {})));
  }

  const files = [
    join(root, 'AGENTS.md'),
    ...walkMarkdownFiles(join(root, '.agents')),
  ];
  const npmRunRe =
    /\bnpm\s+run\s+(<[^>]+>|[a-zA-Z0-9:_-]+)(?:\s+--workspace\s+(<[^>]+>|[@a-zA-Z0-9/_-]+))?/g;
  let checked = 0;
  for (const file of files) {
    const content = readLf(file);
    for (const match of content.matchAll(npmRunRe)) {
      const script = match[1] ?? '';
      const workspace = match[2];
      if (!script || script.startsWith('<')) continue;
      checked += 1;
      if (workspace) {
        if (workspace.startsWith('<')) continue;
        const scripts = workspaceScripts.get(workspace);
        assert.ok(
          scripts,
          `Unknown workspace '${workspace}' in ${relative(root, file)}`,
        );
        assert.ok(
          scripts.has(script),
          `Unknown script '${script}' for workspace '${workspace}' in ${relative(root, file)}`,
        );
      } else {
        assert.ok(
          rootScripts.has(script),
          `Unknown root npm script '${script}' referenced in ${relative(root, file)}`,
        );
      }
    }
  }
  assert.ok(
    checked >= 15,
    `Expected at least 15 npm run citations, checked ${checked}`,
  );
});

test('documented authoring function list matches Python FUNCTION_CALLS and core operations', () => {
  const authoringMd = readLf(
    join(root, 'packages/cso-python/src/cso_python/authoring.md'),
  );
  const countMatch = /the\s+(\d+)\s+calls\s+below/.exec(authoringMd);
  assert.ok(countMatch, 'Missing documented function count in authoring.md');
  const listLine = authoringMd
    .split('\n')
    .find((line) => line.startsWith('`abs`,'));
  assert.ok(listLine, 'Missing documented function list line in authoring.md');
  const docNames = [...listLine.matchAll(/`([a-z0-9_]+)`/g)].map(
    (m) => m[1] ?? '',
  );

  const functionCallsPy = readLf(
    join(root, 'packages/cso-python/src/cso_python/function_calls.py'),
  );
  const pyEntries = [
    ...functionCallsPy.matchAll(/FunctionCall\(\s*"([^"]+)"\s*,\s*"([^"]+)"/g),
  ].map((m) => ({ name: m[1] ?? '', id: m[2] ?? '' }));
  assert.ok(pyEntries.length > 0, 'Failed to parse FUNCTION_CALLS');

  assert.equal(Number(countMatch[1]), pyEntries.length);
  assert.deepEqual(
    [...docNames].sort(),
    pyEntries.map((entry) => entry.name).sort(),
    'authoring.md function list must match function_calls.py FUNCTION_CALLS',
  );

  const numericTs = readLf(
    join(root, 'packages/cso-core/src/semantics/numeric.ts'),
  );
  const coreIds = new Set(
    [...numericTs.matchAll(/['"](fg\.[a-z0-9_]+)['"]/g)].map((m) => m[1] ?? ''),
  );
  for (const entry of pyEntries) {
    assert.ok(
      coreIds.has(entry.id),
      `Python function '${entry.name}' (${entry.id}) missing from packages/cso-core/src/semantics/numeric.ts`,
    );
  }
});

function extractH2Section(
  markdown: string,
  heading: string,
): string | undefined {
  const lines = markdown.split('\n');
  const start = lines.indexOf(`## ${heading}`);
  if (start === -1) return undefined;
  const end = lines.findIndex(
    (line, index) => index > start && line.startsWith('## '),
  );
  return lines.slice(start + 1, end === -1 ? lines.length : end).join('\n');
}

test('docs/contracts.md context metadata whitelist matches prepare-context.ts', () => {
  const contractsMd = readLf(join(root, 'docs/contracts.md'));
  const sectionBody = extractH2Section(
    contractsMd,
    'Context metadata whitelist',
  );
  assert.ok(
    sectionBody !== undefined,
    'Missing Context metadata whitelist section in docs/contracts.md',
  );
  const parenMatch = /entries\s*\(([^)]+)\)/.exec(sectionBody);
  assert.ok(parenMatch, 'Missing parenthesized key list in docs/contracts.md');
  const docKeys = [...(parenMatch[1] ?? '').matchAll(/`([^`]+)`/g)].map(
    (m) => m[1] ?? '',
  );

  const prepareContextTs = readLf(
    join(root, 'packages/cso-core/src/preparation/prepare-context.ts'),
  );
  const mapMatch = /const fields = new Map\(\[([\s\S]*?)\]\);/.exec(
    prepareContextTs,
  );
  assert.ok(mapMatch, 'Missing fields map in prepare-context.ts');
  const codeKeys = [...(mapMatch[1] ?? '').matchAll(/\[\s*'([^']+)'\s*,/g)].map(
    (m) => m[1] ?? '',
  );

  assert.deepEqual(
    docKeys,
    codeKeys,
    'docs/contracts.md context metadata whitelist must match prepare-context.ts fields map',
  );
});

test('ADR numeric prefixes under docs/adr are unique', () => {
  const seen = new Map<string, string>();
  for (const name of readdirSync(join(root, 'docs/adr')).sort()) {
    const match = /^(\d{4})-.+\.md$/.exec(name);
    if (!match) continue;
    const prefix = match[1] ?? '';
    const existing = seen.get(prefix);
    assert.equal(
      existing,
      undefined,
      `Duplicate ADR prefix ${prefix}: ${existing} and ${name}`,
    );
    seen.set(prefix, name);
  }
  assert.ok(seen.size > 0, 'Expected numbered ADRs under docs/adr');
});

test('every repo and package-owned skill declares valid, concise frontmatter matching its directory name', () => {
  const bases = [
    join(root, '.agents/skills'),
    join(root, 'packages/cso-python/src/cso_python/authoring/skills'),
  ];
  for (const base of bases) {
    const dirs = listSkillDirs(base);
    assert.ok(dirs.length > 0, `Expected skills under ${base}`);
    for (const dir of dirs) {
      const skillPath = join(base, dir, 'SKILL.md');
      assert.ok(existsSync(skillPath), `Missing ${skillPath}`);
      const content = readLf(skillPath);
      const fm = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*\n/.exec(content);
      assert.ok(fm, `Missing YAML frontmatter in ${skillPath}`);
      const body = fm[1] ?? '';
      const nameMatch = /^name:\s*(.+)$/m.exec(body);
      const { text: description, hasBlankLine } =
        extractFrontmatterDescription(body);
      assert.equal(
        nameMatch?.[1]?.trim(),
        dir,
        `Skill name mismatch in ${skillPath}`,
      );
      assert.ok(
        description.length > 10,
        `Skill description too short in ${skillPath}`,
      );
      assert.ok(
        description.length <= 240,
        `Skill description in ${skillPath} has ${description.length} chars (budget <= 240)`,
      );
      assert.equal(
        hasBlankLine,
        false,
        `Skill description in ${skillPath} must stay a single paragraph`,
      );
      if (toPosix(base).endsWith('authoring/skills')) {
        assert.equal(
          /^disable-model-invocation:/m.test(body),
          false,
          `Exported downstream skill ${skillPath} must stay model-invocable for upgrade auto-discovery`,
        );
        assert.match(
          description,
          /\buse when\b/i,
          `Exported downstream skill ${skillPath} description must include explicit "Use when ..." trigger wording`,
        );
      }
    }
  }
});

test('shared authoring rules stay single-sourced in cso-python without template skill copies', () => {
  const contract = readLf(
    join(root, 'packages/cso-python/src/cso_python/authoring.md'),
  );
  assert.match(contract, /^## Core invariants$/m);
  assert.match(contract, /Bare one-letter variable glyphs/i);
  assert.match(contract, /illustrative default/i);

  assert.equal(
    existsSync(join(root, 'packages/create-cs-object/template/.agents')),
    false,
    'create-cs-object/template must not carry static .agents skill copies; setup exports them from cs-object',
  );

  const repoSkillFiles = listSkillDirs(join(root, '.agents/skills')).map(
    (name) => `.agents/skills/${name}/SKILL.md`,
  );
  const pkgSkillFiles = listSkillDirs(
    join(root, 'packages/cso-python/src/cso_python/authoring/skills'),
  ).map(
    (name) =>
      `packages/cso-python/src/cso_python/authoring/skills/${name}/SKILL.md`,
  );

  const routingAndSkillFiles = [
    'AGENTS.md',
    'docs/authoring.md',
    'library/README.md',
    ...repoSkillFiles,
    ...pkgSkillFiles,
    'packages/create-cs-object/template/AGENTS.md',
    'packages/create-cs-object/template/authoring.md',
    'packages/create-cs-object/template/README.md',
    'packages/create-cs-object/artifact-template/AGENTS.md',
    'packages/create-cs-object/artifact-template/README.md',
  ];
  const forbiddenDuplicateRuleProse: RegExp[] = [
    /bare one-letter variable glyphs/i,
    /illustrative default/i,
    /#dbeaf4/i,
    /Keep three judgments separate/i,
    /asin.*acos.*atan.*atan2/i,
    /designBasis.*limitations.*designStandard/i,
    /\b(?:TEXT_DUPLICATES_BOUNDS|COMMENT_DUPLICATES_CHOICES|TEXT_GLOSSARY_REDUNDANT)\b/,
    /ExecutionResponseSchema.*protocolVersion/i,
  ];
  for (const rel of routingAndSkillFiles) {
    const content = stripFences(readLf(join(root, rel)));
    for (const pattern of forbiddenDuplicateRuleProse) {
      assert.equal(
        pattern.test(content),
        false,
        `${rel} duplicates rule prose (${pattern}) owned by packages/cso-python/src/cso_python/authoring.md, metadata-and-layout.md, or docs/contracts.md`,
      );
    }
  }

  // Structural line budgets keep entrypoints and skills concise rather than accumulating rule prose.
  const lineBudgets: Record<string, number> = {
    'AGENTS.md': 60,
    'packages/create-cs-object/template/AGENTS.md': 30,
    'packages/create-cs-object/artifact-template/AGENTS.md': 25,
    ...Object.fromEntries(repoSkillFiles.map((rel) => [rel, 55])),
    ...Object.fromEntries(pkgSkillFiles.map((rel) => [rel, 50])),
  };
  for (const [rel, maxLines] of Object.entries(lineBudgets)) {
    const lines = readLf(join(root, rel)).trimEnd().split('\n').length;
    assert.ok(
      lines <= maxLines,
      `${rel} has ${lines} lines (budget <= ${maxLines}); move detailed rules into packages/cso-python/src/cso_python/authoring.md`,
    );
  }
});

test('create-cs-object templates enforce LF on Markdown, include bridges, and keep zero filler text()', () => {
  for (const attrsPath of [
    join(root, '.gitattributes'),
    join(root, 'packages/create-cs-object/template/.gitattributes'),
  ]) {
    assert.match(
      readLf(attrsPath),
      /^\*\.md text eol=lf$/m,
      `${attrsPath} must lock Markdown files to LF for Windows --check parity`,
    );
  }

  const tpl = join(root, 'packages/create-cs-object/template');
  for (const rel of [
    'AGENTS.md',
    'CLAUDE.md',
    'authoring.md',
    'scripts/cso.ts',
    'calculations/report.cso.py',
  ]) {
    assert.ok(existsSync(join(tpl, rel)), `Missing template/${rel}`);
  }
  assert.equal(readLf(join(tpl, 'CLAUDE.md')).trim(), '@AGENTS.md');

  const artifactTpl = join(root, 'packages/create-cs-object/artifact-template');
  for (const rel of ['AGENTS.md', 'CLAUDE.md', 'README.md']) {
    assert.ok(
      existsSync(join(artifactTpl, rel)),
      `Missing artifact-template/${rel}`,
    );
  }
  assert.equal(readLf(join(artifactTpl, 'CLAUDE.md')).trim(), '@AGENTS.md');

  const report = readLf(join(tpl, 'calculations/report.cso.py'));
  assert.equal(
    /\btext\s*\(/.test(report),
    false,
    'report.cso.py must not call text()',
  );
  assert.match(report, /bounds\(ge=0\)/);
});
