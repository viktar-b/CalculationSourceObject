import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const fenceRe = /^```[\s\S]*?^```/gm;
const linkRe = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
const headingRe = /^(#{1,6})\s+(.+?)\s*$/gm;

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
  const content = readFileSync(filePath, 'utf8');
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
      const anchors = headingAnchors(readFileSync(dest, 'utf8'));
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

test('docs/authoring.md stays a lean redirect with no stale document version 3', () => {
  const path = join(root, 'docs/authoring.md');
  const content = readFileSync(path, 'utf8');
  const lines = content.trimEnd().split('\n').length;
  assert.ok(lines < 70, `docs/authoring.md has ${lines} lines (expected < 70)`);
  assert.equal(/document version 3/i.test(content), false);
});

test('all relative markdown links and anchors resolve across guidance and skill docs', () => {
  const repoSkills = listSkillDirs(join(root, '.agents/skills')).map((name) =>
    join(root, '.agents/skills', name, 'SKILL.md'),
  );
  const files = [
    join(root, 'AGENTS.md'),
    join(root, 'docs/authoring.md'),
    join(root, 'docs/contracts.md'),
    join(root, '.agents/README.md'),
    join(root, '.agents/workflows/function-support.md'),
    join(root, '.agents/workflows/verification.md'),
    ...repoSkills,
  ];
  for (const file of files) {
    assertLinksResolve(file);
  }
});

test('every skill file declares valid frontmatter matching its directory name', () => {
  const bases = [
    join(root, '.agents/skills'),
    join(root, 'packages/create-cs-object/template/.agents/skills'),
  ];
  for (const base of bases) {
    const dirs = listSkillDirs(base);
    assert.ok(dirs.length > 0, `Expected skills under ${base}`);
    for (const dir of dirs) {
      const skillPath = join(base, dir, 'SKILL.md');
      assert.ok(existsSync(skillPath), `Missing ${skillPath}`);
      const content = readFileSync(skillPath, 'utf8');
      const fm = /^---\n([\s\S]*?)\n---\n/.exec(content);
      assert.ok(fm, `Missing YAML frontmatter in ${skillPath}`);
      const body = fm[1] ?? '';
      const nameMatch = /^name:\s*(.+)$/m.exec(body);
      const descMatch = /^description:\s*(.+)$/m.exec(body);
      assert.equal(
        nameMatch?.[1]?.trim(),
        dir,
        `Skill name mismatch in ${skillPath}`,
      );
      assert.ok(
        (descMatch?.[1]?.trim().length ?? 0) > 10,
        `Skill description too short in ${skillPath}`,
      );
    }
  }
});

test('create-cs-object template includes cso launcher, starter skills, and zero filler text()', () => {
  const tpl = join(root, 'packages/create-cs-object/template');
  for (const rel of [
    'scripts/cso.ts',
    '.agents/skills/author-calc/SKILL.md',
    '.agents/skills/review-calc/SKILL.md',
    'calculations/report.cso.py',
  ]) {
    assert.ok(existsSync(join(tpl, rel)), `Missing template/${rel}`);
  }
  const report = readFileSync(join(tpl, 'calculations/report.cso.py'), 'utf8');
  assert.equal(/\btext\s*\(/.test(report), false, 'report.cso.py must not call text()');
  assert.match(report, /bounds\(ge=0\)/);
});
