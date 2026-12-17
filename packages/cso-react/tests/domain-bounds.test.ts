import { createHash } from 'node:crypto';
import {
  ArtifactPlanSchema,
  type ExecutionPayload,
  type InputBounds,
  type PreparedDocument,
  PreparedDocumentSchema,
  type SheetDocument,
  sourceClosureHash,
} from '@cs-object/core';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import { ArtifactCalculator } from '../src/ArtifactCalculator.tsx';
import { FormulaSheet } from '../src/FormulaSheet.tsx';
import { FormulaSheetSymbolRow } from '../src/formula-sheet/FormulaSheetSymbolRow.tsx';
import { SymbolDomainView } from '../src/formula-sheet/SymbolDomainView.tsx';
import { PreparedFormulaSheet } from '../src/PreparedFormulaSheet.tsx';
import { prepareExecutionDocument } from '../src/prepare-document.ts';
import { WorkspaceInputs } from '../src/workspace/CalculationWorkspace.tsx';

const render = (element: ReturnType<typeof createElement>): string =>
  renderToStaticMarkup(element);

const pinPoints = (html: string): string | undefined =>
  /<polygon points="([^"]+)"/.exec(html)?.[1];

const pinX = (html: string): number => {
  const points = pinPoints(html);
  if (!points) throw new Error(`Expected diamond pin in ${html}`);
  return Number(points.split(',')[0]);
};

const makeSheet = (bounds?: InputBounds, comment = '', value = 25): SheetDocument => ({
  id: 'domain-sheet',
  title: 'Domain sheet',
  rootSectionId: 'root',
  sections: [{ id: 'root', title: 'Inputs', items: [{ kind: 'symbol', id: 't' }] }],
  symbols: [
    {
      id: 't',
      glyph: 't_f',
      description: 'Flange thickness',
      unit: 'mm',
      comment,
      ...(bounds ? { bounds } : {}),
      valueTree: {
        rootKey: 'v',
        result: { kind: 'number', value },
        nodes: [{ kind: 'literal', key: 'v', value: { kind: 'number', value } }],
      },
    },
  ],
});

