import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { resolvePython } from '../../scripts/resolve-python.ts';

const repoRoot = join(import.meta.dirname, '../..');
const python = resolvePython(repoRoot);
const cli = join(repoRoot, 'packages/cso-cli/dist/cli.js');
const directory = mkdtempSync(join(tmpdir(), 'cso-standalone-checks-'));
const sourcePath = join(directory, 'member_check.cso.py');

const memberCheckSource = `from typing import Annotated, TypeAlias
from cso_python import applicable, bounds, calculation, check, document_section, section, symbol

MomentDemand: TypeAlias = Annotated[
    float,
    symbol(glyph="M_{Ed}", description="Design bending moment", unit="kN*m"),
    bounds(ge=0.0),
]
MomentCapacity: TypeAlias = Annotated[
    float,
    symbol(glyph="M_{Rd}", description="Design moment resistance", unit="kN*m"),
    bounds(gt=0.0),
]
Slenderness: TypeAlias = Annotated[
    float,
    symbol(glyph=r"\\lambda_{LT}", description="Non-dimensional slenderness", unit=""),
    bounds(ge=0.0),
]


@calculation(
    id="member_check",
    title="Standalone member bending check",
    metadata={"keyOutputs": ["utilization", "reserve"]},
)
@section(id="member_check", title="Standalone member bending check", root=True)
def member_check(
    moment_demand: MomentDemand = 80.0,
    moment_capacity: MomentCapacity = 100.0,
    slenderness: Slenderness = 1.2,
):
    utilization: Annotated[
        float,
        symbol(glyph="u_{util}", description="Bending utilization ratio", unit=""),
    ] = moment_demand / moment_capacity
    check(
        id="bending-util",
        targets=("utilization",),
        explanation="Bending utilization does not exceed 1.0",
        predicate=utilization <= 1.0,
    )
    applicable(
        id="slenderness-limit",
        targets=("utilization",),
        explanation="Slenderness ratio does not exceed 3.0",
        predicate=slenderness <= 3.0,
    )
    with document_section(id="reserve_section", title="Reserve capacity"):
        reserve: Annotated[
            float,
            symbol(glyph="r_{res}", description="Remaining utilization margin", unit=""),
        ] = 1.0 - utilization
        check(
            id="reserve-positive",
            targets=("reserve",),
            explanation="Positive reserve margin",
            predicate=reserve >= 0.0,
        )
    return {"utilization": utilization, "reserve": reserve}
`;

function runCli(...args: string[]) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd: repoRoot,
    encoding: 'utf8',
    env: {
      ...process.env,
      PYTHON: python,
    },
  });
}

beforeAll(() => {
  writeFileSync(sourcePath, memberCheckSource, 'utf8');
});

afterAll(() => {
  rmSync(directory, { recursive: true, force: true });
});

test('standalone root-level check() and applicable() lint, verify, and pass html --check-layout across Pass, Fail, and Not-applicable cases', () => {
  const lint = runCli('lint', sourcePath, '--json');
  expect(lint.status, lint.stdout || lint.stderr).toBe(0);

  const cases = [
    {
      name: 'pass',
      inputs: ['--input', 'moment_demand=80', '--input', 'slenderness=1.2'],
      expectTokens: [
        'data-check="bending-util"',
        'data-check-result="pass"',
        'data-applicability="slenderness-limit"',
        'data-applicability-result="applicable"',
        'data-check="reserve-positive"',
      ],
    },
    {
      name: 'fail',
      inputs: ['--input', 'moment_demand=125', '--input', 'slenderness=1.2'],
      expectTokens: [
        'data-check="bending-util"',
        'data-check-result="fail"',
        'data-applicability="slenderness-limit"',
        'data-applicability-result="applicable"',
        'data-check="reserve-positive"',
      ],
    },
    {
      name: 'not-applicable',
      inputs: ['--input', 'moment_demand=80', '--input', 'slenderness=4.5'],
      expectTokens: [
        'data-check="bending-util"',
        'data-check-result="not-applicable"',
        'data-applicability="slenderness-limit"',
        'data-applicability-result="not-applicable"',
        'Not applicable. Slenderness ratio does not exceed 3.0',
      ],
    },
  ];

  for (const entry of cases) {
    const verify = runCli(
      'verify',
      sourcePath,
      '--function',
      'member_check',
      ...entry.inputs,
      '--format',
      'json',
    );
    expect(verify.status, verify.stdout || verify.stderr).toBe(0);

    const outPath = join(directory, `${entry.name}.html`);
    const html = runCli(
      'html',
      sourcePath,
      '--function',
      'member_check',
      ...entry.inputs,
      '--out',
      outPath,
      '--check-layout',
      '--format',
      'json',
    );
    expect(html.status, html.stdout || html.stderr).toBe(0);
    const rendered = readFileSync(outPath, 'utf8');
    for (const token of entry.expectTokens) {
      expect(rendered, `${entry.name}: missing ${token}`).toContain(token);
    }
  }
}, 180_000);
