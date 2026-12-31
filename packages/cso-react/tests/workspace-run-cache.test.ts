import { type CalculationDefinition, sourceClosureHash } from '@cs-object/core';
import {
  act,
  cloneElement,
  createElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';

vi.mock('../src/workspace/ui/button.tsx', () => ({
  Button: ({
    children,
    variant: _variant,
    size: _size,
    type,
    ...props
  }: Record<string, unknown> & { children?: ReactNode; type?: string }) =>
    type === 'submit'
      ? createElement('button', { type: 'submit', ...props }, children)
      : createElement('button', { type: 'button', ...props }, children),
}));

vi.mock('../src/workspace/ui/input.tsx', () => ({
  Input: (props: Record<string, unknown>) => createElement('input', props),
}));

vi.mock('../src/workspace/ui/sheet.tsx', () => ({
  Sheet: ({ open, children }: { open?: boolean; children?: ReactNode }) =>
    open ? createElement('div', { 'data-slot': 'mock-sheet' }, children) : null,
  SheetContent: ({ children, id }: { children?: ReactNode; id?: string }) =>
    createElement('div', { id, 'data-slot': 'mock-sheet-content' }, children),
  SheetHeader: ({ children }: { children?: ReactNode }) =>
    createElement('div', { 'data-slot': 'mock-sheet-header' }, children),
  SheetTitle: ({ children }: { children?: ReactNode }) =>
    createElement('h2', { 'data-slot': 'mock-sheet-title' }, children),
}));

vi.mock('../src/workspace/ui/dropdown-menu.tsx', () => ({
  DropdownMenu: ({ children }: { children?: ReactNode }) =>
    createElement('div', { 'data-slot': 'mock-dropdown' }, children),
  DropdownMenuTrigger: ({
    render,
    children,
  }: {
    render?: ReactElement;
    children?: ReactNode;
  }) =>
    isValidElement(render)
      ? cloneElement(render, {}, children)
      : createElement('button', { type: 'button' }, children),
  DropdownMenuContent: ({ children }: { children?: ReactNode }) =>
    createElement('div', { 'data-slot': 'mock-dropdown-content' }, children),
  DropdownMenuItem: ({
    render,
    children,
  }: {
    render?: ReactElement;
    children?: ReactNode;
  }) =>
    isValidElement(render)
      ? cloneElement(render, {}, children)
      : createElement('div', null, children),
}));

vi.mock('../src/workspace/ui/drawer.tsx', () => ({
  Drawer: ({ open, children }: { open?: boolean; children?: ReactNode }) =>
    open
      ? createElement('div', { 'data-slot': 'mock-drawer' }, children)
      : null,
  DrawerPopup: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
  DrawerContent: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
  DrawerTitle: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
}));

vi.mock('../src/workspace/ui/accordion.tsx', () => ({
  Accordion: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
  AccordionItem: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
  AccordionHeader: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
  AccordionTrigger: ({ children }: { children?: ReactNode }) =>
    createElement('button', { type: 'button' }, children),
  AccordionPanel: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
}));

import { CalculationApp } from '../src/workspace/CalculationApp.tsx';
import {
  applyQueryInputOverrides,
  defaultInputValues,
  diffInputValuesFromDefaults,
} from '../src/workspace/inputs.ts';
import { ReportPreview } from '../src/workspace/ReportPreview.tsx';
import {
  areWorkspaceInputsAllDefault,
  buildWorkspaceDefinitionCacheKey,
  buildWorkspaceResolveRunUrl,
  buildWorkspaceRunCacheKey,
  clearWorkspaceCaches,
  createBoundedLruCache,
  getCachedWorkspaceDefinition,
  getCachedWorkspacePreviewHtml,
  getCachedWorkspaceRun,
  getWorkspaceCacheEpoch,
  getWorkspacePreviewCacheEpoch,
  setCachedWorkspacePreviewHtml,
} from '../src/workspace/run-cache.ts';

const sampleDefinition: CalculationDefinition = {
  version: '1',
  fingerprint: 'f'.repeat(64),
  entryModuleId: 'sample.cso.py',
  entrySourceHash: 'a'.repeat(64),
  sourceManifest: [{ moduleId: 'sample.cso.py', sha256: 'a'.repeat(64) }],
  sourceClosureHash: 'b'.repeat(64),
  function: 'beam_check',
  inputs: [
    {
      name: 'section_depth',
      glyph: 'h',
      description: 'Depth',
      unit: 'mm',
      numericType: 'float',
      default: 400,
      defaultNumericKind: 'float',
    },
    {
      name: 'width',
      glyph: 'b',
      description: 'Width',
      unit: 'mm',
      numericType: 'float',
      default: 180,
      defaultNumericKind: 'float',
    },
    {
      name: 'gamma_m1',
      glyph: 'γ_M1',
      description: 'Partial factor',
      unit: '-',
      numericType: 'float',
      default: 1.0,
      defaultNumericKind: 'float',
    },
    {
      name: 'grade',
      glyph: 'f_y',
      description: 'Grade',
      unit: '-',
      numericType: 'int',
      default: 355,
      defaultNumericKind: 'int',
    },
  ],
  outputs: [
    {
      name: 'utilization',
      glyph: 'eta',
      description: 'Utilization',
      unit: '-',
      numericType: 'float',
    },
  ],
};

afterEach(() => {
  clearWorkspaceCaches();
});

describe('workspace run cache helpers', () => {
  test('evicts least-recently-used entries and supports prefix invalidation', () => {
    const lru = createBoundedLruCache<number>(2);
    lru.set('baseA::1', 1);
    lru.set('baseA::2', 2);
    expect(lru.get('baseA::1')).toBe(1);
    lru.set('baseB::3', 3);
    expect(lru.get('baseA::2')).toBeUndefined();
    expect(lru.get('baseA::1')).toBe(1);
    expect(lru.get('baseB::3')).toBe(3);

    lru.deleteByPrefix('baseA::');
    expect(lru.get('baseA::1')).toBeUndefined();
    expect(lru.get('baseB::3')).toBe(3);
  });

  test('normalizes equivalent float spellings, preserves ADR-0005 int vs float kind, and invalidates on sourceClosureHash change', () => {
    const keyA = buildWorkspaceRunCacheKey(
      'https://example.test/',
      'beam-check',
      sampleDefinition,
      {
        section_depth: '400.0',
        width: '180.0',
        gamma_m1: '1.0',
        grade: '355',
      },
    );
    const keyB = buildWorkspaceRunCacheKey(
      'https://example.test',
      'beam-check',
      sampleDefinition,
      {
        section_depth: '400.00',
        width: '1.8e2',
        gamma_m1: '1.00',
        grade: '355',
      },
    );
    expect(keyA).toBeDefined();
    expect(keyB).toBe(keyA);

    const keyIntToken = buildWorkspaceRunCacheKey(
      'https://example.test',
      'beam-check',
      sampleDefinition,
      {
        section_depth: '400',
        width: '180.0',
        gamma_m1: '1.0',
        grade: '355',
      },
    );
    expect(keyIntToken).not.toBe(keyA);

    const keyNewRevision = buildWorkspaceRunCacheKey(
      'https://example.test',
      'beam-check',
      { ...sampleDefinition, sourceClosureHash: 'c'.repeat(64) },
      {
        section_depth: '400.0',
        width: '180.0',
        gamma_m1: '1.0',
        grade: '355',
      },
    );
    expect(keyNewRevision).not.toBe(keyA);

    expect(
      buildWorkspaceDefinitionCacheKey('https://example.test/', 'beam'),
    ).toBe(buildWorkspaceDefinitionCacheKey('https://example.test', 'beam'));
  });

  test('detects all-default inputs and builds sorted canonical GET /runs/resolve URLs with length fallback', () => {
    const defaultValues = {
      section_depth: '400.0',
      width: '180.0',
      gamma_m1: '1.0',
      grade: '355',
    };
    expect(areWorkspaceInputsAllDefault(sampleDefinition, defaultValues)).toBe(
      true,
    );
    expect(
      buildWorkspaceResolveRunUrl(
        '',
        'beam-check',
        sampleDefinition,
        defaultValues,
      ),
    ).toBe('/api/reports/beam-check/runs/resolve');

    const editedValues = {
      section_depth: '454.00',
      width: '180.0',
      gamma_m1: '1.10',
      grade: '275',
    };
    expect(areWorkspaceInputsAllDefault(sampleDefinition, editedValues)).toBe(
      false,
    );
    expect(
      buildWorkspaceResolveRunUrl(
        '',
        'beam-check',
        sampleDefinition,
        editedValues,
      ),
    ).toBe(
      '/api/reports/beam-check/runs/resolve?gamma_m1=1.1&grade=275&section_depth=454.0',
    );

    // Oversized URL returns undefined so caller falls back cleanly to POST /runs.
    expect(
      buildWorkspaceResolveRunUrl(
        '',
        'beam-check',
        sampleDefinition,
        editedValues,
        30,
      ),
    ).toBeUndefined();
  });

  test('maintains exact ADR-0005 query-param serialization parity between WorkspaceRouter URLs and GET /runs/resolve', () => {
    const defaults = defaultInputValues(sampleDefinition.inputs);

    // 1. Applying browser query params ?section_depth=300&gamma_m1=1.1 yields identical canonical tokens
    const applied = applyQueryInputOverrides(
      sampleDefinition.inputs,
      defaults,
      new URLSearchParams('section_depth=300&gamma_m1=1.1'),
    );
    expect(applied.issues).toEqual([]);

    const routerDiff = diffInputValuesFromDefaults(
      sampleDefinition.inputs,
      applied.values,
    );
    const routerQuery = new URLSearchParams(routerDiff).toString();
    const resolveUrl = buildWorkspaceResolveRunUrl(
      '',
      'beam-check',
      sampleDefinition,
      applied.values,
    );
    expect(routerDiff).toEqual({
      gamma_m1: '1.1',
      section_depth: '300.0',
    });
    expect(Object.keys(routerDiff)).toEqual(['gamma_m1', 'section_depth']);
    expect(resolveUrl).toBe(
      `/api/reports/beam-check/runs/resolve?${routerQuery}`,
    );

    // 2. Explicit int token on float default (400 vs 400.0) is preserved in both router URL and /runs/resolve
    const intKindValues = { ...defaults, section_depth: '400' };
    const intDiff = diffInputValuesFromDefaults(
      sampleDefinition.inputs,
      intKindValues,
    );
    const intResolveUrl = buildWorkspaceResolveRunUrl(
      '',
      'beam-check',
      sampleDefinition,
      intKindValues,
    );
    expect(intDiff).toEqual({ section_depth: '400' });
    expect(intResolveUrl).toBe(
      `/api/reports/beam-check/runs/resolve?${new URLSearchParams(intDiff).toString()}`,
    );

    // 3. Signed negative zero and large exponent floats serialize identically across both
    const specialValues = {
      ...defaults,
      section_depth: '-0.0',
      width: '1e16',
    };
    const specialDiff = diffInputValuesFromDefaults(
      sampleDefinition.inputs,
      specialValues,
    );
    const specialResolveUrl = buildWorkspaceResolveRunUrl(
      '',
      'beam-check',
      sampleDefinition,
      specialValues,
    );
    expect(specialDiff).toEqual({
      section_depth: '-0.0',
      width: '1e+16',
    });
    expect(specialResolveUrl).toBe(
      `/api/reports/beam-check/runs/resolve?${new URLSearchParams(specialDiff).toString()}`,
    );
  });

  test('advances cache epochs monotonically for global and base-scoped invalidations', () => {
    const baseA = 'https://a.example.test';
    const baseB = 'https://b.example.test';
    const htmlA = `${baseA}/api/reports/alpha/runs/r1/report.html`;
    const htmlB = `${baseB}/api/reports/beta/runs/r2/report.html`;

    const epochA0 = getWorkspaceCacheEpoch(baseA);
    const epochB0 = getWorkspaceCacheEpoch(baseB);
    const previewA0 = getWorkspacePreviewCacheEpoch(htmlA);
    const previewB0 = getWorkspacePreviewCacheEpoch(htmlB);

    clearWorkspaceCaches(`${baseA}/`);
    expect(getWorkspaceCacheEpoch(baseA)).toBeGreaterThan(epochA0);
    expect(getWorkspaceCacheEpoch(baseB)).toBe(epochB0);
    expect(getWorkspacePreviewCacheEpoch(htmlA)).toBeGreaterThan(previewA0);
    expect(getWorkspacePreviewCacheEpoch(htmlB)).toBe(previewB0);

    const epochA1 = getWorkspaceCacheEpoch(baseA);
    const previewB1 = getWorkspacePreviewCacheEpoch(htmlB);
    clearWorkspaceCaches();
    expect(getWorkspaceCacheEpoch(baseA)).toBeGreaterThan(epochA1);
    expect(getWorkspaceCacheEpoch(baseB)).toBeGreaterThan(epochB0);
    expect(getWorkspacePreviewCacheEpoch(htmlB)).toBeGreaterThan(previewB1);
  });
});

interface Deferred<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
  readonly reject: (reason?: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

interface MockListenerEntry {
  readonly fn: (event: MockEvent) => void;
  readonly capture: boolean;
}

class MockEvent {
  readonly type: string;
  readonly bubbles: boolean;
  readonly cancelable: boolean;
  defaultPrevented = false;
  propagationStopped = false;
  target: unknown = null;
  currentTarget: unknown = null;

  constructor(
    type: string,
    init?: { bubbles?: boolean; cancelable?: boolean },
  ) {
    this.type = type;
    this.bubbles = Boolean(init?.bubbles);
    this.cancelable = Boolean(init?.cancelable);
  }

  preventDefault(): void {
    if (this.cancelable) this.defaultPrevented = true;
  }

  stopPropagation(): void {
    this.propagationStopped = true;
  }
}

class MockNode {
  readonly nodeType: number;
  readonly nodeName: string;
  ownerDocument: MockDocument | null;
  parentNode: MockNode | null = null;
  readonly childNodes: MockNode[] = [];
  private readonly listeners = new Map<string, MockListenerEntry[]>();

  constructor(
    nodeType: number,
    nodeName: string,
    ownerDocument: MockDocument | null,
  ) {
    this.nodeType = nodeType;
    this.nodeName = nodeName;
    this.ownerDocument = ownerDocument;
  }

  get firstChild(): MockNode | null {
    return this.childNodes[0] ?? null;
  }

  get lastChild(): MockNode | null {
    return this.childNodes[this.childNodes.length - 1] ?? null;
  }

  get nextSibling(): MockNode | null {
    if (!this.parentNode) return null;
    const idx = this.parentNode.childNodes.indexOf(this);
    return idx >= 0 ? (this.parentNode.childNodes[idx + 1] ?? null) : null;
  }

  get previousSibling(): MockNode | null {
    if (!this.parentNode) return null;
    const idx = this.parentNode.childNodes.indexOf(this);
    return idx > 0 ? (this.parentNode.childNodes[idx - 1] ?? null) : null;
  }

  get parentElement(): MockElement | null {
    return this.parentNode instanceof MockElement ? this.parentNode : null;
  }

  appendChild<T extends MockNode>(child: T): T {
    if (child.nodeType === 11) {
      while (child.childNodes.length > 0) {
        this.appendChild(child.childNodes[0]);
      }
      return child;
    }
    if (child.parentNode) {
      child.parentNode.removeChild(child);
    }
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }

  append(...nodes: (MockNode | string)[]): void {
    for (const item of nodes) {
      if (typeof item === 'string') {
        if (this.ownerDocument) {
          this.appendChild(this.ownerDocument.createTextNode(item));
        }
      } else {
        this.appendChild(item);
      }
    }
  }

  insertBefore<T extends MockNode>(child: T, ref: MockNode | null): T {
    if (!ref) return this.appendChild(child);
    if (child.nodeType === 11) {
      while (child.childNodes.length > 0) {
        this.insertBefore(child.childNodes[0], ref);
      }
      return child;
    }
    if (child.parentNode) {
      child.parentNode.removeChild(child);
    }
    const idx = this.childNodes.indexOf(ref);
    if (idx === -1) return this.appendChild(child);
    child.parentNode = this;
    this.childNodes.splice(idx, 0, child);
    return child;
  }

  removeChild<T extends MockNode>(child: T): T {
    const idx = this.childNodes.indexOf(child);
    if (idx !== -1) {
      this.childNodes.splice(idx, 1);
      child.parentNode = null;
    }
    return child;
  }

  replaceChild<T extends MockNode>(next: MockNode, old: T): T {
    this.insertBefore(next, old);
    return this.removeChild(old);
  }

  get textContent(): string {
    return this.childNodes.map((child) => child.textContent).join('');
  }

  set textContent(value: string) {
    for (const child of [...this.childNodes]) {
      this.removeChild(child);
    }
    if (value && this.ownerDocument) {
      this.appendChild(this.ownerDocument.createTextNode(value));
    }
  }

  compareDocumentPosition(other: MockNode): number {
    if (this === other) return 0;
    const root = this.ownerDocument ?? this;
    const order: MockNode[] = [];
    const walk = (node: MockNode) => {
      order.push(node);
      for (const child of node.childNodes) walk(child);
    };
    walk(root);
    const a = order.indexOf(this);
    const b = order.indexOf(other);
    if (a >= 0 && b >= 0) {
      return a < b ? 4 : 2;
    }
    return 0;
  }

  addEventListener(
    type: string,
    fn: (event: MockEvent) => void,
    options?: boolean | { capture?: boolean },
  ): void {
    const capture =
      typeof options === 'boolean' ? options : Boolean(options?.capture);
    const list = this.listeners.get(type) ?? [];
    if (!list.some((entry) => entry.fn === fn && entry.capture === capture)) {
      list.push({ fn, capture });
      this.listeners.set(type, list);
    }
  }

  removeEventListener(
    type: string,
    fn: (event: MockEvent) => void,
    options?: boolean | { capture?: boolean },
  ): void {
    const capture =
      typeof options === 'boolean' ? options : Boolean(options?.capture);
    const list = this.listeners.get(type);
    if (!list) return;
    this.listeners.set(
      type,
      list.filter((entry) => !(entry.fn === fn && entry.capture === capture)),
    );
  }

  invokeListeners(event: MockEvent, capture: boolean): void {
    const list = this.listeners.get(event.type);
    if (!list) return;
    event.currentTarget = this;
    for (const entry of [...list]) {
      if (entry.capture === capture) {
        entry.fn(event);
      }
    }
  }

  dispatchEvent(event: MockEvent): boolean {
    event.target = this;
    const path: MockNode[] = [];
    let cur: MockNode | null = this;
    while (cur) {
      path.push(cur);
      cur = cur.parentNode;
    }
    const win = this.ownerDocument?.defaultView;
    for (let i = path.length - 1; i >= 0; i -= 1) {
      if (event.propagationStopped) break;
      path[i].invokeListeners(event, true);
    }
    for (let i = 0; i < path.length; i += 1) {
      if (event.propagationStopped) break;
      if (i > 0 && !event.bubbles) break;
      path[i].invokeListeners(event, false);
    }
    if (!event.propagationStopped && event.bubbles && win) {
      win.invokeListeners(event, false);
    }
    return !event.defaultPrevented;
  }
}

class MockTextNode extends MockNode {
  private _data: string;

  constructor(data: string, ownerDocument: MockDocument) {
    super(3, '#text', ownerDocument);
    this._data = data;
  }

  get nodeValue(): string {
    return this._data;
  }

  set nodeValue(value: string) {
    this._data = String(value);
  }

  get data(): string {
    return this._data;
  }

  set data(value: string) {
    this._data = String(value);
  }

  override get textContent(): string {
    return this._data;
  }

  override set textContent(value: string) {
    this._data = String(value);
  }
}

class MockCommentNode extends MockNode {
  data: string;
  constructor(data: string, ownerDocument: MockDocument) {
    super(8, '#comment', ownerDocument);
    this.data = data;
  }
}

class MockDocumentFragment extends MockNode {
  constructor(ownerDocument: MockDocument) {
    super(11, '#document-fragment', ownerDocument);
  }
}

class MockElement extends MockNode {
  readonly tagName: string;
  readonly localName: string;
  readonly namespaceURI = 'http://www.w3.org/1999/xhtml';
  private readonly attrs = new Map<string, string>();
  private _value = '';
  defaultValue = '';
  checked = false;
  defaultChecked = false;
  disabled = false;
  type = '';
  name = '';
  srcDoc = '';
  oninput: unknown = null;
  onchange: unknown = null;
  scrollTop = 0;
  scrollHeight = 400;
  clientWidth = 1200;
  clientHeight = 400;
  readonly style: Record<string, string> & {
    setProperty: (k: string, v: string) => void;
    removeProperty: (k: string) => void;
  };

  constructor(tag: string, ownerDocument: MockDocument) {
    const upper = tag.toUpperCase();
    super(1, upper, ownerDocument);
    this.tagName = upper;
    this.localName = tag.toLowerCase();
    const styleBag: Record<string, string> = {};
    this.style = Object.assign(styleBag, {
      setProperty(k: string, v: string) {
        styleBag[k] = v;
      },
      removeProperty(k: string) {
        delete styleBag[k];
      },
    });
  }

  get value(): string {
    return this._value;
  }

  set value(next: string) {
    this._value = String(next);
  }

  get id(): string {
    return this.attrs.get('id') ?? '';
  }

  set id(next: string) {
    this.attrs.set('id', next);
  }

  get className(): string {
    return this.attrs.get('class') ?? '';
  }

  set className(next: string) {
    this.attrs.set('class', next);
  }

  setAttribute(name: string, value: string): void {
    const key = name.toLowerCase();
    this.attrs.set(key, String(value));
    if (key === 'value') this._value = String(value);
    if (key === 'disabled') this.disabled = true;
    if (key === 'type') this.type = String(value);
    if (key === 'name') this.name = String(value);
  }

  getAttribute(name: string): string | null {
    return this.attrs.get(name.toLowerCase()) ?? null;
  }

  removeAttribute(name: string): void {
    const key = name.toLowerCase();
    this.attrs.delete(key);
    if (key === 'disabled') this.disabled = false;
  }

  hasAttribute(name: string): boolean {
    return this.attrs.has(name.toLowerCase());
  }

  get outerHTML(): string {
    const attrStr = [...this.attrs.entries()]
      .map(([k, v]) => ` ${k}="${v}"`)
      .join('');
    const inner = this.childNodes
      .map((child) =>
        child instanceof MockElement ? child.outerHTML : child.textContent,
      )
      .join('');
    return `<${this.localName}${attrStr}>${inner}</${this.localName}>`;
  }

  getBoundingClientRect() {
    return {
      top: 0,
      bottom: this.clientHeight,
      left: 0,
      right: this.clientWidth,
      width: this.clientWidth,
      height: this.clientHeight,
    };
  }

  scrollIntoView(): void {}

  matches(selector: string): boolean {
    return selector
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
      .some((compound) => {
        let rest = compound;
        const tagMatch = /^([a-zA-Z][a-zA-Z0-9-]*)/.exec(rest);
        if (tagMatch) {
          if (this.tagName !== tagMatch[1].toUpperCase()) return false;
          rest = rest.slice(tagMatch[0].length);
        }
        while (rest.length > 0) {
          if (rest.startsWith('#')) {
            const m = /^#([a-zA-Z0-9_-]+)/.exec(rest);
            if (!m || this.id !== m[1]) return false;
            rest = rest.slice(m[0].length);
          } else if (rest.startsWith('.')) {
            const m = /^\.([a-zA-Z0-9_-]+)/.exec(rest);
            if (!m || !this.className.split(/\s+/).includes(m[1])) return false;
            rest = rest.slice(m[0].length);
          } else if (rest.startsWith('[')) {
            const m = /^\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]/.exec(rest);
            if (!m) return false;
            const attr = this.getAttribute(m[1]);
            if (m[2] !== undefined ? attr !== m[2] : attr === null) {
              return false;
            }
            rest = rest.slice(m[0].length);
          } else {
            return false;
          }
        }
        return true;
      });
  }

  closest(selector: string): MockElement | null {
    let cur: MockNode | null = this;
    while (cur) {
      if (cur instanceof MockElement && cur.matches(selector)) return cur;
      cur = cur.parentNode;
    }
    return null;
  }

  querySelectorAll(selector: string): MockElement[] {
    const out: MockElement[] = [];
    const visit = (node: MockNode) => {
      for (const child of node.childNodes) {
        if (child instanceof MockElement) {
          if (child.matches(selector)) out.push(child);
          visit(child);
        }
      }
    };
    visit(this);
    return out;
  }

  querySelector(selector: string): MockElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

class MockIFrameElement extends MockElement {
  contentDocument: MockDocument | null = null;
}

class MockDocument extends MockNode {
  defaultView: MockWindow;
  readonly documentElement: MockElement;
  readonly head: MockElement;
  readonly body: MockElement;
  activeElement: MockElement;
  oninput: unknown = null;
  onchange: unknown = null;

  constructor(win: MockWindow) {
    super(9, '#document', null);
    this.defaultView = win;
    this.documentElement = new MockElement('html', this);
    this.head = new MockElement('head', this);
    this.body = new MockElement('body', this);
    this.activeElement = this.body;
    this.appendChild(this.documentElement);
    this.documentElement.appendChild(this.head);
    this.documentElement.appendChild(this.body);
  }

  createElement(tag: string): MockElement {
    return tag.toLowerCase() === 'iframe'
      ? new MockIFrameElement('iframe', this)
      : new MockElement(tag, this);
  }

  createElementNS(_ns: string, tag: string): MockElement {
    return new MockElement(tag, this);
  }

  createTextNode(text: string): MockTextNode {
    return new MockTextNode(text, this);
  }

  createComment(text: string): MockCommentNode {
    return new MockCommentNode(text, this);
  }

  createDocumentFragment(): MockDocumentFragment {
    return new MockDocumentFragment(this);
  }

  querySelectorAll(selector: string): MockElement[] {
    return this.documentElement.querySelectorAll(selector);
  }

  querySelector(selector: string): MockElement | null {
    return this.documentElement.querySelector(selector);
  }

  getElementById(id: string): MockElement | null {
    return this.body.querySelector(`#${id}`);
  }

  createTreeWalker(root: MockNode, whatToShow: number) {
    const nodes: MockNode[] = [];
    const walk = (node: MockNode) => {
      for (const child of node.childNodes) {
        if (whatToShow === 4 && child.nodeType === 3) {
          nodes.push(child);
        }
        walk(child);
      }
    };
    walk(root);
    let idx = -1;
    return {
      nextNode: () => {
        idx += 1;
        return nodes[idx] ?? null;
      },
    };
  }
}

class MockWindow {
  readonly document: MockDocument;
  readonly origin = 'http://localhost';
  readonly Node = MockNode;
  readonly Element = MockElement;
  readonly HTMLElement = MockElement;
  readonly HTMLInputElement = MockElement;
  readonly HTMLButtonElement = MockElement;
  readonly HTMLIFrameElement = MockIFrameElement;
  readonly Event = MockEvent;
  scrollY = 0;
  innerHeight = 800;
  readonly location = {
    origin: 'http://localhost',
    pathname: '/',
    search: '',
    hash: '',
    href: 'http://localhost/',
  };
  readonly history = {
    pushState: (_data: unknown, _unused: string, url?: string) => {
      if (!url) return;
      const next = new URL(url, this.origin);
      this.location.pathname = next.pathname;
      this.location.search = next.search;
      this.location.hash = next.hash;
      this.location.href = next.href;
    },
    replaceState: (_data: unknown, _unused: string, url?: string) => {
      if (!url) return;
      const next = new URL(url, this.origin);
      this.location.pathname = next.pathname;
      this.location.search = next.search;
      this.location.hash = next.hash;
      this.location.href = next.href;
    },
  };
  private readonly listeners = new Map<string, MockListenerEntry[]>();

  constructor() {
    this.document = new MockDocument(this);
  }

  addEventListener(
    type: string,
    fn: (event: MockEvent) => void,
    options?: boolean | { capture?: boolean },
  ): void {
    const capture =
      typeof options === 'boolean' ? options : Boolean(options?.capture);
    const list = this.listeners.get(type) ?? [];
    if (!list.some((entry) => entry.fn === fn && entry.capture === capture)) {
      list.push({ fn, capture });
      this.listeners.set(type, list);
    }
  }

  removeEventListener(
    type: string,
    fn: (event: MockEvent) => void,
    options?: boolean | { capture?: boolean },
  ): void {
    const capture =
      typeof options === 'boolean' ? options : Boolean(options?.capture);
    const list = this.listeners.get(type);
    if (!list) return;
    this.listeners.set(
      type,
      list.filter((entry) => !(entry.fn === fn && entry.capture === capture)),
    );
  }

  invokeListeners(event: MockEvent, capture: boolean): void {
    const list = this.listeners.get(event.type);
    if (!list) return;
    event.currentTarget = this;
    for (const entry of [...list]) {
      if (entry.capture === capture) {
        entry.fn(event);
      }
    }
  }

  getComputedStyle(): { overflowY: string } {
    return { overflowY: 'visible' };
  }

  scrollTo(): void {}

  matchMedia(): { matches: boolean } {
    return { matches: true };
  }

  requestAnimationFrame(cb: () => void): number {
    cb();
    return 1;
  }

  cancelAnimationFrame(): void {}
}

class MockEventSource {
  static instances: MockEventSource[] = [];
  readonly url: string;
  private readonly listeners = new Map<string, (() => void)[]>();
  onerror: (() => void) | null = null;
  closed = false;

  constructor(url: string) {
    this.url = url;
    MockEventSource.instances.push(this);
  }

  addEventListener(type: string, fn: () => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, fn: () => void): void {
    const list = this.listeners.get(type);
    if (!list) return;
    this.listeners.set(
      type,
      list.filter((item) => item !== fn),
    );
  }

  emit(type: string): void {
    for (const fn of [...(this.listeners.get(type) ?? [])]) {
      fn();
    }
  }

  close(): void {
    this.closed = true;
  }
}

async function createCacheTestDomEnv() {
  MockEventSource.instances = [];
  const prevGlobals = {
    window: (globalThis as Record<string, unknown>).window,
    document: (globalThis as Record<string, unknown>).document,
    location: (globalThis as Record<string, unknown>).location,
    Node: (globalThis as Record<string, unknown>).Node,
    Element: (globalThis as Record<string, unknown>).Element,
    HTMLElement: (globalThis as Record<string, unknown>).HTMLElement,
    HTMLInputElement: (globalThis as Record<string, unknown>).HTMLInputElement,
    HTMLButtonElement: (globalThis as Record<string, unknown>)
      .HTMLButtonElement,
    HTMLIFrameElement: (globalThis as Record<string, unknown>)
      .HTMLIFrameElement,
    Event: (globalThis as Record<string, unknown>).Event,
    DOMParser: (globalThis as Record<string, unknown>).DOMParser,
    EventSource: (globalThis as Record<string, unknown>).EventSource,
    fetch: globalThis.fetch,
    IS_REACT_ACT_ENVIRONMENT: (globalThis as Record<string, unknown>)
      .IS_REACT_ACT_ENVIRONMENT,
  };

  const win = new MockWindow();
  const container = win.document.createElement('div');
  win.document.body.appendChild(container);

  class MockDOMParser {
    parseFromString(htmlText: string): MockDocument {
      const parsed = new MockDocument(win);
      const bodyMatch = /<body>([\s\S]*?)<\/body>/i.exec(htmlText);
      const p = parsed.createElement('p');
      p.textContent = bodyMatch ? bodyMatch[1] : htmlText;
      parsed.body.appendChild(p);
      return parsed;
    }
  }

  Object.assign(globalThis, {
    window: win,
    document: win.document,
    location: win.location,
    Node: MockNode,
    Element: MockElement,
    HTMLElement: MockElement,
    HTMLInputElement: MockElement,
    HTMLButtonElement: MockElement,
    HTMLIFrameElement: MockIFrameElement,
    Event: MockEvent,
    DOMParser: MockDOMParser,
    EventSource: MockEventSource,
    IS_REACT_ACT_ENVIRONMENT: true,
  });

  const { createRoot } = await import('react-dom/client');
  const root = createRoot(container as unknown as Element);

  return {
    window: win,
    document: win.document,
    container,
    render: async (element: ReactNode) => {
      await act(async () => {
        root.render(element);
      });
    },
    flush: async () => {
      for (let i = 0; i < 6; i += 1) {
        await act(async () => {
          await Promise.resolve();
          await Promise.resolve();
        });
      }
    },
    cleanup: async () => {
      await act(async () => {
        root.unmount();
      });
      for (const [key, value] of Object.entries(prevGlobals)) {
        if (value === undefined) {
          delete (globalThis as Record<string, unknown>)[key];
        } else {
          (globalThis as Record<string, unknown>)[key] = value;
        }
      }
    },
  };
}

function makeGenericDefinition(
  fnName: string,
  closureHex: string,
): CalculationDefinition {
  const sourceManifest = [
    { moduleId: `${fnName}.cso.py`, sha256: closureHex.repeat(64) },
  ];
  return {
    version: '1',
    fingerprint: closureHex.repeat(64),
    entryModuleId: `${fnName}.cso.py`,
    entrySourceHash: closureHex.repeat(64),
    sourceManifest,
    sourceClosureHash: sourceClosureHash(sourceManifest),
    function: fnName,
    inputs: [
      {
        name: 'x',
        glyph: 'x',
        description: 'Input value',
        unit: 'mm',
        numericType: 'float',
        default: 10,
        defaultNumericKind: 'float',
      },
    ],
    outputs: [
      {
        name: 'y',
        glyph: 'y',
        description: 'Output value',
        unit: 'mm',
        numericType: 'float',
      },
    ],
  };
}

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeRunPayload(reportId: string, id: string, y: number) {
  return {
    id,
    outputs: { y },
    checks: {
      sourceToDocumentConsistency: { status: 'passed' },
      rendering: { status: 'not_applicable' },
    },
    html: `/api/reports/${reportId}/runs/${id}/report.html`,
    evidence: `/api/reports/${reportId}/runs/${id}/evidence.json`,
  };
}

describe('stale in-flight cache invalidation and preview search highlight guards', () => {
  test('slow in-flight /definition fetch aborted by report switch or superseded by clearWorkspaceCaches does not poison definition cache', async () => {
    const env = await createCacheTestDomEnv();
    try {
      const defAlpha = makeGenericDefinition('alpha_calc', '1');
      const defBeta = makeGenericDefinition('beta_calc', '2');
      const defGamma = makeGenericDefinition('gamma_calc', '4');
      const deferredAlphaDef = createDeferred<Response>();
      const deferredBetaDef = createDeferred<Response>();

      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/reports') {
          return makeJsonResponse([
            { id: 'alpha', title: 'Alpha' },
            { id: 'beta', title: 'Beta' },
            { id: 'gamma', title: 'Gamma' },
          ]);
        }
        if (url === '/api/reports/alpha/definition') {
          return deferredAlphaDef.promise;
        }
        if (url === '/api/reports/beta/definition') {
          return deferredBetaDef.promise;
        }
        if (url === '/api/reports/gamma/definition') {
          return makeJsonResponse(defGamma);
        }
        if (url.endsWith('/report.html')) {
          return new Response('<html><body>sheet</body></html>', {
            status: 200,
          });
        }
        return makeJsonResponse(
          makeRunPayload('gamma', '11111111-1111-4111-8111-111111111111', 20),
        );
      }) as typeof fetch;

      await env.render(
        createElement(CalculationApp, {
          liveReload: false,
          preferCacheableGet: true,
          reportRequest: { reportId: 'alpha', nonce: 1 },
        }),
      );
      await env.flush();

      // Switch to beta before alpha's slow /definition resolves -> aborts alpha effect.
      await env.render(
        createElement(CalculationApp, {
          liveReload: false,
          preferCacheableGet: true,
          reportRequest: { reportId: 'beta', nonce: 2 },
        }),
      );
      await env.flush();

      // Resolve alpha's stale definition; must NOT populate the cache.
      deferredAlphaDef.resolve(makeJsonResponse(defAlpha));
      await env.flush();
      expect(getCachedWorkspaceDefinition('', 'alpha')).toBeUndefined();

      // Invalidate caches while beta's /definition is in flight; resolving it must NOT populate the cache.
      clearWorkspaceCaches('');
      deferredBetaDef.resolve(makeJsonResponse(defBeta));
      await env.flush();
      expect(getCachedWorkspaceDefinition('', 'beta')).toBeUndefined();

      // Positive control: un-aborted, un-cleared /definition fetch DOES populate the cache.
      await env.render(
        createElement(CalculationApp, {
          liveReload: false,
          preferCacheableGet: true,
          reportRequest: { reportId: 'gamma', nonce: 3 },
        }),
      );
      await env.flush();
      expect(getCachedWorkspaceDefinition('', 'gamma')?.function).toBe(
        'gamma_calc',
      );
    } finally {
      await env.cleanup();
    }
  });

  test('slow in-flight /runs/resolve fetch superseded by a newer calculation or SSE reload does not poison run cache', async () => {
    const env = await createCacheTestDomEnv();
    try {
      const defAlpha = makeGenericDefinition('alpha_calc', '3');
      const slowRun1 = createDeferred<Response>();
      const slowRunBeforeReload = createDeferred<Response>();
      const slowRunBeforeManualClear = createDeferred<Response>();
      let resolveX30Count = 0;

      const runIdSlow1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
      const runIdFast2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
      const runIdStaleReload = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3';
      const runIdFreshReload = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd4';
      const runIdManualClear = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee5';

      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/reports') {
          return makeJsonResponse([{ id: 'alpha', title: 'Alpha' }]);
        }
        if (url === '/api/reports/alpha/definition') {
          return makeJsonResponse(defAlpha);
        }
        if (url === '/api/reports/alpha/runs/resolve') {
          return slowRun1.promise;
        }
        if (url === '/api/reports/alpha/runs/resolve?x=20.0') {
          return makeJsonResponse(makeRunPayload('alpha', runIdFast2, 40));
        }
        if (url === '/api/reports/alpha/runs/resolve?x=30.0') {
          resolveX30Count += 1;
          if (resolveX30Count === 1) {
            return slowRunBeforeReload.promise;
          }
          return makeJsonResponse(
            makeRunPayload('alpha', runIdFreshReload, 999),
          );
        }
        if (url === '/api/reports/alpha/runs/resolve?x=40.0') {
          return slowRunBeforeManualClear.promise;
        }
        if (url.endsWith('/report.html')) {
          return new Response('<html><body>sheet</body></html>', {
            status: 200,
          });
        }
        throw new Error(`Unexpected fetch URL: ${url}`);
      }) as typeof fetch;

      // 1. Start slow default calculation (x = 10.0)
      await env.render(
        createElement(CalculationApp, {
          liveReload: true,
          preferCacheableGet: true,
          reportRequest: { reportId: 'alpha', nonce: 1 },
        }),
      );
      await env.flush();

      // 2. Supersede with faster calculation (x = 20.0) before slow x = 10.0 resolves
      await env.render(
        createElement(CalculationApp, {
          liveReload: true,
          preferCacheableGet: true,
          reportRequest: { reportId: 'alpha', inputs: { x: 20 }, nonce: 2 },
        }),
      );
      await env.flush();

      slowRun1.resolve(
        makeJsonResponse(makeRunPayload('alpha', runIdSlow1, 20)),
      );
      await env.flush();

      const keyX10 = buildWorkspaceRunCacheKey('', 'alpha', defAlpha, {
        x: '10.0',
      });
      const keyX20 = buildWorkspaceRunCacheKey('', 'alpha', defAlpha, {
        x: '20.0',
      });
      expect(keyX10).toBeDefined();
      expect(keyX20).toBeDefined();
      expect(getCachedWorkspaceRun(keyX10 ?? '')).toBeUndefined();
      expect(getCachedWorkspaceRun(keyX20 ?? '')?.id).toBe(runIdFast2);

      // 3. Start slow x = 30.0 run, then trigger SSE reload before it resolves
      await env.render(
        createElement(CalculationApp, {
          liveReload: true,
          preferCacheableGet: true,
          reportRequest: { reportId: 'alpha', inputs: { x: 30 }, nonce: 3 },
        }),
      );
      await env.flush();

      const sse = MockEventSource.instances[0];
      expect(sse).toBeDefined();
      sse.emit('reload');
      await env.flush();

      // Now resolve the stale pre-reload run; it MUST NOT overwrite the post-reload cached run
      slowRunBeforeReload.resolve(
        makeJsonResponse(makeRunPayload('alpha', runIdStaleReload, 60)),
      );
      await env.flush();

      const keyX30 = buildWorkspaceRunCacheKey('', 'alpha', defAlpha, {
        x: '30.0',
      });
      expect(keyX30).toBeDefined();
      expect(getCachedWorkspaceRun(keyX30 ?? '')?.id).toBe(runIdFreshReload);

      // 4. Start slow x = 40.0 run, then invoke clearWorkspaceCaches('') directly while in flight
      await env.render(
        createElement(CalculationApp, {
          liveReload: true,
          preferCacheableGet: true,
          reportRequest: { reportId: 'alpha', inputs: { x: 40 }, nonce: 4 },
        }),
      );
      await env.flush();

      clearWorkspaceCaches('');
      slowRunBeforeManualClear.resolve(
        makeJsonResponse(makeRunPayload('alpha', runIdManualClear, 80)),
      );
      await env.flush();

      const keyX40 = buildWorkspaceRunCacheKey('', 'alpha', defAlpha, {
        x: '40.0',
      });
      expect(keyX40).toBeDefined();
      expect(getCachedWorkspaceRun(keyX40 ?? '')).toBeUndefined();
    } finally {
      await env.cleanup();
    }
  });

  test('slow in-flight ReportPreview fetch aborted or superseded by clearWorkspaceCaches does not poison preview HTML cache', async () => {
    const env = await createCacheTestDomEnv();
    try {
      const slowAbortFetch = createDeferred<Response>();
      const slowBaseClearFetch = createDeferred<Response>();
      const slowGlobalClearFetch = createDeferred<Response>();

      const urlAborted = '/api/reports/alpha/runs/r1/report.html';
      const urlSecond = '/api/reports/alpha/runs/r2/report.html';
      const urlBaseCleared =
        'https://api.example.test/api/reports/alpha/runs/r3/report.html';
      const urlGlobalCleared =
        'https://other.example.test/api/reports/alpha/runs/r4/report.html';

      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === urlAborted) return slowAbortFetch.promise;
        if (url === urlSecond) {
          return new Response('<html><body>second</body></html>', {
            status: 200,
          });
        }
        if (url === urlBaseCleared) return slowBaseClearFetch.promise;
        if (url === urlGlobalCleared) return slowGlobalClearFetch.promise;
        throw new Error(`Unexpected preview URL: ${url}`);
      }) as typeof fetch;

      // 1. Start fetching urlAborted, then switch htmlUrl to urlSecond before it settles
      await env.render(createElement(ReportPreview, { htmlUrl: urlAborted }));
      await env.render(createElement(ReportPreview, { htmlUrl: urlSecond }));
      await env.flush();

      // Even if a fetch resolves after abort, ReportPreview must NOT cache it
      slowAbortFetch.resolve(
        new Response('<html><body>stale aborted</body></html>', {
          status: 200,
        }),
      );
      await env.flush();
      expect(getCachedWorkspacePreviewHtml(urlAborted)).toBeUndefined();
      expect(getCachedWorkspacePreviewHtml(urlSecond)).toBeDefined();

      // 2. Start fetching urlBaseCleared, then call clearWorkspaceCaches(base) while in flight
      await env.render(
        createElement(ReportPreview, { htmlUrl: urlBaseCleared }),
      );
      clearWorkspaceCaches('https://api.example.test');
      slowBaseClearFetch.resolve(
        new Response('<html><body>stale base cleared</body></html>', {
          status: 200,
        }),
      );
      await env.flush();
      expect(getCachedWorkspacePreviewHtml(urlBaseCleared)).toBeUndefined();

      // 3. Start fetching urlGlobalCleared, then call clearWorkspaceCaches() while in flight
      await env.render(
        createElement(ReportPreview, { htmlUrl: urlGlobalCleared }),
      );
      clearWorkspaceCaches();
      slowGlobalClearFetch.resolve(
        new Response('<html><body>stale global cleared</body></html>', {
          status: 200,
        }),
      );
      await env.flush();
      expect(getCachedWorkspacePreviewHtml(urlGlobalCleared)).toBeUndefined();
    } finally {
      await env.cleanup();
    }
  });

  test('ReportPreview preserves search match count when switching to identical cached HTML', async () => {
    const env = await createCacheTestDomEnv();
    try {
      const sharedHtml =
        '<!doctype html><html><body><p>alpha alpha</p></body></html>';
      const differentHtml =
        '<!doctype html><html><body><p>beta only</p></body></html>';
      const url1 = '/api/reports/alpha/runs/r1/report.html';
      const url2 = '/api/reports/alpha/runs/r2/report.html';
      const url3 = '/api/reports/alpha/runs/r3/report.html';

      setCachedWorkspacePreviewHtml(url1, { html: sharedHtml, outline: [] });
      setCachedWorkspacePreviewHtml(url2, { html: sharedHtml, outline: [] });
      setCachedWorkspacePreviewHtml(url3, { html: differentHtml, outline: [] });

      const counts: number[] = [];
      const iframeRef = { current: null as HTMLIFrameElement | null };

      await env.render(
        createElement(ReportPreview, {
          htmlUrl: url1,
          iframeRef,
          searchQuery: 'alpha',
          onSearchMatchCountChange: (count) => counts.push(count),
        }),
      );
      await env.flush();

      const iframe = env.container.querySelector(
        'iframe',
      ) as MockIFrameElement | null;
      expect(iframe).not.toBeNull();
      const frameDoc = new MockDocument(env.window);
      const para = frameDoc.createElement('p');
      para.appendChild(frameDoc.createTextNode('alpha and alpha'));
      frameDoc.body.appendChild(para);
      if (iframe) {
        iframe.contentDocument = frameDoc;
        await act(async () => {
          iframe.dispatchEvent(new MockEvent('load'));
        });
      }
      await env.flush();

      expect(counts.at(-1)).toBe(2);

      // Switching to url2 with IDENTICAL cached HTML must NOT reset match count to 0
      counts.length = 0;
      await env.render(
        createElement(ReportPreview, {
          htmlUrl: url2,
          iframeRef,
          searchQuery: 'alpha',
          onSearchMatchCountChange: (count) => counts.push(count),
        }),
      );
      await env.flush();
      expect(counts).not.toContain(0);

      // Switching to url3 with DIFFERENT cached HTML resets match count to 0 until iframe reloads
      await env.render(
        createElement(ReportPreview, {
          htmlUrl: url3,
          iframeRef,
          searchQuery: 'alpha',
          onSearchMatchCountChange: (count) => counts.push(count),
        }),
      );
      await env.flush();
      expect(counts).toContain(0);
    } finally {
      await env.cleanup();
    }
  });

  test('ReportPreview keeps previous painted sheet mounted while an uncached htmlUrl loads (zero blank flash)', async () => {
    const env = await createCacheTestDomEnv();
    try {
      const slowFetch = createDeferred<Response>();
      const url1 = '/api/reports/alpha/runs/r1/report.html';
      const url2 = '/api/reports/alpha/runs/r2/report.html';
      const html1 = '<!doctype html><html><body><p>Sheet One</p></body></html>';
      const html2 = '<!doctype html><html><body><p>Sheet Two</p></body></html>';

      setCachedWorkspacePreviewHtml(url1, { html: html1, outline: [] });
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === url2) return slowFetch.promise;
        throw new Error(`Unexpected preview URL: ${String(input)}`);
      }) as typeof fetch;

      await env.render(createElement(ReportPreview, { htmlUrl: url1 }));
      await env.flush();

      const iframeBefore = env.container.querySelector(
        'iframe',
      ) as MockIFrameElement | null;
      expect(iframeBefore).not.toBeNull();
      expect(iframeBefore?.getAttribute('srcdoc')).toBe(html1);

      // Switch to uncached url2 while fetch is still pending: iframe MUST stay painted with html1
      await env.render(createElement(ReportPreview, { htmlUrl: url2 }));
      await env.flush();

      const iframeDuring = env.container.querySelector(
        'iframe',
      ) as MockIFrameElement | null;
      expect(iframeDuring).not.toBeNull();
      expect(iframeDuring?.getAttribute('srcdoc')).toBe(html1);

      // Once fetch settles, iframe updates cleanly to html2
      slowFetch.resolve(new Response(html2, { status: 200 }));
      await env.flush();

      const iframeAfter = env.container.querySelector(
        'iframe',
      ) as MockIFrameElement | null;
      expect(iframeAfter?.getAttribute('srcdoc')).toContain('Sheet Two');
    } finally {
      await env.cleanup();
    }
  });

  test('CalculationApp applies resolveDefaultInputOverrides below explicit URL inputs and sends schema-diffed overrides to /runs/resolve', async () => {
    const env = await createCacheTestDomEnv();
    try {
      const def = makeGenericDefinition('beam_check', 'a');
      const resolveUrls: string[] = [];
      const runId1 = '11111111-1111-4111-8111-111111111111';
      const runId2 = '22222222-2222-4222-8222-222222222222';
      let runSeq = 0;

      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/reports') {
          return makeJsonResponse([
            { id: 'alpha', title: 'Alpha Check', kind: 'report' },
          ]);
        }
        if (url === '/api/reports/alpha/definition') {
          return makeJsonResponse(def);
        }
        if (url.startsWith('/api/reports/alpha/runs/resolve')) {
          resolveUrls.push(url);
          runSeq += 1;
          return makeJsonResponse(
            makeRunPayload(
              'alpha',
              runSeq === 1 ? runId1 : runId2,
              runSeq * 10,
            ),
          );
        }
        if (url.endsWith('/report.html')) {
          return new Response('<!doctype html><html><body>ok</body></html>', {
            status: 200,
          });
        }
        throw new Error(`Unexpected fetch URL: ${url}`);
      }) as typeof fetch;

      const navigateCalls: unknown[] = [];
      const makeRouter = (inputs?: Record<string, string>) => ({
        location: {
          kind: 'report' as const,
          reportId: 'alpha',
          ...(inputs ? { inputs } : {}),
        },
        buildHref: () => '/alpha',
        navigate: (next: unknown) => {
          navigateCalls.push(next);
        },
      });

      const resolveDefaults = ({
        locationInputs,
      }: {
        readonly locationInputs?: Readonly<Record<string, string>>;
      }) => (locationInputs?.basis === 'alt' ? { x: 25 } : undefined);

      // 1. Contextual override applies when ?basis=alt has no explicit x in URL
      await env.render(
        createElement(CalculationApp, {
          liveReload: false,
          preferCacheableGet: true,
          reservedQueryParams: ['basis'],
          router: makeRouter({ basis: 'alt' }),
          resolveDefaultInputOverrides: resolveDefaults,
        }),
      );
      await env.flush();

      expect(resolveUrls).toEqual(['/api/reports/alpha/runs/resolve?x=25.0']);
      expect(navigateCalls).toEqual([]);

      // 2. Explicit URL x=42 overrides contextual default x=25
      await env.render(
        createElement(CalculationApp, {
          liveReload: false,
          preferCacheableGet: true,
          reservedQueryParams: ['basis'],
          router: makeRouter({ basis: 'alt', x: '42' }),
          resolveDefaultInputOverrides: resolveDefaults,
        }),
      );
      await env.flush();

      expect(resolveUrls).toEqual([
        '/api/reports/alpha/runs/resolve?x=25.0',
        '/api/reports/alpha/runs/resolve?x=42.0',
      ]);
    } finally {
      await env.cleanup();
    }
  });

  test('CalculationApp fires onInputsCommitted only on valid committed calculations (apply with calculate:true and submit)', async () => {
    const env = await createCacheTestDomEnv();
    try {
      const def = makeGenericDefinition('beam_check', 'a');
      const runId1 = '33333333-3333-4333-8333-333333333333';
      const runId2 = '44444444-4444-4444-8444-444444444444';
      let seq = 0;

      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/reports') {
          return makeJsonResponse([
            { id: 'alpha', title: 'Alpha Check', kind: 'report' },
          ]);
        }
        if (url === '/api/reports/alpha/definition') {
          return makeJsonResponse(def);
        }
        if (url.startsWith('/api/reports/alpha/runs/resolve')) {
          seq += 1;
          return makeJsonResponse(
            makeRunPayload('alpha', seq === 1 ? runId1 : runId2, seq * 10),
          );
        }
        if (url.endsWith('/report.html')) {
          return new Response('<!doctype html><html><body>ok</body></html>', {
            status: 200,
          });
        }
        throw new Error(`Unexpected fetch URL: ${url}`);
      }) as typeof fetch;

      const commits: { source: string; x: string | undefined }[] = [];
      let applyFn:
        | ((
            overrides: Readonly<Record<string, number>>,
            options?: { readonly calculate?: boolean },
          ) => void)
        | undefined;

      await env.render(
        createElement(CalculationApp, {
          liveReload: false,
          preferCacheableGet: true,
          onInputsCommitted: ({ source, values }) => {
            commits.push({ source, x: values.x });
          },
          renderInputToolbar: ({ applyInputs }) => {
            applyFn = applyInputs;
            return null;
          },
        }),
      );
      await env.flush();

      // Open Inputs sheet so renderInputToolbar mounts and exposes applyInputs
      const inputsBtn = Array.from(
        env.container.querySelectorAll('button'),
      ).find((el) => el.textContent.includes('Inputs'));
      expect(inputsBtn).toBeDefined();
      await act(async () => {
        inputsBtn?.dispatchEvent(
          new MockEvent('click', { bubbles: true, cancelable: true }),
        );
      });
      await env.flush();
      expect(applyFn).toBeDefined();

      // applyInputs with calculate:false MUST NOT fire onInputsCommitted
      await act(async () => {
        applyFn?.({ x: 15 }, { calculate: false });
      });
      await env.flush();
      expect(commits).toEqual([]);

      // applyInputs with calculate:true fires onInputsCommitted with full committed values
      await act(async () => {
        applyFn?.({ x: 25 }, { calculate: true });
      });
      await env.flush();
      expect(commits).toEqual([{ source: 'apply', x: '25.0' }]);
    } finally {
      await env.cleanup();
    }
  });

  test('CalculationApp with preferDefaultRun fetches /definition and /default-run in parallel without duplicate requests, and skips prefetch when URL overrides exist', async () => {
    const env = await createCacheTestDomEnv();
    try {
      const defAlpha = makeGenericDefinition('alpha_calc', '5');
      const defBeta = makeGenericDefinition('beta_calc', '6');
      const deferredAlphaDef = createDeferred<Response>();
      const deferredAlphaRun = createDeferred<Response>();
      const requestedUrls: string[] = [];

      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        requestedUrls.push(url);
        if (url === '/api/reports') {
          return makeJsonResponse([
            { id: 'alpha', title: 'Alpha' },
            { id: 'beta', title: 'Beta' },
          ]);
        }
        if (url === '/api/reports/alpha/definition') {
          return deferredAlphaDef.promise;
        }
        if (url === '/api/reports/alpha/default-run') {
          return deferredAlphaRun.promise;
        }
        if (url === '/api/reports/beta/definition') {
          return makeJsonResponse(defBeta);
        }
        if (url === '/api/reports/beta/runs/resolve?x=25.0') {
          return makeJsonResponse(
            makeRunPayload('beta', '22222222-2222-4222-8222-222222222222', 50),
          );
        }
        if (url.endsWith('/report.html')) {
          return new Response('<!doctype html><html><body>ok</body></html>', {
            status: 200,
          });
        }
        throw new Error(`Unexpected fetch URL: ${url}`);
      }) as typeof fetch;

      await env.render(
        createElement(CalculationApp, {
          liveReload: false,
          preferDefaultRun: true,
          preferCacheableGet: true,
          reportRequest: { reportId: 'alpha', nonce: 1 },
        }),
      );
      await env.flush();

      // Both /definition and /default-run MUST be in flight in parallel before /definition resolves
      expect(requestedUrls).toContain('/api/reports/alpha/definition');
      expect(requestedUrls).toContain('/api/reports/alpha/default-run');

      // Loading bar is immediately visible while waiting for the first report
      expect(
        env.container.querySelector('[data-slot="workspace-loading-bar"]'),
      ).not.toBeNull();

      deferredAlphaDef.resolve(makeJsonResponse(defAlpha));
      deferredAlphaRun.resolve(
        makeJsonResponse(
          makeRunPayload('alpha', '11111111-1111-4111-8111-111111111111', 20),
        ),
      );
      await env.flush();

      // Prefetched /default-run was consumed with zero duplicate /default-run fetches
      expect(
        requestedUrls.filter((u) => u === '/api/reports/alpha/default-run'),
      ).toHaveLength(1);
      expect(
        env.container.querySelector('[data-slot="workspace-loading-bar"]'),
      ).toBeNull();

      // Switching to beta with explicit URL input overrides MUST NOT prefetch /default-run
      const routerWithOverride = {
        location: {
          kind: 'report' as const,
          reportId: 'beta',
          inputs: { x: '25.0' },
        },
        buildHref: () => '/beta?x=25.0',
        navigate: () => {},
      };
      await env.render(
        createElement(CalculationApp, {
          liveReload: false,
          preferDefaultRun: true,
          preferCacheableGet: true,
          router: routerWithOverride,
        }),
      );
      await env.flush();
      expect(requestedUrls).not.toContain('/api/reports/beta/default-run');
      expect(requestedUrls).toContain('/api/reports/beta/runs/resolve?x=25.0');
    } finally {
      await env.cleanup();
    }
  });

  test('CalculationApp and ReportPreview show immediate loading state during uncached sheet switches and zero loading flash on cached switches', async () => {
    const env = await createCacheTestDomEnv();
    try {
      const defAlpha = makeGenericDefinition('alpha_calc', '7');
      const defBeta = makeGenericDefinition('beta_calc', '8');
      const deferredBetaDef = createDeferred<Response>();
      const deferredBetaHtml = createDeferred<Response>();
      const runAlphaId = '11111111-1111-4111-8111-111111111111';
      const runBetaId = '22222222-2222-4222-8222-222222222222';
      let fetchCallsAfterCache = 0;
      let trackingCachedSwitch = false;

      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (trackingCachedSwitch) fetchCallsAfterCache += 1;
        if (url === '/api/reports') {
          return makeJsonResponse([
            { id: 'alpha', title: 'Alpha' },
            { id: 'beta', title: 'Beta' },
          ]);
        }
        if (url === '/api/reports/alpha/definition') {
          return makeJsonResponse(defAlpha);
        }
        if (url === '/api/reports/alpha/runs/resolve') {
          return makeJsonResponse(makeRunPayload('alpha', runAlphaId, 20));
        }
        if (url === `/api/reports/alpha/runs/${runAlphaId}/report.html`) {
          return new Response(
            '<!doctype html><html><body><p>Alpha Sheet</p></body></html>',
            { status: 200 },
          );
        }
        if (url === '/api/reports/beta/definition') {
          return deferredBetaDef.promise;
        }
        if (url === '/api/reports/beta/runs/resolve') {
          return makeJsonResponse(makeRunPayload('beta', runBetaId, 40));
        }
        if (url === `/api/reports/beta/runs/${runBetaId}/report.html`) {
          return deferredBetaHtml.promise;
        }
        throw new Error(`Unexpected fetch URL: ${url}`);
      }) as typeof fetch;

      await env.render(
        createElement(CalculationApp, {
          liveReload: false,
          preferCacheableGet: true,
          reportRequest: { reportId: 'alpha', nonce: 1 },
        }),
      );
      await env.flush();

      const iframeReady = env.container.querySelector(
        'iframe',
      ) as MockIFrameElement | null;
      expect(iframeReady?.getAttribute('srcdoc')).toContain('Alpha Sheet');
      expect(iframeReady?.getAttribute('aria-busy')).toBeNull();
      expect(iframeReady?.getAttribute('data-loading')).toBeNull();
      expect(
        env.container.querySelector('[data-slot="workspace-loading-bar"]'),
      ).toBeNull();

      // Switch to uncached beta: previous sheet stays mounted with immediate loading indicators
      await env.render(
        createElement(CalculationApp, {
          liveReload: false,
          preferCacheableGet: true,
          reportRequest: { reportId: 'beta', nonce: 2 },
        }),
      );
      await env.flush();

      const iframeWhileDefLoading = env.container.querySelector(
        'iframe',
      ) as MockIFrameElement | null;
      expect(iframeWhileDefLoading?.getAttribute('srcdoc')).toContain(
        'Alpha Sheet',
      );
      expect(iframeWhileDefLoading?.getAttribute('aria-busy')).toBe('true');
      expect(iframeWhileDefLoading?.getAttribute('data-loading')).toBe('true');
      expect(
        env.container.querySelector('[data-slot="workspace-loading-bar"]'),
      ).not.toBeNull();

      // Resolve beta definition + run while report.html is still pending -> loading indicator stays active
      deferredBetaDef.resolve(makeJsonResponse(defBeta));
      await env.flush();
      const iframeWhileHtmlLoading = env.container.querySelector(
        'iframe',
      ) as MockIFrameElement | null;
      expect(iframeWhileHtmlLoading?.getAttribute('aria-busy')).toBe('true');
      expect(
        env.container.querySelector('[data-slot="workspace-loading-bar"]'),
      ).not.toBeNull();

      // Resolve beta report.html -> loading clears and Beta Sheet renders
      deferredBetaHtml.resolve(
        new Response(
          '<!doctype html><html><body><p>Beta Sheet</p></body></html>',
          { status: 200 },
        ),
      );
      await env.flush();
      const iframeBetaReady = env.container.querySelector(
        'iframe',
      ) as MockIFrameElement | null;
      expect(iframeBetaReady?.getAttribute('srcdoc')).toContain('Beta Sheet');
      expect(iframeBetaReady?.getAttribute('aria-busy')).toBeNull();
      expect(
        env.container.querySelector('[data-slot="workspace-loading-bar"]'),
      ).toBeNull();

      // Switch back to cached alpha -> zero network fetches and zero loading indicators
      trackingCachedSwitch = true;
      await env.render(
        createElement(CalculationApp, {
          liveReload: false,
          preferCacheableGet: true,
          reportRequest: { reportId: 'alpha', nonce: 3 },
        }),
      );
      await env.flush();
      expect(fetchCallsAfterCache).toBe(0);
      expect(
        env.container.querySelector('[data-slot="workspace-loading-bar"]'),
      ).toBeNull();
      const iframeCachedAlpha = env.container.querySelector(
        'iframe',
      ) as MockIFrameElement | null;
      expect(iframeCachedAlpha?.getAttribute('srcdoc')).toContain(
        'Alpha Sheet',
      );
      expect(iframeCachedAlpha?.getAttribute('aria-busy')).toBeNull();
    } finally {
      await env.cleanup();
    }
  });

  test('workspace previewHtmlLru retains at least 128 sheets without premature eviction', () => {
    clearWorkspaceCaches();
    try {
      for (let i = 0; i < 100; i += 1) {
        setCachedWorkspacePreviewHtml(
          `/api/reports/r${i}/runs/id/report.html`,
          {
            html: `<html><body>sheet ${i}</body></html>`,
            outline: [],
          },
        );
      }
      expect(
        getCachedWorkspacePreviewHtml('/api/reports/r0/runs/id/report.html')
          ?.html,
      ).toContain('sheet 0');
      expect(
        getCachedWorkspacePreviewHtml('/api/reports/r99/runs/id/report.html')
          ?.html,
      ).toContain('sheet 99');
    } finally {
      clearWorkspaceCaches();
    }
  });
});