describe('SymbolDomainView', () => {
  test('renders one-sided lower and upper rays (open and closed) with zero-bound unit omission', () => {
    const gtZero = render(
      createElement(SymbolDomainView, {
        domain: { kind: 'bounds', bounds: { gt: 0 }, glyph: 'b', unit: 'mm' },
      }),
    );
    expect(gtZero).toContain('class="cso-domain-onesided" data-domain="bounds"');
    expect(gtZero).toContain('class="cso-domain-ray"');
    expect(gtZero).toContain('<circle cx="4" cy="5" r="2.6" fill="#ffffff"');
    expect(gtZero).toContain('<polygon points="20.5,2.3 25,5 20.5,7.7"');
    expect(gtZero).toContain('<mo>&gt;</mo><mn>0</mn>');
    expect(gtZero).not.toContain('<mi>b</mi>');
    expect(gtZero).not.toContain('cso-domain-unit');

    const geNegZero = render(
      createElement(SymbolDomainView, {
        domain: { kind: 'bounds', bounds: { ge: -0 }, glyph: 'b', unit: 'mm' },
      }),
    );
    expect(geNegZero).toContain('<circle cx="4" cy="5" r="2.6" fill="#334155"');
    expect(geNegZero).toContain('<mo>≥</mo><mn>0</mn>');
    expect(geNegZero).not.toContain('cso-domain-unit');

    const gePositive = render(
      createElement(SymbolDomainView, {
        domain: { kind: 'bounds', bounds: { ge: 1.1 }, glyph: 't', unit: 'mm' },
      }),
    );
    expect(gePositive).toContain('<mo>≥</mo><mn>1.1</mn>');
    expect(gePositive).toContain('<span class="cso-domain-unit">mm</span>');

    const ltUpper = render(
      createElement(SymbolDomainView, {
        domain: { kind: 'bounds', bounds: { lt: 150 }, glyph: 't', unit: 'mm', value: 200 },
        showGlyphForOneSided: true,
      }),
    );
    expect(ltUpper).toContain('cso-domain-ray is-invalid');
    expect(ltUpper).toContain('<circle cx="22" cy="5" r="2.6" fill="#ffffff" stroke="#b42318"');
    expect(ltUpper).toContain('<polygon points="5.5,2.3 1,5 5.5,7.7" fill="#b42318"');
    expect(ltUpper).toContain('<mi>t</mi></mrow><mo>&lt;</mo><mn>150</mn>');
    expect(ltUpper).toContain('<span class="cso-domain-unit">mm</span>');

    const leUpper = render(
      createElement(SymbolDomainView, {
        domain: { kind: 'bounds', bounds: { le: -3 }, glyph: 'z', unit: 'm' },
      }),
    );
    expect(leUpper).toContain('<circle cx="22" cy="5" r="2.6" fill="#334155"');
    expect(leUpper).toContain('<mo>≤</mo><mn>−3</mn>');
    expect(leUpper).toContain('<span class="cso-domain-unit">m</span>');
  });

  test('renders two-sided gauge with midpoint scaling, interior clamping, boundary touch, symbolicOnly and invalid states', () => {
    const mid = render(
      createElement(SymbolDomainView, {
        domain: {
          kind: 'bounds',
          bounds: { gt: 0, le: 150 },
          glyph: 't_f',
          unit: 'mm',
          value: 75,
        },
      }),
    );
    expect(mid).toContain('class="cso-domain-gauge" data-domain="bounds"');
    expect(mid).toContain('viewBox="0 0 120 12"');
    expect(mid).toContain('<mn>0</mn><mo>&lt;</mo>');
    expect(mid).toContain('<msub><mi>t</mi><mi>f</mi></msub>');
    expect(mid).toContain('<mo>≤</mo><mn>150</mn>');
    expect(mid).toContain('<span class="cso-domain-unit">mm</span>');
    expect(mid).toContain('<circle cx="10" cy="6" r="2.7" fill="#ffffff"');
    expect(mid).toContain('<circle cx="110" cy="6" r="2.7" fill="#334155"');
    expect(pinX(mid)).toBe(60);

    const overflowSafe = render(
      createElement(SymbolDomainView, {
        domain: {
          kind: 'bounds',
          bounds: { ge: -1e308, le: 1e308 },
          glyph: 'x',
          value: 0,
        },
      }),
    );
    expect(pinX(overflowSafe)).toBe(60);
    expect(overflowSafe).toContain('<msup><mn>10</mn><mn>308</mn></msup>');

    const nearOpenLo = render(
      createElement(SymbolDomainView, {
        domain: { kind: 'bounds', bounds: { gt: 0, le: 150 }, glyph: 't', value: 0.001 },
      }),
    );
    expect(pinX(nearOpenLo)).toBe(16);

    const touchClosedHi = render(
      createElement(SymbolDomainView, {
        domain: { kind: 'bounds', bounds: { gt: 0, le: 150 }, glyph: 't', value: 150 },
      }),
    );
    expect(pinX(touchClosedHi)).toBe(110);

    const touchClosedLo = render(
      createElement(SymbolDomainView, {
        domain: { kind: 'bounds', bounds: { ge: 0.5, lt: 1.5 }, glyph: 'x', value: 0.5 },
      }),
    );
    expect(pinX(touchClosedLo)).toBe(10);
    expect(touchClosedLo).toContain('<mn>0.5</mn>');
    expect(touchClosedLo).not.toContain('0.50');

    const symbolic = render(
      createElement(SymbolDomainView, {
        domain: {
          kind: 'bounds',
          bounds: { gt: 0, le: 150 },
          glyph: 't',
          value: -5,
          symbolicOnly: true,
        },
      }),
    );
    expect(pinPoints(symbolic)).toBeUndefined();
    expect(symbolic).not.toContain('is-invalid');

    const lowInvalid = render(
      createElement(SymbolDomainView, {
        domain: { kind: 'bounds', bounds: { gt: 0, le: 150 }, glyph: 't', value: 0 },
      }),
    );
    expect(lowInvalid).toContain('cso-domain-gauge-label is-invalid');
    expect(pinX(lowInvalid)).toBe(4);
    expect(lowInvalid).toContain('x1="1" y1="6" x2="7.2" y2="6" stroke="#b42318" stroke-width="1.35"');
    expect(lowInvalid).toContain('fill="#b42318"');

    const highInvalid = render(
      createElement(SymbolDomainView, {
        domain: { kind: 'bounds', bounds: { gt: 0, le: 150 }, glyph: 't', value: 200 },
      }),
    );
    expect(highInvalid).toContain('cso-domain-gauge-label is-invalid');
    expect(pinX(highInvalid)).toBe(116);
    expect(highInvalid).toContain('x1="112.8" y1="6" x2="119" y2="6" stroke="#b42318" stroke-width="1.35"');
  });

  test('renders scientific bounds without rounding and respects reason / hideReason', () => {
    const html = render(
      createElement(SymbolDomainView, {
        domain: {
          kind: 'bounds',
          bounds: { gt: 1.25e-7, reason: 'EN 10025-2 Table 7' },
          glyph: 't',
        },
      }),
    );
    expect(html).toContain('<mn>1.25</mn>');
    expect(html).toContain('<msup><mn>10</mn><mn>−7</mn></msup>');
    expect(html).toContain('<span class="cso-domain-reason">EN 10025-2 Table 7</span>');

    const hidden = render(
      createElement(SymbolDomainView, {
        domain: {
          kind: 'bounds',
          bounds: { gt: 0, reason: 'EN 10025-2 Table 7' },
          glyph: 't',
        },
        hideReason: true,
      }),
    );
    expect(hidden).not.toContain('cso-domain-reason');
  });
});

