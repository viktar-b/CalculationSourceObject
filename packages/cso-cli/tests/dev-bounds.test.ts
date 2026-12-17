import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { HttpError } from '../src/dev-errors.ts';
import { parseDevInputRequest } from '../src/dev-server.ts';
import { devPage } from '../src/dev-ui.ts';

describe('dev server bounded inputs', () => {
  const definition = {
    inputs: [
      {
        name: 'thickness',
        numericType: 'float' as const,
        glyph: 't_{el}',
        description: 'Plate thickness',
        unit: 'mm',
        default: 10,
        defaultNumericKind: 'float' as const,
        bounds: { gt: 0, le: 150, reason: 'Standard plate range' },
      },
      {
        name: 'count',
        numericType: 'int' as const,
        glyph: 'n_{c}',
        description: 'Count',
        unit: '',
        bounds: { gt: 0, lt: 5 },
      },
    ],
  };

  it('accepts in-range values and rejects out-of-range values with HTTP 400', () => {
    const ok = parseDevInputRequest(
      '{"inputs":{"thickness":150,"count":4}}',
      definition,
    );
    expect(ok.inputs).toEqual({ thickness: 150, count: 4 });

    for (const [body, expected] of [
      [
        '{"inputs":{"thickness":0,"count":1}}',
        'thickness must satisfy (0, 150] mm (Standard plate range)',
      ],
      ['{"inputs":{"thickness":10,"count":5}}', 'count must satisfy (0, 5)'],
    ]) {
      try {
        parseDevInputRequest(body, definition);
        expect.fail('Expected HttpError');
      } catch (error) {
        expect(error).toBeInstanceOf(HttpError);
        expect((error as HttpError).status).toBe(400);
        expect((error as HttpError).message).toBe(expected);
      }
    }
  });

  it('renders right-aligned muted hints and sets min/max without constraining strict floats', async () => {
    expect(devPage.html).toContain('.bounds-hint{');
    expect(devPage.html).toContain('text-align:right');

    type FakeElement = {
      tag: string;
      id: string;
      name: string;
      type: string;
      step: string;
      min?: string;
      max?: string;
      className: string;
      required: boolean;
      disabled: boolean;
      hidden: boolean;
      value: string;
      htmlFor: string;
      href: string;
      src: string;
      textContent: string;
      dataset: Record<string, string>;
      children: FakeElement[];
      append: (...nodes: FakeElement[]) => void;
      replaceChildren: () => void;
      removeAttribute: () => void;
      addEventListener: () => void;
      querySelectorAll: (selector: string) => FakeElement[];
      requestSubmit: () => void;
    };
    const make = (tag: string): FakeElement => {
      const element: FakeElement = {
        tag,
        id: '',
        name: '',
        type: '',
        step: '',
        className: '',
        required: false,
        disabled: false,
        hidden: false,
        value: '',
        htmlFor: '',
        href: '',
        src: '',
        textContent: '',
        dataset: {},
        children: [],
        append(...nodes) {
          element.children.push(...nodes);
        },
        replaceChildren() {
          element.children = [];
        },
        removeAttribute() {},
        addEventListener() {},
        querySelectorAll(selector) {
          const tags = new Set(selector.split(','));
          const result: FakeElement[] = [];
          const visit = (node: FakeElement) => {
            for (const child of node.children) {
              if (tags.has(child.tag)) result.push(child);
              visit(child);
            }
          };
          visit(element);
          return result;
        },
        requestSubmit() {},
      };
      return element;
    };
    const byId = new Map<string, FakeElement>();
    const elements = (id: string) => {
      const existing = byId.get(id);
      if (existing) return existing;
      const created = make('div');
      byId.set(id, created);
      return created;
    };
    const uiDefinition = {
      inputs: [
        ...definition.inputs,
        {
          name: 'ratio',
          numericType: 'float',
          glyph: 'r',
          description: 'Ratio',
          unit: '',
          bounds: { ge: -0, lt: 0.5 },
        },
      ],
      outputs: [],
    };
    runInNewContext(devPage.script, {
      document: {
        querySelector: (selector: string) => elements(selector),
        createElement: make,
      },
      fetch: async () => ({ ok: true, json: async () => uiDefinition }),
      location: { origin: 'http://127.0.0.1:3000' },
      URL,
      setTimeout,
    });
    await new Promise((resolve) => setImmediate(resolve));

    const fields = elements('#fields');
    const inputs = fields.querySelectorAll('input');
    const thickness = inputs.find((el) => el.name === 'thickness');
    expect(thickness?.min).toBeUndefined();
    expect(thickness?.max).toBe('150');

    const count = inputs.find((el) => el.name === 'count');
    expect(count?.min).toBe('1');
    expect(count?.max).toBe('4');

    const ratio = inputs.find((el) => el.name === 'ratio');
    expect(ratio?.min).toBe('0');
    expect(ratio?.max).toBeUndefined();

    const hints = fields.children
      .filter((el) => el.className === 'bounds-hint')
      .map((el) => el.textContent);
    expect(hints).toEqual(['(0, 150] mm', '(0, 5)', '[0, 0.5)']);
  });
});
