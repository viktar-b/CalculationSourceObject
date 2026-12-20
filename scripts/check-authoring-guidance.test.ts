import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const fenceRe = /^```[\s\S]*?^```/gm;
const linkRe = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
const headingRe = /^(#{1,6})\s+(.+?)\s*$/gm;

function readLf(filePath: string): string {
  return readFileSync(filePath, 'utf8').replaceAll('\r\n', '\n');
}

function stripFences(markdown: string): string {
  return markdown.replace(fenceRe, '');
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

function extractFrontmatterDescription(body: string): string {
  const lines = body.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    if (!line.startsWith('description:')) continue;
    const raw = line.slice('description:'.length).trim();
    if (raw === '>' || raw === '|' || raw === '>-' || raw === '|-') {
      const parts: string[] = [];
      for (let j = i + 1; j < lines.length; j += 1) {
        const follow = lines[j] ?? '';
        if (follow.startsWith(' ') || follow.startsWith('\t')) {
          parts.push(follow.trim());
        } else if (follow.trim() === '') {
          continue;
        } else {
          break;
        }
      }
      return parts.join(' ').trim();
    }
    return raw.replace(/^["']|["']$/g, '').trim();
  }
  return '';
}

test('docs/authoring.md stays a lean redirect with no stale document version 3', () => {
  const path = join(root, 'docs/authoring.md');
  const content = readLf(path);
  const lines = content.trimEnd().split('\n').length;
  assert.ok(lines < 70, `docs/authoring.md has ${lines} lines (expected < 70)`);
  assert.equal(/document version 3/i.test(content), false);
});

test('all relative markdown links and anchors resolve across guidance, package, and skill docs', () => {
  const repoSkills = listSkillDirs(join(root, '.agents/skills')).map((name) =>
    join(root, '.agents/skills', name, 'SKILL.md'),
  );
  const refDocs = readdirSync(
    join(root, 'packages/cso-python/src/cso_python/authoring/references'),
  )
    .filter((name) => name.endsWith('.md'))
    .sort()
    .map((name) =>
      join(
        root,
        'packages/cso-python/src/cso_python/authoring/references',
        name,
      ),
    );
  const adrDocs = readdirSync(join(root, 'docs/adr'))
    .filter((name) => name.endsWith('.md'))
    .sort()
    .map((name) => join(root, 'docs/adr', name));
  const files = [
    join(root, 'AGENTS.md'),
    join(root, 'docs/authoring.md'),
    join(root, 'docs/code-map.md'),
    join(root, 'docs/contracts.md'),
    join(root, 'docs/development.md'),
    join(root, 'library/README.md'),
    join(root, 'packages/cso-core/README.md'),
    join(root, 'packages/cso-python/README.md'),
    join(root, 'packages/cso-python/src/cso_python/authoring.md'),
    join(root, 'packages/create-cs-object/README.md'),
    join(root, '.agents/README.md'),
    join(root, '.agents/workflows/function-support.md'),
    join(root, '.agents/workflows/verification.md'),
    ...adrDocs,
    ...refDocs,
    ...repoSkills,
  ];
  for (const file of files) {
    assertLinksResolve(file);
  }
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

test('every repo and package-owned skill declares valid frontmatter matching its directory name', () => {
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
      const description = extractFrontmatterDescription(body);
      assert.equal(
        nameMatch?.[1]?.trim(),
        dir,
        `Skill name mismatch in ${skillPath}`,
      );
      assert.ok(
        description.length > 10,
        `Skill description too short in ${skillPath}`,
      );
      if (base.endsWith('authoring/skills')) {
        assert.equal(
          /^disable-model-invocation:/m.test(body),
          false,
          `Exported downstream skill ${skillPath} must stay model-invocable for upgrade auto-discovery`,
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
  ];
  for (const rel of routingAndSkillFiles) {
    const content = stripFences(readLf(join(root, rel)));
    for (const pattern of forbiddenDuplicateRuleProse) {
      assert.equal(
        pattern.test(content),
        false,
        `${rel} duplicates rule prose (${pattern}) owned by packages/cso-python/src/cso_python/authoring.md or metadata-and-layout.md`,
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
  assert.equal(/\btext\s*\(/.test(report), false, 'report.cso.py must not call text()');
  assert.match(report, /bounds\(ge=0\)/);
});