describe('FormulaSheetSymbolRow & ArtifactCalculator & WorkspaceInputs', () => {
  test('keeps empty comment cell strictly empty and stacks domain above comment when present', () => {
    const emptySheet = makeSheet();
    const emptyHtml = render(
      createElement(FormulaSheetSymbolRow, {
        sheet: emptySheet,
        item: emptySheet.symbols[0],
        sheetItemIndex: 0,
      }),
    );
    expect(emptyHtml).toMatch(/class="[^"]*min-w-0[^"]*cso-quantity-comment"><\/div>/);

    const boundedSheet = makeSheet({ gt: 0, le: 150, reason: 'Plate limit' }, 'Measured plate.', 30);
    const boundedHtml = render(createElement(FormulaSheet, { sheet: boundedSheet }));
    const commentMatch = /class="[^"]*cso-quantity-comment">([\s\S]*?)<\/div><\/div><\/div><\/div>/.exec(
      boundedHtml,
    );
    expect(commentMatch?.[1]).toContain('data-domain="bounds"');
    expect(commentMatch?.[1]).toContain('Plate limit');
    expect(commentMatch?.[1].indexOf('data-domain="bounds"')).toBeLessThan(
      commentMatch?.[1].indexOf('Measured plate.') ?? -1,
    );
  });

  test('ArtifactCalculator renders inline bounds on input rows and WorkspaceInputs emits hints and min/max', () => {
    const plan = ArtifactPlanSchema.parse({
      version: 1,
      title: 'Plate check',
      sectionTitle: 'Inputs',
      inputs: [
        {
          name: 'thickness',
          description: 'Thickness',
          glyph: 't',
          unit: 'mm',
          numericType: 'float',
          default: 20,
          bounds: { gt: 0, le: 150 },
        },
      ],
      items: [],
      outputs: [{ name: 'thickness', symbol: 'thickness' }],
    });
    const reportHtml = render(createElement(ArtifactCalculator, { plan }));
    expect(reportHtml).toContain('data-domain="bounds"');
    expect(reportHtml).toContain('<mn>0</mn><mo>&lt;</mo>');
    expect(reportHtml).toContain('<mo>≤</mo><mn>150</mn>');

    const missingPlan = ArtifactPlanSchema.parse({
      ...plan,
      inputs: [{ ...plan.inputs[0], default: undefined }],
    });
    const missingHtml = render(createElement(ArtifactCalculator, { plan: missingPlan }));
    expect(missingHtml).toContain('Calculate to preview the report.');
    expect(missingHtml).not.toContain('cso-symbol-row');

    const inputsHtml = render(
      createElement(WorkspaceInputs, {
        fields: [
          { name: 'f_strict', description: 'Strict float', unit: 'mm', numericType: 'float', bounds: { gt: 0, lt: 10 } },
          { name: 'f_inc', description: 'Inclusive float', unit: 'mm', numericType: 'float', bounds: { ge: -0, le: 150 } },
          { name: 'i_strict', description: 'Strict int', unit: '', numericType: 'int', bounds: { gt: 0, lt: 10 } },
          { name: 'i_overflow', description: 'Huge int', unit: '', numericType: 'int', bounds: { gt: Number.MAX_SAFE_INTEGER } },
          { name: 'i_upper', description: 'Upper int', unit: '', numericType: 'int', bounds: { le: 5 } },
        ],
        values: { f_strict: '1', f_inc: '2', i_strict: '3', i_overflow: '', i_upper: '4' },
        onEdit: () => {},
        onCalculate: () => {},
      }),
    );

    const inputTag = (name: string): string => {
      const match = new RegExp(`<input[^>]*name="${name}"[^>]*>`).exec(inputsHtml);
      if (!match) throw new Error(`Missing input ${name}`);
      return match[0];
    };

    expect(inputsHtml).toContain('(0, 10)');
    expect(inputsHtml).toContain('[0, 150]');
    expect(inputsHtml).toContain(`&gt; ${Number.MAX_SAFE_INTEGER}`);
    expect(inputsHtml).toContain('≤ 5');

    expect(inputTag('f_strict')).not.toContain(' min=');
    expect(inputTag('f_strict')).not.toContain(' max=');
    expect(inputTag('f_inc')).toContain('min="0"');
    expect(inputTag('f_inc')).toContain('max="150"');
    expect(inputTag('i_strict')).toContain('min="1"');
    expect(inputTag('i_strict')).toContain('max="9"');
    expect(inputTag('i_overflow')).not.toContain(' min=');
    expect(inputTag('i_upper')).toContain('max="5"');
  });
});

describe('prepareExecutionDocument inheritedBounds & PreparedFormulaSheet constraints strip', () => {
  const span = (moduleId: string, line: number) => ({
    moduleId,
    start: { line, column: 0 },
    end: { line, column: 20 },
  });

  const buildExecution = (includeChildBounds: boolean): ExecutionPayload => {
    const moduleId = 'bounds.cso.py';
    const moduleHash = createHash('sha256').update('bounds-module').digest('hex');
    const sourceManifest = [{ moduleId, sha256: moduleHash }];
    const rootSectionId = JSON.stringify(['section', 'root', 'main']);
    const firstChildId = JSON.stringify(['section', 'root/c1', 'fn']);
    const firstChildSubId = JSON.stringify(['section', 'root/c1', 'sub']);
    const secondChildId = JSON.stringify(['section', 'root/c2', 'fn']);
    const thirdChildId = JSON.stringify(['section', 'root/c3', 'fn']);
    const tId = JSON.stringify(['symbol', 'root', 't']);
    const localChildId = JSON.stringify(['symbol', 'root/c1', 'k']);

    return {
      cso: {
        schemaVersion: '1.0.0',
        title: 'Bounds execution',
        source: { id: 'bounds', metadata: {} },
        rootSectionIds: [rootSectionId],
        sections: [
          {
            id: rootSectionId,
            title: 'Main',
            metadata: { invocationId: 'root', localId: 'main', location: span(moduleId, 1) },
            items: [
              {
                kind: 'symbol',
                symbol: {
                  id: tId,
                  glyph: 't_w',
                  unit: 'mm',
                  description: 'Web thickness',
                  bounds: { gt: 0 },
                  valueTree: {
                    rootKey: 'n1',
                    result: { kind: 'number', value: 12, numericKind: 'float' },
                    nodes: [
                      {
                        key: 'n1',
                        mode: 'LITERAL',
                        literal: { kind: 'number', value: 12, numericKind: 'float' },
                        result: { kind: 'number', value: 12, numericKind: 'float' },
                      },
                    ],
                  },
                  metadata: { invocationId: 'root', localId: 't', location: span(moduleId, 2) },
                },
              },
              { kind: 'section', id: firstChildId, metadata: { invocationId: 'root', location: span(moduleId, 3) } },
              { kind: 'section', id: secondChildId, metadata: { invocationId: 'root', location: span(moduleId, 4) } },
              { kind: 'section', id: thirdChildId, metadata: { invocationId: 'root', location: span(moduleId, 5) } },
            ],
          },
          {
            id: firstChildId,
            title: 'Child one',
            metadata: { invocationId: 'root/c1', localId: 'fn', location: span(moduleId, 10) },
            items: [
              {
                kind: 'symbol',
                symbol: {
                  id: localChildId,
                  glyph: 'k',
                  unit: '',
                  description: 'Local factor',
                  bounds: { ge: 1 },
                  valueTree: {
                    rootKey: 'n1',
                    result: { kind: 'number', value: 1.5, numericKind: 'float' },
                    nodes: [
                      {
                        key: 'n1',
                        mode: 'LITERAL',
                        literal: { kind: 'number', value: 1.5, numericKind: 'float' },
                        result: { kind: 'number', value: 1.5, numericKind: 'float' },
                      },
                    ],
                  },
                  metadata: { invocationId: 'root/c1', localId: 'k', location: span(moduleId, 11) },
                },
              },
              { kind: 'section', id: firstChildSubId, metadata: { invocationId: 'root/c1', location: span(moduleId, 12) } },
            ],
          },
          {
            id: firstChildSubId,
            title: 'Child one detail',
            metadata: { invocationId: 'root/c1', localId: 'sub', location: span(moduleId, 13) },
            items: [],
          },
          {
            id: secondChildId,
            title: 'Child two',
            metadata: { invocationId: 'root/c2', localId: 'fn', location: span(moduleId, 20) },
            items: [],
          },
          {
            id: thirdChildId,
            title: 'Child three',
            metadata: { invocationId: 'root/c3', localId: 'fn', location: span(moduleId, 30) },
            items: [],
          },
        ],
        detachedItems: [],
      },
      entry: {
        moduleId,
        function: 'main',
        sourceHash: moduleHash,
        invocationId: 'root',
        resolvedInputs: { t: 12 },
      },
      sourceManifest,
      sourceClosureHash: sourceClosureHash(sourceManifest),
      invocations: [
        {
          id: 'root',
          moduleId,
          function: 'main',
          resolvedInputs: { t: 12 },
          inputBindings: [
            {
              kind: 'parsedDefault',
              parameterName: 't',
              parameterLocation: span(moduleId, 1),
              value: 12,
              defaultLocation: span(moduleId, 1),
            },
          ],
          symbols: [
            {
              symbolId: tId,
              localId: 't',
              variableName: 't',
              definitionLocation: span(moduleId, 2),
              kind: 'input',
              givenSource: { kind: 'parameter', parameterName: 't' },
            },
          ],
        },
        {
          id: 'root/c1',
          parentInvocationId: 'root',
          callBindingName: 'c1',
          callSite: span(moduleId, 3),
          moduleId,
          function: 'child_one',
          resolvedInputs: { thickness: 12, k: 1.5 },
          inputBindings: [
            {
              kind: 'callerSymbol',
              parameterName: 'thickness',
              parameterLocation: span(moduleId, 10),
              source: { symbolId: tId, nodeKey: 'n1' },
              callerLocation: span(moduleId, 3),
            },
            {
              kind: 'parsedDefault',
              parameterName: 'k',
              parameterLocation: span(moduleId, 10),
              value: 1.5,
              defaultLocation: span(moduleId, 10),
            },
          ],
          symbols: [
            {
              symbolId: localChildId,
              localId: 'k',
              variableName: 'k',
              definitionLocation: span(moduleId, 11),
              kind: 'input',
              givenSource: { kind: 'parameter', parameterName: 'k' },
            },
          ],
        },
        {
          id: 'root/c2',
          parentInvocationId: 'root',
          callBindingName: 'c2',
          callSite: span(moduleId, 4),
          moduleId,
          function: 'child_two',
          resolvedInputs: { thickness: 12 },
          inputBindings: [
            {
              kind: 'callerSymbol',
              parameterName: 'thickness',
              parameterLocation: span(moduleId, 20),
              source: { symbolId: tId, nodeKey: 'n1' },
              callerLocation: span(moduleId, 4),
            },
          ],
          symbols: [],
        },
        {
          id: 'root/c3',
          parentInvocationId: 'root',
          callBindingName: 'c3',
          callSite: span(moduleId, 5),
          moduleId,
          function: 'child_three',
          resolvedInputs: { thickness: 12 },
          inputBindings: [
            {
              kind: 'callerSymbol',
              parameterName: 'thickness',
              parameterLocation: span(moduleId, 30),
              source: { symbolId: tId, nodeKey: 'n1' },
              callerLocation: span(moduleId, 5),
            },
          ],
          symbols: [],
        },
      ],
      observations: [
        {
          symbolId: tId,
          invocationId: 'root',
          kind: 'input',
          value: 12,
          numericKind: 'float',
          definitionLocation: span(moduleId, 2),
        },
        {
          symbolId: localChildId,
          invocationId: 'root/c1',
          kind: 'input',
          value: 1.5,
          numericKind: 'float',
          definitionLocation: span(moduleId, 11),
        },
      ],
      operationObservations: [],
      assets: [],
      versions: {
        pythonPackage: '0.1.0-synthetic',
        pythonInterpreter: 'synthetic',
        pythonVersion: '3.14',
      },
      authoring: {
        version: '2',
        parameters: [
          {
            invocationId: 'root',
            parameterName: 't',
            symbolId: tId,
            numericType: 'float',
            unit: 'mm',
            bounds: { gt: 0 },
            location: span(moduleId, 1),
            origin: { kind: 'local' },
          },
          {
            invocationId: 'root/c1',
            parameterName: 'thickness',
            symbolId: tId,
            numericType: 'float',
            unit: 'mm',
            ...(includeChildBounds ? { bounds: { gt: 0, le: 150, reason: 'EN 10025-2' } } : {}),
            location: span(moduleId, 10),
            origin: { kind: 'parameter', invocationId: 'root', parameterName: 't' },
          },
          {
            invocationId: 'root/c1',
            parameterName: 'k',
            symbolId: localChildId,
            numericType: 'float',
            unit: '',
            bounds: { ge: 1 },
            location: span(moduleId, 10),
            origin: { kind: 'local' },
          },
          {
            invocationId: 'root/c2',
            parameterName: 'thickness',
            symbolId: tId,
            numericType: 'float',
            unit: 'mm',
            ...(includeChildBounds ? { bounds: { gt: 0, le: 150 } } : { bounds: { gt: 0 } }),
            location: span(moduleId, 20),
            origin: { kind: 'parameter', invocationId: 'root', parameterName: 't' },
          },
          {
            invocationId: 'root/c3',
            parameterName: 'thickness',
            symbolId: tId,
            numericType: 'float',
            unit: 'mm',
            ...(includeChildBounds ? { bounds: { gt: 0, le: 80 } } : { bounds: { ge: 0 } }),
            location: span(moduleId, 30),
            origin: { kind: 'parameter', invocationId: 'root', parameterName: 't' },
          },
        ],
        uses: [],
        outputDeclarations: [],
        outputs: [],
      },
    };
  };

  test('emits narrowed child inheritedBounds only on invocation roots, deduplicates, and leaves historicalReviews unchanged', () => {
    const withoutChild = prepareExecutionDocument({ execution: buildExecution(false), assets: [] });
    const withChild = prepareExecutionDocument({ execution: buildExecution(true), assets: [] });

    for (const section of withoutChild.sections) {
      expect(section.inheritedBounds).toBeUndefined();
    }

    const byId = new Map(withChild.sections.map((section) => [section.id, section]));
    expect(byId.get(JSON.stringify(['section', 'root', 'main']))?.inheritedBounds).toBeUndefined();
    expect(byId.get(JSON.stringify(['section', 'root/c1', 'fn']))?.inheritedBounds).toEqual([
      {
        parameterName: 'thickness',
        symbolId: JSON.stringify(['symbol', 'root', 't']),
        glyph: 't_w',
        unit: 'mm',
        bounds: { gt: 0, le: 150, reason: 'EN 10025-2' },
        value: 12,
      },
    ]);
    expect(byId.get(JSON.stringify(['section', 'root/c1', 'sub']))?.inheritedBounds).toBeUndefined();
    expect(byId.get(JSON.stringify(['section', 'root/c2', 'fn']))?.inheritedBounds).toBeUndefined();
    expect(byId.get(JSON.stringify(['section', 'root/c3', 'fn']))?.inheritedBounds).toEqual([
      {
        parameterName: 'thickness',
        symbolId: JSON.stringify(['symbol', 'root', 't']),
        glyph: 't_w',
        unit: 'mm',
        bounds: { gt: 0, le: 80 },
        value: 12,
      },
    ]);
    expect(withChild.historicalReviews).toEqual(withoutChild.historicalReviews);
  });

  test('groups consecutive input-precondition items with MathML, sr-only text, and inheritedBounds', () => {
    const rawOne = 'Input requirement: Web must clear fillets. Condition: h_t > 2 * (t_f + r_t) and not (m_σ == 2 or λ\u0304_rel < 0.0)';
    const rawTwo = 'Input requirement: Flanges must fit depth. Condition: t_f,top + t_f,bot <= d_t and p_std != 2 or gamma_M1,sh >= 1.0';
    const rawThree = 'Input requirement: Later check. Condition: r_root + r_toe <= h_t - t_t';

    const doc: PreparedDocument = PreparedDocumentSchema.parse({
      documentVersion: '2',
      title: 'Constraints',
      source: {
        kind: 'legacy',
        fixtureId: 'constraints',
        fixtureSha256: 'a'.repeat(64),
      },
      sourceMetadata: {},
      context: [],
      rootSectionIds: ['root'],
      detachedSymbols: [],
      assets: [],
      historicalReviews: [],
      sections: [
        {
          id: 'root',
          title: 'Main',
          sourcePlacementId: '["root","heading"]',
          context: [],
          inheritedBounds: [
            {
              parameterName: 'thickness',
              symbolId: 't_sym',
              glyph: 't_w',
              unit: 'mm',
              bounds: { le: 150, reason: 'Table 7' },
              value: 12,
            },
          ],
          items: [
            {
              kind: 'symbol',
              sourcePlacementId: '["root",0]',
              context: [],
              operands: [],
              symbol: {
                id: 't_sym',
                glyph: 't_w',
                unit: 'mm',
                description: 'Web thickness',
                valueTree: {
                  rootKey: 'v',
                  result: { kind: 'number', value: 12 },
                  nodes: [{ key: 'v', mode: 'LITERAL', literal: { kind: 'number', value: 12 } }],
                },
              },
            },
            {
              kind: 'text',
              id: JSON.stringify(['text', 'root', 'input-precondition-10']),
              sourcePlacementId: '["root",1]',
              context: [],
              text: { content: rawOne },
            },
            {
              kind: 'text',
              id: 'input-precondition-11',
              sourcePlacementId: '["root",2]',
              context: [],
              text: { content: rawTwo },
            },
            {
              kind: 'text',
              id: 'note-1',
              sourcePlacementId: '["root",3]',
              context: [],
              text: { content: 'Regular prose.' },
            },
            {
              kind: 'text',
              id: 'input-precondition-20',
              sourcePlacementId: '["root",4]',
              context: [],
              text: { content: rawThree },
            },
            {
              kind: 'section',
              id: 'standalone',
              sourcePlacementId: '["root",5]',
              context: [],
            },
          ],
        },
        {
          id: 'standalone',
          title: 'Child without preconditions',
          sourcePlacementId: '["standalone","heading"]',
          context: [],
          inheritedBounds: [
            {
              parameterName: 'thickness',
              symbolId: 't_sym',
              glyph: 't_w',
              unit: 'mm',
              bounds: { gt: 0, le: 80 },
              value: 12,
            },
          ],
          items: [
            {
              kind: 'symbol',
              sourcePlacementId: '["standalone",0]',
              context: [],
              operands: [],
              symbol: {
                id: 'derived',
                glyph: 'f_y',
                unit: 'MPa',
                description: 'Yield strength',
                valueTree: {
                  rootKey: 'op',
                  result: { kind: 'number', value: 355 },
                  nodes: [
                    {
                      key: 'op',
                      mode: 'FUNCTION',
                      funcSpec: { id: 'fg.add' },
                      funcArgs: [{ key: 'a' }, { key: 'b' }],
                    },
                    { key: 'a', mode: 'LITERAL', literal: { kind: 'number', value: 355 } },
                    { key: 'b', mode: 'LITERAL', literal: { kind: 'number', value: 0 } },
                  ],
                },
              },
            },
          ],
        },
      ],
    });

    const html = render(createElement(PreparedFormulaSheet, { document: doc }));
    expect(html.match(/class="cso-input-constraints"/g)).toHaveLength(3);
    expect(html).toContain('Input constraints');
    expect(html).toContain('data-source-placement="[&quot;root&quot;,1]"');
    expect(html).toContain('data-source-placement="[&quot;root&quot;,2]"');
    expect(html).toContain('data-source-placement="[&quot;root&quot;,4]"');
    expect(html).toContain(`<span class="sr-only">${rawOne.replace(/>/g, '&gt;').replace(/</g, '&lt;')}</span>`);
    expect(html).toContain(`<span class="sr-only">${rawTwo.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</span>`);
    expect(html).toContain('<mo>·</mo>');
    expect(html).toContain('<mo>≤</mo>');
    expect(html).toContain('<mo>≥</mo>');
    expect(html).toContain('<mo>≠</mo>');
    expect(html).toContain('<mo>=</mo>');
    expect(html).toContain('<span class="cso-constraint-kw">and</span>');
    expect(html).toContain('<span class="cso-constraint-kw">or</span>');
    expect(html).toContain('<span class="cso-constraint-kw">not</span>');
    expect(html).toContain('<mover accent="true"><mi>λ</mi>');
    expect(html).toContain('<mtext>f,top</mtext>');
    expect(html).toContain('<msub><mi>γ</mi><mtext>M1,sh</mtext></msub>');
    expect(html).not.toContain('<merror');
    expect(html).not.toContain('mathcolor="red"');
    expect(html).toContain('Inherited bound — Table 7');
    expect(html).not.toContain('<span class="cso-domain-reason">Table 7</span>');
    expect(html).toContain('<msub><mi>t</mi><mi>w</mi></msub></mrow><mo>≤</mo><mn>150</mn>');
    expect(html.indexOf('Inherited bound — Table 7')).toBeLessThan(
      html.indexOf('Web must clear fillets.'),
    );
    expect(html.indexOf('Regular prose.')).toBeGreaterThan(
      html.indexOf('Flanges must fit depth.'),
    );
    expect(html.indexOf('Regular prose.')).toBeLessThan(
      html.indexOf('Later check.'),
    );
    const standaloneStart = html.indexOf('data-section-id="standalone"');
    const standaloneHtml = html.slice(standaloneStart);
    expect(standaloneHtml.indexOf('cso-input-constraints')).toBeLessThan(
      standaloneHtml.indexOf('Yield strength'),
    );
  });
});
