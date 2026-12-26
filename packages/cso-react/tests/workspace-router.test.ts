import {
  CalculationDefinitionSchema,
  sourceClosureHash,
} from '@cs-object/core';
import {
  applyQueryInputOverrides,
  CalculationApp,
  diffInputValuesFromDefaults,
  extractSheetOutline,
  findOutlineTarget,
  KEY_RESULTS_OUTLINE_ID,
  type PathWorkspaceRouterCodec,
  SheetOutlineMenu,
  SheetOutlineRail,
  useHashWorkspaceRouter,
  usePathWorkspaceRouter,
  type WorkspaceCustomSurface,
  type WorkspaceLocation,
  type WorkspaceReportItem,
  WorkspaceSidebar,
} from '@cs-object/react/workspace';
import {
  act,
  cloneElement,
  createElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type {
  ReportPreviewProps,
  ReportPreviewScrollTarget,
} from '../src/workspace/ReportPreview.tsx';
import { clearWorkspaceCaches as clearSourceWorkspaceCaches } from '../src/workspace/run-cache.ts';
import type { SheetOutlineEntry } from '../src/workspace/sheet-outline.ts';

interface CapturedPreviewRender {
  readonly htmlUrl?: string;
  readonly scrollTarget?: ReportPreviewScrollTarget;
  readonly onOutlineChange?: (entries: readonly SheetOutlineEntry[]) => void;
}

const previewSpyState: {
  renders: CapturedPreviewRender[];
  latest?: CapturedPreviewRender;
  autoOutline: readonly SheetOutlineEntry[];
} = {
  renders: [],
  latest: undefined,
  autoOutline: [],
};

vi.mock('../src/workspace/ReportPreview.tsx', async () => {
  const React = await import('react');
  return {
    ReportPreview: (props: ReportPreviewProps) => {
      const snapshot: CapturedPreviewRender = {
        htmlUrl: props.htmlUrl,
        scrollTarget: props.scrollTarget,
        onOutlineChange: props.onOutlineChange,
      };
      previewSpyState.renders.push(snapshot);
      previewSpyState.latest = snapshot;
      const outlineEntries = previewSpyState.autoOutline;
      const onOutlineChange = props.onOutlineChange;
      React.useEffect(() => {
        if (props.htmlUrl && outlineEntries.length > 0) {
          onOutlineChange?.(outlineEntries);
        }
      }, [props.htmlUrl, outlineEntries, onOutlineChange]);
      return React.createElement('div', {
        'data-slot': 'mock-report-preview',
        'data-html-url': props.htmlUrl ?? '',
        'data-scroll-target': props.scrollTarget?.id ?? '',
      });
    },
  };
});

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

vi.mock('../src/workspace/ui/scroll-area.tsx', () => ({
  ScrollArea: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
  ScrollAreaViewport: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
  ScrollAreaContent: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
  ScrollAreaScrollbar: () => null,
  ScrollAreaThumb: () => null,
}));

import { CalculationApp as SourceCalculationApp } from '../src/workspace/CalculationApp.tsx';
import {
  formatHashWorkspaceLocation,
  isPlainLeftClick,
  parseHashWorkspaceLocation,
  usePathWorkspaceRouter as useSourcePathWorkspaceRouter,
} from '../src/workspace/router.ts';

const numericInputs = [
  {
    name: 'depth',
    numericType: 'float' as const,
    default: 450,
    bounds: { gt: 0, le: 2000 },
  },
  {
    name: 'grade',
    numericType: 'int' as const,
    default: 355,
    choices: [{ value: 235 }, { value: 275 }, { value: 355 }, { value: 460 }],
  },
  {
    name: 'offset',
    numericType: 'float' as const,
    default: 0,
  },
  {
    name: 'count',
    numericType: 'int' as const,
    default: 2,
    bounds: { ge: 1, lt: 10 },
  },
];

describe('ADR-0005 strict URL query input parsing and default-diff serialization', () => {
  test('applies valid query params and classifies unknown, invalid, choice, and bounds issues', () => {
    const base = {
      depth: '450.0',
      grade: '355',
      offset: '0.0',
      count: '2',
    };

    const result = applyQueryInputOverrides(
      numericInputs,
      base,
      {
        depth: '300',
        grade: '355.0', // float token rejected for int per ADR-0005
        count: '10', // violates strict lt: 10
        offset: '-0.0',
        bogus: '42', // unknown
        host_mode: 'alt', // reserved
      },
      { reservedKeys: new Set(['host_mode']) },
    );

    expect(result.values).toEqual({
      depth: '300.0',
      grade: '355',
      offset: '-0.0',
      count: '2',
    });
    expect(result.appliedKeys).toEqual(['depth', 'offset']);
    expect(
      result.issues.map((i) => ({ key: i.key, reason: i.reason })),
    ).toEqual([
      { key: 'grade', reason: 'invalid' },
      { key: 'count', reason: 'bounds' },
      { key: 'bogus', reason: 'unknown' },
    ]);
  });

  test('rejects NaN, Infinity, non-decimal tokens, unsafe integers, and disallowed choices', () => {
    const base = {
      depth: '450.0',
      grade: '355',
      offset: '0.0',
      count: '2',
    };

    const badTokens = [
      'NaN',
      'Infinity',
      '-Infinity',
      '0x10',
      '1_000',
      'abc',
      '',
      '9007199254740993',
    ];
    for (const token of badTokens) {
      const res = applyQueryInputOverrides(numericInputs, base, {
        depth: token,
      });
      expect(res.appliedKeys, `token "${token}" should be rejected`).toEqual(
        [],
      );
      expect(res.issues[0]?.reason).toBe('invalid');
    }

    const badChoice = applyQueryInputOverrides(numericInputs, base, {
      grade: '300',
    });
    expect(badChoice.appliedKeys).toEqual([]);
    expect(badChoice.issues).toEqual([
      expect.objectContaining({ key: 'grade', reason: 'choice' }),
    ]);

    // Accepts large float with explicit exponent syntax per ADR-0005
    const largeFloat = applyQueryInputOverrides(numericInputs, base, {
      offset: '1e20',
    });
    expect(largeFloat.appliedKeys).toEqual(['offset']);
    expect(largeFloat.issues).toEqual([]);
    expect(largeFloat.values.offset).toBe('1e+20');

    // Deduplicates repeated URLSearchParams entries (last value wins) and blocks prototype keys
    const repeated = new URLSearchParams('depth=abc&depth=500&__proto__=1');
    const dedupRes = applyQueryInputOverrides(numericInputs, base, repeated);
    expect(dedupRes.values.depth).toBe('500.0');
    expect(dedupRes.appliedKeys).toEqual(['depth']);
    expect(dedupRes.issues).toEqual([]);
  });

  test('diffInputValuesFromDefaults emits only non-default canonical values', () => {
    expect(
      diffInputValuesFromDefaults(numericInputs, {
        depth: '450.0',
        grade: '355',
        offset: '0.0',
        count: '2',
      }),
    ).toEqual({});

    expect(
      diffInputValuesFromDefaults(numericInputs, {
        depth: '310.4',
        grade: '275',
        offset: '-0.0',
        count: '2',
      }),
    ).toEqual({
      depth: '310.4',
      grade: '275',
      offset: '-0.0',
    });

    // Preserves ADR-0005 float canonical spelling (460.0 stays 460.0; unsafe integer float keeps exponent; int literal 450 stays distinct from float default 450.0)
    expect(
      diffInputValuesFromDefaults(numericInputs, {
        depth: '460.0',
        grade: '355',
        offset: '1e+16',
        count: '2',
      }),
    ).toEqual({
      depth: '460.0',
      offset: '1e+16',
    });

    expect(
      diffInputValuesFromDefaults(numericInputs, {
        depth: '450',
        grade: '355',
        offset: '0.0',
        count: '2',
      }),
    ).toEqual({
      depth: '450',
    });
  });
});

describe('WorkspaceRouter hash & path codecs and native <a href> rendering', () => {
  test('hash router parses report + query params and keeps #reportId intact without anchor corruption', () => {
    expect(
      parseHashWorkspaceLocation({
        pathname: '/',
        search: '',
        hash: '#beam-check?depth=300&grade=355',
      }),
    ).toEqual({
      kind: 'report',
      reportId: 'beam-check',
      inputs: { depth: '300', grade: '355' },
    });

    expect(
      parseHashWorkspaceLocation({
        pathname: '/',
        search: '?report=plate-check&depth=250',
        hash: '',
      }),
    ).toEqual({
      kind: 'report',
      reportId: 'plate-check',
      inputs: { depth: '250' },
    });

    // Anchor does NOT overwrite #reportId in hash-router mode
    expect(
      formatHashWorkspaceLocation({
        kind: 'report',
        reportId: 'beam-check',
        inputs: { depth: '300' },
        anchor: 'cso-section-2',
      }),
    ).toBe('#beam-check?depth=300');

    expect(
      isPlainLeftClick({
        defaultPrevented: false,
        button: 0,
        metaKey: false,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
      }),
    ).toBe(true);
    expect(
      isPlainLeftClick({
        defaultPrevented: false,
        button: 0,
        metaKey: true,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
      }),
    ).toBe(false);
    expect(
      isPlainLeftClick({
        defaultPrevented: false,
        button: 1,
        metaKey: false,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
      }),
    ).toBe(false);
  });

  test('usePathWorkspaceRouter upgrades legacy URLs on initial SSR/mount and passes canonical hrefs through CalculationApp', () => {
    const codec: PathWorkspaceRouterCodec = {
      parse: (url): WorkspaceLocation => {
        if (url.pathname.startsWith('/surfaces/')) {
          return {
            kind: 'surface',
            surfaceId: url.pathname.slice('/surfaces/'.length),
            path: url.pathname,
          };
        }
        const reportId = url.pathname.startsWith('/reports/')
          ? url.pathname.slice('/reports/'.length)
          : undefined;
        const anchor = url.hash.length > 1 ? url.hash.slice(1) : undefined;
        return {
          kind: 'report',
          ...(reportId ? { reportId } : {}),
          ...(anchor ? { anchor } : {}),
        };
      },
      format: (loc) => {
        if (loc.kind === 'surface') {
          return loc.path ?? `/surfaces/${loc.surfaceId}`;
        }
        const base = loc.reportId ? `/reports/${loc.reportId}` : '/';
        return loc.anchor ? `${base}#${loc.anchor}` : base;
      },
      upgradeLegacy: (url) => {
        if (url.pathname === '/' && url.hash === '#legacy-report') {
          return '/reports/legacy-report';
        }
        return undefined;
      },
    };

    let capturedLocation: WorkspaceLocation | undefined;
    let capturedHref: string | undefined;

    function PathHarness({ initialUrl }: { readonly initialUrl: string }) {
      const router = usePathWorkspaceRouter(codec, { initialUrl });
      capturedLocation = router.location;
      capturedHref = router.buildHref({
        kind: 'report',
        reportId: 'alpha',
        anchor: 'cso-key-results',
      });
      return createElement(CalculationApp, {
        brand: 'Router Harness',
        router,
        liveReload: false,
      });
    }

    const html = renderToStaticMarkup(
      createElement(PathHarness, { initialUrl: '/#legacy-report' }),
    );
    expect(html).toContain('Router Harness');
    expect(capturedLocation).toEqual({
      kind: 'report',
      reportId: 'legacy-report',
    });
    expect(capturedHref).toBe('/reports/alpha#cso-key-results');

    // Hash router hook works cleanly in SSR as well
    let hashHref: string | undefined;
    function HashHarness() {
      const router = useHashWorkspaceRouter({
        defaultReportId: 'alpha',
        initialUrl: '/#alpha',
      });
      hashHref = router.buildHref({ kind: 'report', reportId: 'beta' });
      return createElement('div', null, router.location.kind);
    }
    expect(renderToStaticMarkup(createElement(HashHarness))).toContain(
      'report',
    );
    expect(hashHref).toBe('#beta');
  });

  test('renders native <a href> on sidebar reports, rail custom surfaces with href, and outline links', () => {
    const reports: readonly WorkspaceReportItem[] = [
      { id: 'alpha', title: 'Alpha Report', group: 'Primary' },
      { id: 'beta', title: 'Beta Report', group: 'Primary' },
    ];
    const surfaces: readonly WorkspaceCustomSurface[] = [
      {
        id: 'matrix',
        label: 'Matrix View',
        shortLabel: 'Matrix',
        railCode: 'MX',
        href: '/surfaces/matrix',
        parentDisciplineId: 'primary',
        renderSidebar: () => createElement('div', null, 'Matrix Sidebar'),
        renderMain: () => createElement('div', null, 'Matrix Main'),
      },
    ];
    const html = renderToStaticMarkup(
      createElement(WorkspaceSidebar, {
        reports,
        selected: reports[0],
        onSelect: () => {},
        buildReportHref: (report) => `/reports/${report.id}`,
        catalog: {
          disciplines: [
            {
              id: 'primary',
              label: 'Primary',
              shortLabel: 'Prim',
              railCode: 'P1',
            },
          ],
          classify: (report) => ({
            report,
            disciplineId: 'primary',
            layer: 'primary',
            sectionKey: 'grp',
            sectionLabel: 'Group',
          }),
        },
        surfaces,
      }),
    );

    expect(html).toContain('href="/reports/alpha"');
    expect(html).toContain('href="/reports/beta"');
    expect(html).toContain('<a href="/surfaces/matrix"');
    expect(html).toContain('data-slot="rail-surface-button"');

    const outlineEntries = [
      {
        id: 'cso-key-results',
        kind: 'key-results' as const,
        title: 'Key results',
        depth: 0,
      },
      {
        id: 'cso-section-1',
        kind: 'section' as const,
        number: '1',
        title: 'Geometry',
        depth: 0,
      },
    ];
    const railHtml = renderToStaticMarkup(
      createElement(SheetOutlineRail, {
        entries: outlineEntries,
        activeId: 'cso-key-results',
        onSelect: () => {},
        buildHref: (id) => `/reports/alpha#${id}`,
      }),
    );
    expect(railHtml).toContain('<a href="/reports/alpha#cso-key-results"');
    expect(railHtml).toContain('<a href="/reports/alpha#cso-section-1"');
    expect(railHtml).toContain('aria-current="location"');

    const menuHtml = renderToStaticMarkup(
      createElement(SheetOutlineMenu, {
        entries: outlineEntries,
        activeId: 'cso-section-1',
        onSelect: () => {},
        buildHref: (id) => `/reports/alpha#${id}`,
      }),
    );
    expect(menuHtml).toContain('id="sheet-outline-trigger"');
  });

  test('extractSheetOutline preserves explicit #cso-key-results id and findOutlineTarget resolves both forms', () => {
    const keyResultsEl = {
      getAttribute(name: string) {
        return name === 'id' ? 'cso-key-results' : null;
      },
      querySelector() {
        return null;
      },
    };
    const makeHeading = (id: string, title: string) => ({
      textContent: title,
      getAttribute() {
        return null;
      },
      setAttribute() {},
      querySelector() {
        return null;
      },
      closest() {
        return {
          getAttribute: (name: string) => (name === 'id' ? id : null),
          setAttribute() {},
        };
      },
    });
    const doc = {
      querySelectorAll(selector: string) {
        return selector === '.cso-section-heading'
          ? [makeHeading('sec-1', 'One'), makeHeading('sec-2', 'Two')]
          : [];
      },
      querySelector(selector: string) {
        return selector === '.cso-key-results' ? keyResultsEl : null;
      },
      getElementById(id: string) {
        return id === 'cso-key-results' ? keyResultsEl : null;
      },
    } as unknown as Document;

    const extracted = extractSheetOutline(doc);
    expect(extracted[0]?.id).toBe('cso-key-results');
    expect(findOutlineTarget(doc, 'cso-key-results')).toBe(keyResultsEl);
    expect(findOutlineTarget(doc, KEY_RESULTS_OUTLINE_ID)).toBe(keyResultsEl);
  });
});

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
  readonly button: number;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;

  constructor(
    type: string,
    init?: {
      bubbles?: boolean;
      cancelable?: boolean;
      button?: number;
      metaKey?: boolean;
      ctrlKey?: boolean;
      shiftKey?: boolean;
      altKey?: boolean;
    },
  ) {
    this.type = type;
    this.bubbles = init?.bubbles ?? false;
    this.cancelable = init?.cancelable ?? false;
    this.button = init?.button ?? 0;
    this.metaKey = init?.metaKey ?? false;
    this.ctrlKey = init?.ctrlKey ?? false;
    this.shiftKey = init?.shiftKey ?? false;
    this.altKey = init?.altKey ?? false;
  }

  preventDefault(): void {
    if (this.cancelable) this.defaultPrevented = true;
  }

  stopPropagation(): void {
    this.propagationStopped = true;
  }

  stopImmediatePropagation(): void {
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

  get isConnected(): boolean {
    let cur: MockNode | null = this;
    while (cur) {
      if (cur.nodeType === 9) return true;
      cur = cur.parentNode;
    }
    return false;
  }

  contains(other: MockNode | null): boolean {
    let cur = other;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentNode;
    }
    return false;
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
  readonly namespaceURI = 'http://www.w3.org/1999/xhtml';
  private readonly attrs = new Map<string, string>();
  private _value = '';
  defaultValue = '';
  checked = false;
  defaultChecked = false;
  disabled = false;
  type = '';
  name = '';
  oninput: unknown = null;
  onchange: unknown = null;
  scrollTop = 0;
  clientWidth = 1200;
  clientHeight = 800;
  readonly style: Record<string, string> & {
    setProperty: (k: string, v: string) => void;
    removeProperty: (k: string) => void;
  };

  constructor(tag: string, ownerDocument: MockDocument) {
    const upper = tag.toUpperCase();
    super(1, upper, ownerDocument);
    this.tagName = upper;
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

  get href(): string {
    return this.attrs.get('href') ?? '';
  }

  set href(next: string) {
    this.attrs.set('href', next);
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

  get innerHTML(): string {
    return this.textContent;
  }

  set innerHTML(value: string) {
    this.textContent = value;
  }

  getBoundingClientRect(): {
    top: number;
    bottom: number;
    left: number;
    right: number;
    width: number;
    height: number;
  } {
    return {
      top: 0,
      bottom: this.clientHeight,
      left: 0,
      right: this.clientWidth,
      width: this.clientWidth,
      height: this.clientHeight,
    };
  }

  focus(): void {
    if (this.ownerDocument) {
      this.ownerDocument.activeElement = this;
    }
  }

  select(): void {}

  matches(selector: string): boolean {
    return matchesSimpleSelector(this, selector);
  }

  closest(selector: string): MockElement | null {
    let cur: MockNode | null = this;
    while (cur) {
      if (cur instanceof MockElement && cur.matches(selector)) {
        return cur;
      }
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

function matchesSimpleSelector(el: MockElement, selector: string): boolean {
  const parts = selector
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const part of parts) {
    const tokens = part.split(/\s+/);
    if (tokens.length > 1) {
      const leaf = tokens[tokens.length - 1];
      if (!matchesCompound(el, leaf)) continue;
      let cur = el.parentNode;
      let idx = tokens.length - 2;
      while (cur && idx >= 0) {
        if (cur instanceof MockElement && matchesCompound(cur, tokens[idx])) {
          idx -= 1;
        }
        cur = cur.parentNode;
      }
      if (idx < 0) return true;
    } else if (matchesCompound(el, part)) {
      return true;
    }
  }
  return false;
}

function matchesCompound(el: MockElement, compound: string): boolean {
  let rest = compound;
  const tagMatch = /^([a-zA-Z][a-zA-Z0-9-]*)/.exec(rest);
  if (tagMatch) {
    if (el.tagName !== tagMatch[1].toUpperCase()) return false;
    rest = rest.slice(tagMatch[0].length);
  }
  while (rest.length > 0) {
    if (rest.startsWith('#')) {
      const m = /^#([a-zA-Z0-9_-]+)/.exec(rest);
      if (!m || el.id !== m[1]) return false;
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith('.')) {
      const m = /^\.([a-zA-Z0-9_-]+)/.exec(rest);
      if (!m || !el.className.split(/\s+/).includes(m[1])) return false;
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith('[')) {
      const m = /^\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]/.exec(rest);
      if (!m) return false;
      const attr = el.getAttribute(m[1]);
      if (m[2] !== undefined ? attr !== m[2] : attr === null) return false;
      rest = rest.slice(m[0].length);
    } else {
      return false;
    }
  }
  return true;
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
    return new MockElement(tag, this);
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

  getElementById(id: string): MockElement | null {
    return this.body.querySelector(`#${id}`);
  }
}

class MockIFrameElement extends MockElement {}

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
  readonly location: {
    origin: string;
    pathname: string;
    search: string;
    hash: string;
    href: string;
  };
  readonly history: {
    pushState: (_data: unknown, _unused: string, url?: string) => void;
    replaceState: (_data: unknown, _unused: string, url?: string) => void;
    back: () => void;
    forward: () => void;
  };
  private readonly stack: string[] = [];
  private stackIndex = 0;
  private readonly listeners = new Map<string, MockListenerEntry[]>();

  constructor(initialUrl: string) {
    this.document = new MockDocument(this);
    const parsed = new URL(initialUrl, this.origin);
    this.location = {
      origin: this.origin,
      pathname: parsed.pathname,
      search: parsed.search,
      hash: parsed.hash,
      href: parsed.href,
    };
    this.stack.push(`${parsed.pathname}${parsed.search}${parsed.hash}`);

    const applyUrl = (rawUrl: string) => {
      const next = new URL(rawUrl, this.origin);
      this.location.pathname = next.pathname;
      this.location.search = next.search;
      this.location.hash = next.hash;
      this.location.href = next.href;
    };

    this.history = {
      pushState: (_data, _unused, url) => {
        if (!url) return;
        applyUrl(url);
        this.stack.splice(this.stackIndex + 1);
        this.stack.push(
          `${this.location.pathname}${this.location.search}${this.location.hash}`,
        );
        this.stackIndex = this.stack.length - 1;
      },
      replaceState: (_data, _unused, url) => {
        if (!url) return;
        applyUrl(url);
        this.stack[this.stackIndex] =
          `${this.location.pathname}${this.location.search}${this.location.hash}`;
      },
      back: () => {
        if (this.stackIndex <= 0) return;
        const prevHash = this.location.hash;
        this.stackIndex -= 1;
        applyUrl(this.stack[this.stackIndex]);
        this.dispatchEvent(new MockEvent('popstate'));
        if (this.location.hash !== prevHash) {
          this.dispatchEvent(new MockEvent('hashchange'));
        }
      },
      forward: () => {
        if (this.stackIndex >= this.stack.length - 1) return;
        const prevHash = this.location.hash;
        this.stackIndex += 1;
        applyUrl(this.stack[this.stackIndex]);
        this.dispatchEvent(new MockEvent('popstate'));
        if (this.location.hash !== prevHash) {
          this.dispatchEvent(new MockEvent('hashchange'));
        }
      },
    };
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
    this.invokeListeners(event, true);
    this.invokeListeners(event, false);
    return !event.defaultPrevented;
  }

  matchMedia(): { matches: boolean } {
    return { matches: true };
  }

  requestAnimationFrame(cb: () => void): number {
    cb();
    return 1;
  }

  cancelAnimationFrame(): void {}
}

async function createTestBrowserEnv(initialUrl: string) {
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
    Event: (globalThis as Record<string, unknown>).Event,
    fetch: globalThis.fetch,
    IS_REACT_ACT_ENVIRONMENT: (globalThis as Record<string, unknown>)
      .IS_REACT_ACT_ENVIRONMENT,
  };

  const win = new MockWindow(initialUrl);
  const container = win.document.createElement('div');
  win.document.body.appendChild(container);

  Object.assign(globalThis, {
    window: win,
    document: win.document,
    location: win.location,
    Node: MockNode,
    Element: MockElement,
    HTMLElement: MockElement,
    HTMLInputElement: MockElement,
    HTMLButtonElement: MockElement,
    Event: MockEvent,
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
    click: async (el: MockElement) => {
      await act(async () => {
        el.dispatchEvent(
          new MockEvent('click', {
            bubbles: true,
            cancelable: true,
            button: 0,
          }),
        );
      });
    },
    setInputValue: async (el: MockElement, value: string) => {
      await act(async () => {
        const descriptor = Object.getOwnPropertyDescriptor(
          MockElement.prototype,
          'value',
        );
        descriptor?.set?.call(el, value);
        el.dispatchEvent(
          new MockEvent('input', { bubbles: true, cancelable: true }),
        );
      });
    },
    cleanup: async () => {
      await act(async () => {
        root.unmount();
      });
      clearSourceWorkspaceCaches();
      for (const [key, val] of Object.entries(prevGlobals)) {
        if (val === undefined) {
          delete (globalThis as Record<string, unknown>)[key];
        } else {
          (globalThis as Record<string, unknown>)[key] = val;
        }
      }
    },
  };
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const sampleReports = [
  {
    id: 'report-a',
    title: 'Report Alpha',
    group: 'Group One',
  },
  {
    id: 'report-b',
    title: 'Report Beta',
    group: 'Group One',
  },
] as const;

const entryHashA = 'a'.repeat(64);
const manifestA = [{ moduleId: 'report_a', sha256: entryHashA }];
const defReportA = CalculationDefinitionSchema.parse({
  version: '1',
  function: 'report_a',
  fingerprint: '1'.repeat(64),
  entryModuleId: 'report_a',
  entrySourceHash: entryHashA,
  sourceManifest: manifestA,
  sourceClosureHash: sourceClosureHash(manifestA),
  inputs: [
    {
      name: 'depth',
      description: 'Section depth',
      glyph: 'h',
      unit: 'mm',
      numericType: 'float',
      default: 450,
      bounds: { gt: 0, le: 2000 },
    },
  ],
  outputs: [
    {
      name: 'result_a',
      numericType: 'float',
      description: 'Output A',
      glyph: 'R_a',
      unit: 'kN',
    },
  ],
});

const entryHashB = 'b'.repeat(64);
const manifestB = [{ moduleId: 'report_b', sha256: entryHashB }];
const defReportB = CalculationDefinitionSchema.parse({
  version: '1',
  function: 'report_b',
  fingerprint: '2'.repeat(64),
  entryModuleId: 'report_b',
  entrySourceHash: entryHashB,
  sourceManifest: manifestB,
  sourceClosureHash: sourceClosureHash(manifestB),
  inputs: [
    {
      name: 'span',
      description: 'Member span',
      glyph: 'L',
      unit: 'm',
      numericType: 'float',
      default: 6,
      bounds: { gt: 0, le: 50 },
    },
  ],
  outputs: [
    {
      name: 'result_b',
      numericType: 'float',
      description: 'Output B',
      glyph: 'R_b',
      unit: 'kNm',
    },
  ],
});

function makeRunPayload(reportId: string, runIndex: number) {
  const suffix = String(runIndex).padStart(12, '0');
  const id = `00000000-0000-4000-8000-${suffix}`;
  return {
    id,
    outputs: { [reportId === 'report-a' ? 'result_a' : 'result_b']: runIndex },
    checks: {
      sourceToDocumentConsistency: { status: 'passed' },
      rendering: { status: 'not_applicable' },
    },
    html: `/api/reports/${reportId}/runs/${id}/report.html`,
    evidence: `/api/reports/${reportId}/runs/${id}/evidence.json`,
  };
}

const testPathCodec: PathWorkspaceRouterCodec = {
  parse: (url): WorkspaceLocation => {
    const reportId = url.pathname.startsWith('/reports/')
      ? decodeURIComponent(url.pathname.slice('/reports/'.length))
      : undefined;
    const inputs: Record<string, string> = {};
    const trimmed = url.search.replace(/^\?/, '').trim();
    if (trimmed) {
      for (const [k, v] of new URLSearchParams(trimmed).entries()) {
        inputs[k] = v;
      }
    }
    const anchor =
      url.hash.length > 1 ? decodeURIComponent(url.hash.slice(1)) : undefined;
    return {
      kind: 'report',
      ...(reportId ? { reportId } : {}),
      ...(Object.keys(inputs).length > 0 ? { inputs } : {}),
      ...(anchor ? { anchor } : {}),
    };
  },
  format: (loc) => {
    if (loc.kind === 'surface') return loc.path ?? '/';
    const base = loc.reportId
      ? `/reports/${encodeURIComponent(loc.reportId)}`
      : '/';
    const params = new URLSearchParams();
    if (loc.inputs) {
      for (const key of Object.keys(loc.inputs).sort()) {
        params.set(key, loc.inputs[key]);
      }
    }
    const qs = params.toString();
    const hash = loc.anchor ? `#${encodeURIComponent(loc.anchor)}` : '';
    return `${base}${qs ? `?${qs}` : ''}${hash}`;
  },
};

describe('CalculationApp workspace router runtime regressions (Blockers 1, 3, 4 & Polish 5)', () => {
  afterEach(() => {
    clearSourceWorkspaceCaches();
    previewSpyState.renders = [];
    previewSpyState.latest = undefined;
    previewSpyState.autoOutline = [];
  });

  test('Blocker 1: switching report A (with query params) -> report B (different query params, pending definition) fires zero spurious runs or warnings for A', async () => {
    const env = await createTestBrowserEnv('/reports/report-a?depth=300');
    const pendingDefB = createDeferred<Response>();
    const runCalls: { reportId: string; body: Record<string, unknown> }[] = [];
    let runCounter = 0;

    globalThis.fetch = (async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      const url = String(input);
      if (url === '/api/reports') return jsonResponse(sampleReports);
      if (url === '/api/reports/report-a/definition')
        return jsonResponse(defReportA);
      if (url === '/api/reports/report-b/definition')
        return pendingDefB.promise;
      if (url.endsWith('/runs')) {
        const reportId = url.includes('report-a') ? 'report-a' : 'report-b';
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<
          string,
          unknown
        >;
        runCalls.push({ reportId, body });
        runCounter += 1;
        return jsonResponse(makeRunPayload(reportId, runCounter));
      }
      throw new Error(`Unexpected fetch ${url}`);
    }) as typeof fetch;

    let routerRef: ReturnType<typeof useSourcePathWorkspaceRouter> | undefined;
    function Harness() {
      const router = useSourcePathWorkspaceRouter(testPathCodec);
      routerRef = router;
      return createElement(SourceCalculationApp, {
        router,
        navigation: 'sidebar',
        liveReload: false,
      });
    }

    try {
      await env.render(createElement(Harness));
      await env.flush();

      expect(runCalls).toEqual([
        { reportId: 'report-a', body: { inputs: { depth: 300 } } },
      ]);
      expect(
        env.container.querySelector('[data-slot="url-param-warning"]'),
      ).toBeNull();

      // Switch directly to Report B with Report B's query params while defB is still pending
      await act(async () => {
        routerRef?.navigate({
          kind: 'report',
          reportId: 'report-b',
          inputs: { span: '8' },
        });
      });
      await env.flush();

      // Must NOT validate span=8 against Report A or fire a spurious run for Report A
      expect(runCalls).toHaveLength(1);
      expect(
        env.container.querySelector('[data-slot="url-param-warning"]'),
      ).toBeNull();

      // Once Report B's definition resolves, Report B runs cleanly with span=8
      await act(async () => {
        pendingDefB.resolve(jsonResponse(defReportB));
        await Promise.resolve();
      });
      await env.flush();

      expect(runCalls).toEqual([
        { reportId: 'report-a', body: { inputs: { depth: 300 } } },
        { reportId: 'report-b', body: { inputs: { span: 8 } } },
      ]);
      expect(previewSpyState.latest?.htmlUrl).toContain('/report-b/runs/');
      expect(
        env.container.querySelector('[data-slot="url-param-warning"]'),
      ).toBeNull();
    } finally {
      await env.cleanup();
    }
  });

  test('Blocker 3 (path router): Browser Back from Report B to root / restores default Report A with zero spurious runs', async () => {
    const env = await createTestBrowserEnv('/');
    const runCalls: string[] = [];
    let runCounter = 0;

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/reports') return jsonResponse(sampleReports);
      if (url === '/api/reports/report-a/definition')
        return jsonResponse(defReportA);
      if (url === '/api/reports/report-b/definition')
        return jsonResponse(defReportB);
      if (url.endsWith('/runs')) {
        const reportId = url.includes('report-a') ? 'report-a' : 'report-b';
        runCalls.push(reportId);
        runCounter += 1;
        return jsonResponse(makeRunPayload(reportId, runCounter));
      }
      throw new Error(`Unexpected fetch ${url}`);
    }) as typeof fetch;

    function Harness() {
      const router = useSourcePathWorkspaceRouter(testPathCodec);
      return createElement(SourceCalculationApp, {
        router,
        navigation: 'sidebar',
        liveReload: false,
      });
    }

    try {
      await env.render(createElement(Harness));
      await env.flush();

      expect(
        env.container.querySelector('.cso-workspace-title')?.textContent,
      ).toContain('Report Alpha');
      expect(runCalls).toEqual(['report-a']);

      // Click Report Beta link in sidebar
      const betaLink = env.container.querySelector(
        'a[href="/reports/report-b"]',
      );
      if (!betaLink) throw new Error('Expected betaLink');
      await env.click(betaLink);
      await env.flush();

      expect(env.window.location.pathname).toBe('/reports/report-b');
      expect(
        env.container.querySelector('.cso-workspace-title')?.textContent,
      ).toContain('Report Beta');
      expect(runCalls).toEqual(['report-a', 'report-b']);

      // Browser Back to / must restore default Report Alpha
      await act(async () => {
        env.window.history.back();
      });
      await env.flush();

      expect(env.window.location.pathname).toBe('/');
      expect(
        env.container.querySelector('.cso-workspace-title')?.textContent,
      ).toContain('Report Alpha');
      // Restored from in-memory client LRU cache with zero repeat /runs fetch
      expect(runCalls).toEqual(['report-a', 'report-b']);
      expect(previewSpyState.latest?.htmlUrl).toContain('/report-a/runs/');
    } finally {
      await env.cleanup();
    }
  });

  test('Blocker 3 (imperative reportRequest): imperative reportRequest without external router stays unaffected on /', async () => {
    const env = await createTestBrowserEnv('/');
    const runCalls: { reportId: string; body: Record<string, unknown> }[] = [];
    let runCounter = 0;

    globalThis.fetch = (async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      const url = String(input);
      if (url === '/api/reports') return jsonResponse(sampleReports);
      if (url === '/api/reports/report-a/definition')
        return jsonResponse(defReportA);
      if (url === '/api/reports/report-b/definition')
        return jsonResponse(defReportB);
      if (url.endsWith('/runs')) {
        const reportId = url.includes('report-a') ? 'report-a' : 'report-b';
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<
          string,
          unknown
        >;
        runCalls.push({ reportId, body });
        runCounter += 1;
        return jsonResponse(makeRunPayload(reportId, runCounter));
      }
      throw new Error(`Unexpected fetch ${url}`);
    }) as typeof fetch;

    try {
      await env.render(
        createElement(SourceCalculationApp, {
          navigation: 'sidebar',
          liveReload: false,
        }),
      );
      await env.flush();
      expect(
        env.container.querySelector('.cso-workspace-title')?.textContent,
      ).toContain('Report Alpha');

      await env.render(
        createElement(SourceCalculationApp, {
          navigation: 'sidebar',
          liveReload: false,
          reportRequest: {
            reportId: 'report-b',
            inputs: { span: 12 },
            nonce: 1,
          },
        }),
      );
      await env.flush();

      expect(
        env.container.querySelector('.cso-workspace-title')?.textContent,
      ).toContain('Report Beta');
      expect(runCalls).toEqual([
        { reportId: 'report-a', body: { inputs: { depth: 450 } } },
        { reportId: 'report-b', body: { inputs: { span: 12 } } },
      ]);
    } finally {
      await env.cleanup();
    }
  });

  test('Blocker 3 (default zero-config hash router): Browser Back from #report-b to / restores default Report A', async () => {
    const env = await createTestBrowserEnv('/');
    const runCalls: string[] = [];
    let runCounter = 0;

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/reports') return jsonResponse(sampleReports);
      if (url === '/api/reports/report-a/definition')
        return jsonResponse(defReportA);
      if (url === '/api/reports/report-b/definition')
        return jsonResponse(defReportB);
      if (url.endsWith('/runs')) {
        const reportId = url.includes('report-a') ? 'report-a' : 'report-b';
        runCalls.push(reportId);
        runCounter += 1;
        return jsonResponse(makeRunPayload(reportId, runCounter));
      }
      throw new Error(`Unexpected fetch ${url}`);
    }) as typeof fetch;

    try {
      await env.render(
        createElement(SourceCalculationApp, {
          navigation: 'sidebar',
          liveReload: false,
        }),
      );
      await env.flush();

      expect(
        env.container.querySelector('.cso-workspace-title')?.textContent,
      ).toContain('Report Alpha');
      expect(runCalls).toEqual(['report-a']);

      const betaLink = env.container.querySelector('a[href="#report-b"]');
      if (!betaLink) throw new Error('Expected betaLink');
      await env.click(betaLink);
      await env.flush();

      expect(env.window.location.hash).toBe('#report-b');
      expect(
        env.container.querySelector('.cso-workspace-title')?.textContent,
      ).toContain('Report Beta');
      expect(runCalls).toEqual(['report-a', 'report-b']);

      await act(async () => {
        env.window.history.back();
      });
      await env.flush();

      expect(env.window.location.hash).toBe('');
      expect(
        env.container.querySelector('.cso-workspace-title')?.textContent,
      ).toContain('Report Alpha');
      // Restored from in-memory client LRU cache with zero repeat /runs fetch
      expect(runCalls).toEqual(['report-a', 'report-b']);
      expect(previewSpyState.latest?.htmlUrl).toContain('/report-a/runs/');
    } finally {
      await env.cleanup();
    }
  });

  test('Blocker 4: outline scrollTarget clears on anchor removal and does not leak across non-sidebar report navigation', async () => {
    const env = await createTestBrowserEnv('/reports/report-a');
    let runCounter = 0;
    previewSpyState.autoOutline = [
      {
        id: 'cso-key-results',
        kind: 'key-results',
        title: 'Key results',
        depth: 0,
      },
      {
        id: 'cso-section-2',
        kind: 'section',
        number: '2',
        title: 'Checks',
        depth: 0,
      },
    ];

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/reports') return jsonResponse(sampleReports);
      if (url === '/api/reports/report-a/definition')
        return jsonResponse(defReportA);
      if (url === '/api/reports/report-b/definition')
        return jsonResponse(defReportB);
      if (url.endsWith('/runs')) {
        const reportId = url.includes('report-a') ? 'report-a' : 'report-b';
        runCounter += 1;
        return jsonResponse(makeRunPayload(reportId, runCounter));
      }
      throw new Error(`Unexpected fetch ${url}`);
    }) as typeof fetch;

    let routerRef: ReturnType<typeof useSourcePathWorkspaceRouter> | undefined;
    function Harness() {
      const router = useSourcePathWorkspaceRouter(testPathCodec);
      routerRef = router;
      return createElement(SourceCalculationApp, {
        router,
        navigation: 'sidebar',
        liveReload: false,
      });
    }

    try {
      await env.render(createElement(Harness));
      await env.flush();

      const anchorLink = env.container.querySelector(
        'a[href="/reports/report-a#cso-section-2"]',
      );
      if (!anchorLink) throw new Error('Expected anchorLink');
      await env.click(anchorLink);
      await env.flush();

      expect(env.window.location.hash).toBe('#cso-section-2');
      expect(previewSpyState.latest?.scrollTarget?.id).toBe('cso-section-2');

      // Browser Back removes #cso-section-2 -> scrollTarget must clear to undefined
      await act(async () => {
        env.window.history.back();
      });
      await env.flush();
      expect(env.window.location.hash).toBe('');
      expect(previewSpyState.latest?.scrollTarget).toBeUndefined();

      // Jump to #cso-section-2 again, then navigate non-sidebar to Report B (no anchor)
      await env.click(anchorLink);
      await env.flush();
      expect(previewSpyState.latest?.scrollTarget?.id).toBe('cso-section-2');

      await act(async () => {
        routerRef?.navigate({ kind: 'report', reportId: 'report-b' });
      });
      await env.flush();

      expect(env.window.location.pathname).toBe('/reports/report-b');
      expect(env.window.location.hash).toBe('');
      expect(previewSpyState.latest?.htmlUrl).toContain('/report-b/runs/');
      expect(previewSpyState.latest?.scrollTarget).toBeUndefined();
    } finally {
      await env.cleanup();
    }
  });

  test('Polish 5: Clean URL removes invalid params while keeping committed valid URL params and never flushing uncommitted draft form edits', async () => {
    const env = await createTestBrowserEnv(
      '/reports/report-a?basis=alt&depth=300&bogus=42',
    );
    const runCalls: { inputs: Record<string, unknown> }[] = [];
    let runCounter = 0;

    globalThis.fetch = (async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      const url = String(input);
      if (url === '/api/reports') return jsonResponse(sampleReports);
      if (url === '/api/reports/report-a/definition')
        return jsonResponse(defReportA);
      if (url.endsWith('/runs')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          inputs: Record<string, unknown>;
        };
        runCalls.push(body);
        runCounter += 1;
        return jsonResponse(makeRunPayload('report-a', runCounter));
      }
      throw new Error(`Unexpected fetch ${url}`);
    }) as typeof fetch;

    function Harness() {
      const router = useSourcePathWorkspaceRouter(testPathCodec);
      return createElement(SourceCalculationApp, {
        router,
        reservedQueryParams: ['basis'],
        navigation: 'sidebar',
        liveReload: false,
      });
    }

    try {
      await env.render(createElement(Harness));
      await env.flush();

      expect(runCalls).toEqual([{ inputs: { depth: 300 } }]);
      const banner = env.container.querySelector(
        '[data-slot="url-param-warning"]',
      );
      expect(banner).not.toBeNull();
      expect(banner?.textContent).toContain('bogus');
      expect(banner?.textContent).not.toContain('basis');

      // Open Inputs drawer and enter an uncommitted draft edit (depth = 999) without clicking Calculate
      const inputsButton = env.container
        .querySelectorAll('button')
        .find((btn) => btn.textContent.trim() === 'Inputs');
      if (!inputsButton) throw new Error('Expected Inputs button');
      await env.click(inputsButton);
      await env.flush();

      const depthInput = env.container.querySelector('#input-depth');
      if (!depthInput) throw new Error('Expected #input-depth');
      expect(depthInput.value).toBe('300.0');
      await env.setInputValue(depthInput, '999');
      await env.flush();
      expect(env.container.querySelector('#input-depth')?.value).toBe('999');
      expect(env.container.querySelector('#status')?.textContent).toContain(
        'Inputs changed',
      );

      // Click "Clean URL" on the warning banner
      const cleanUrlButton = env.container
        .querySelectorAll('button')
        .find((btn) => btn.textContent.trim() === 'Clean URL');
      if (!cleanUrlButton) throw new Error('Expected Clean URL button');
      await env.click(cleanUrlButton);
      await env.flush();

      // Invalid param stripped, committed valid URL param + reserved param preserved with ADR-0005 float spelling, draft 999 NOT flushed!
      expect(env.window.location.search).toBe('?basis=alt&depth=300.0');
      expect(
        env.container.querySelector('[data-slot="url-param-warning"]'),
      ).toBeNull();
      // Uncommitted draft form edit remains intact and no run was triggered for 999
      expect(env.container.querySelector('#input-depth')?.value).toBe('999');
      expect(runCalls).toEqual([{ inputs: { depth: 300 } }]);
    } finally {
      await env.cleanup();
    }
  });

  test('controlled onSelectReport without external router switches reports cleanly from initialReportId on / and from /#report-a', async () => {
    // Case 1: initialReportId="report-a" + onSelectReport at /
    const envRoot = await createTestBrowserEnv('/');
    const rootSelected: string[] = [];
    const rootRunCalls: string[] = [];
    let runCounter = 0;

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/reports') return jsonResponse(sampleReports);
      if (url === '/api/reports/report-a/definition')
        return jsonResponse(defReportA);
      if (url === '/api/reports/report-b/definition')
        return jsonResponse(defReportB);
      if (url.endsWith('/runs')) {
        const reportId = url.includes('report-a') ? 'report-a' : 'report-b';
        rootRunCalls.push(reportId);
        runCounter += 1;
        return jsonResponse(makeRunPayload(reportId, runCounter));
      }
      throw new Error(`Unexpected fetch ${url}`);
    }) as typeof fetch;

    try {
      await envRoot.render(
        createElement(SourceCalculationApp, {
          initialReportId: 'report-a',
          onSelectReport: (report) => {
            rootSelected.push(report.id);
          },
          navigation: 'sidebar',
          liveReload: false,
        }),
      );
      await envRoot.flush();

      expect(
        envRoot.container.querySelector('.cso-workspace-title')?.textContent,
      ).toContain('Report Alpha');
      expect(rootRunCalls).toEqual(['report-a']);

      const betaLink = envRoot.container.querySelector('a[href="#report-b"]');
      if (!betaLink) throw new Error('Expected betaLink');
      await envRoot.click(betaLink);
      await envRoot.flush();

      expect(rootSelected).toEqual(['report-b']);
      expect(
        envRoot.container.querySelector('.cso-workspace-title')?.textContent,
      ).toContain('Report Beta');
      expect(rootRunCalls).toEqual(['report-a', 'report-b']);
    } finally {
      await envRoot.cleanup();
    }

    // Case 2: onSelectReport at /#report-a
    const envHash = await createTestBrowserEnv('/#report-a');
    const hashSelected: string[] = [];
    const hashRunCalls: string[] = [];

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/reports') return jsonResponse(sampleReports);
      if (url === '/api/reports/report-a/definition')
        return jsonResponse(defReportA);
      if (url === '/api/reports/report-b/definition')
        return jsonResponse(defReportB);
      if (url.endsWith('/runs')) {
        const reportId = url.includes('report-a') ? 'report-a' : 'report-b';
        hashRunCalls.push(reportId);
        runCounter += 1;
        return jsonResponse(makeRunPayload(reportId, runCounter));
      }
      throw new Error(`Unexpected fetch ${url}`);
    }) as typeof fetch;

    try {
      await envHash.render(
        createElement(SourceCalculationApp, {
          onSelectReport: (report) => {
            hashSelected.push(report.id);
          },
          navigation: 'sidebar',
          liveReload: false,
        }),
      );
      await envHash.flush();

      expect(
        envHash.container.querySelector('.cso-workspace-title')?.textContent,
      ).toContain('Report Alpha');
      expect(hashRunCalls).toEqual(['report-a']);

      const betaLink = envHash.container.querySelector('a[href="#report-b"]');
      if (!betaLink) throw new Error('Expected betaLink');
      await envHash.click(betaLink);
      await envHash.flush();

      expect(hashSelected).toEqual(['report-b']);
      expect(
        envHash.container.querySelector('.cso-workspace-title')?.textContent,
      ).toContain('Report Beta');
      expect(hashRunCalls).toEqual(['report-a', 'report-b']);
    } finally {
      await envHash.cleanup();
    }
  });

  test('imperative reportRequest switches cleanly when initialReportId or URL matches another report and never leaks stale URL query params', async () => {
    let runCounter = 0;

    // Case 1: initialReportId="report-a" at / receiving reportRequest for report-b with span=12
    const envInitial = await createTestBrowserEnv('/');
    const initialRunCalls: {
      reportId: string;
      body: Record<string, unknown>;
    }[] = [];

    globalThis.fetch = (async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      const url = String(input);
      if (url === '/api/reports') return jsonResponse(sampleReports);
      if (url === '/api/reports/report-a/definition')
        return jsonResponse(defReportA);
      if (url === '/api/reports/report-b/definition')
        return jsonResponse(defReportB);
      if (url.endsWith('/runs')) {
        const reportId = url.includes('report-a') ? 'report-a' : 'report-b';
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<
          string,
          unknown
        >;
        initialRunCalls.push({ reportId, body });
        runCounter += 1;
        return jsonResponse(makeRunPayload(reportId, runCounter));
      }
      throw new Error(`Unexpected fetch ${url}`);
    }) as typeof fetch;

    try {
      await envInitial.render(
        createElement(SourceCalculationApp, {
          initialReportId: 'report-a',
          navigation: 'sidebar',
          liveReload: false,
        }),
      );
      await envInitial.flush();

      expect(
        envInitial.container.querySelector('.cso-workspace-title')?.textContent,
      ).toContain('Report Alpha');

      await envInitial.render(
        createElement(SourceCalculationApp, {
          initialReportId: 'report-a',
          navigation: 'sidebar',
          liveReload: false,
          reportRequest: {
            reportId: 'report-b',
            inputs: { span: 12 },
            nonce: 1,
          },
        }),
      );
      await envInitial.flush();

      expect(
        envInitial.container.querySelector('.cso-workspace-title')?.textContent,
      ).toContain('Report Beta');
      expect(initialRunCalls).toEqual([
        { reportId: 'report-a', body: { inputs: { depth: 450 } } },
        { reportId: 'report-b', body: { inputs: { span: 12 } } },
      ]);
    } finally {
      await envInitial.cleanup();
    }

    // Case 2: /#report-a receiving reportRequest for report-b (no inputs)
    const envHash = await createTestBrowserEnv('/#report-a');
    const hashRunCalls: {
      reportId: string;
      body: Record<string, unknown>;
    }[] = [];

    globalThis.fetch = (async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      const url = String(input);
      if (url === '/api/reports') return jsonResponse(sampleReports);
      if (url === '/api/reports/report-a/definition')
        return jsonResponse(defReportA);
      if (url === '/api/reports/report-b/definition')
        return jsonResponse(defReportB);
      if (url.endsWith('/runs')) {
        const reportId = url.includes('report-a') ? 'report-a' : 'report-b';
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<
          string,
          unknown
        >;
        hashRunCalls.push({ reportId, body });
        runCounter += 1;
        return jsonResponse(makeRunPayload(reportId, runCounter));
      }
      throw new Error(`Unexpected fetch ${url}`);
    }) as typeof fetch;

    try {
      await envHash.render(
        createElement(SourceCalculationApp, {
          navigation: 'sidebar',
          liveReload: false,
        }),
      );
      await envHash.flush();

      expect(
        envHash.container.querySelector('.cso-workspace-title')?.textContent,
      ).toContain('Report Alpha');

      await envHash.render(
        createElement(SourceCalculationApp, {
          navigation: 'sidebar',
          liveReload: false,
          reportRequest: {
            reportId: 'report-b',
            nonce: 1,
          },
        }),
      );
      await envHash.flush();

      expect(
        envHash.container.querySelector('.cso-workspace-title')?.textContent,
      ).toContain('Report Beta');
      expect(hashRunCalls).toEqual([
        { reportId: 'report-a', body: { inputs: { depth: 450 } } },
        { reportId: 'report-b', body: { inputs: { span: 6 } } },
      ]);
    } finally {
      await envHash.cleanup();
    }

    // Case 3: external path router at /reports/report-a?depth=300 receiving reportRequest for report-b (no inputs)
    const envPath = await createTestBrowserEnv('/reports/report-a?depth=300');
    const pathRunCalls: {
      reportId: string;
      body: Record<string, unknown>;
    }[] = [];

    globalThis.fetch = (async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      const url = String(input);
      if (url === '/api/reports') return jsonResponse(sampleReports);
      if (url === '/api/reports/report-a/definition')
        return jsonResponse(defReportA);
      if (url === '/api/reports/report-b/definition')
        return jsonResponse(defReportB);
      if (url.endsWith('/runs')) {
        const reportId = url.includes('report-a') ? 'report-a' : 'report-b';
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<
          string,
          unknown
        >;
        pathRunCalls.push({ reportId, body });
        runCounter += 1;
        return jsonResponse(makeRunPayload(reportId, runCounter));
      }
      throw new Error(`Unexpected fetch ${url}`);
    }) as typeof fetch;

    function PathHarness({
      reportRequest,
    }: {
      readonly reportRequest?: {
        readonly reportId: string;
        readonly inputs?: Readonly<Record<string, number>>;
        readonly nonce: number;
      };
    }) {
      const router = useSourcePathWorkspaceRouter(testPathCodec);
      return createElement(SourceCalculationApp, {
        router,
        navigation: 'sidebar',
        liveReload: false,
        reportRequest,
      });
    }

    try {
      await envPath.render(createElement(PathHarness));
      await envPath.flush();

      expect(
        envPath.container.querySelector('.cso-workspace-title')?.textContent,
      ).toContain('Report Alpha');
      expect(pathRunCalls).toEqual([
        { reportId: 'report-a', body: { inputs: { depth: 300 } } },
      ]);

      await envPath.render(
        createElement(PathHarness, {
          reportRequest: { reportId: 'report-b', nonce: 1 },
        }),
      );
      await envPath.flush();

      expect(
        envPath.container.querySelector('.cso-workspace-title')?.textContent,
      ).toContain('Report Beta');
      expect(
        envPath.container.querySelector('[data-slot="url-param-warning"]'),
      ).toBeNull();
      expect(pathRunCalls).toEqual([
        { reportId: 'report-a', body: { inputs: { depth: 300 } } },
        { reportId: 'report-b', body: { inputs: { span: 6 } } },
      ]);

      // Clicking report-a in the sidebar afterward returns cleanly to report-a
      const alphaLink = envPath.container.querySelector(
        'a[href="/reports/report-a"]',
      );
      if (!alphaLink) throw new Error('Expected alphaLink');
      await envPath.click(alphaLink);
      await envPath.flush();

      expect(envPath.window.location.pathname).toBe('/reports/report-a');
      expect(envPath.window.location.search).toBe('');
      expect(
        envPath.container.querySelector('.cso-workspace-title')?.textContent,
      ).toContain('Report Alpha');
      expect(pathRunCalls).toEqual([
        { reportId: 'report-a', body: { inputs: { depth: 300 } } },
        { reportId: 'report-b', body: { inputs: { span: 6 } } },
        { reportId: 'report-a', body: { inputs: { depth: 450 } } },
      ]);

      // Even when URL is already /reports/report-a (navigate URL no-op), imperative switch -> sidebar click back works cleanly
      await envPath.render(
        createElement(PathHarness, {
          reportRequest: { reportId: 'report-b', nonce: 2 },
        }),
      );
      await envPath.flush();
      expect(
        envPath.container.querySelector('.cso-workspace-title')?.textContent,
      ).toContain('Report Beta');

      const alphaLinkAgain = envPath.container.querySelector(
        'a[href="/reports/report-a"]',
      );
      if (!alphaLinkAgain) throw new Error('Expected alphaLinkAgain');
      await envPath.click(alphaLinkAgain);
      await envPath.flush();

      expect(
        envPath.container.querySelector('.cso-workspace-title')?.textContent,
      ).toContain('Report Alpha');
      expect(previewSpyState.latest?.htmlUrl).toContain('/report-a/runs/');
      // Imperative switch back to report-b and sidebar click back to report-a hit client LRU cache (0 extra fetches)
      expect(pathRunCalls).toEqual([
        { reportId: 'report-a', body: { inputs: { depth: 300 } } },
        { reportId: 'report-b', body: { inputs: { span: 6 } } },
        { reportId: 'report-a', body: { inputs: { depth: 450 } } },
      ]);
    } finally {
      await envPath.cleanup();
    }
  });

  test('initialReportId takes precedence over /#report-a without external router while preserving subsequent hashchange and sidebar navigation', async () => {
    const env = await createTestBrowserEnv('/#report-a');
    const runCalls: string[] = [];
    let runCounter = 0;

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/reports') return jsonResponse(sampleReports);
      if (url === '/api/reports/report-a/definition')
        return jsonResponse(defReportA);
      if (url === '/api/reports/report-b/definition')
        return jsonResponse(defReportB);
      if (url.endsWith('/runs')) {
        const reportId = url.includes('report-a') ? 'report-a' : 'report-b';
        runCalls.push(reportId);
        runCounter += 1;
        return jsonResponse(makeRunPayload(reportId, runCounter));
      }
      throw new Error(`Unexpected fetch ${url}`);
    }) as typeof fetch;

    try {
      await env.render(
        createElement(SourceCalculationApp, {
          initialReportId: 'report-b',
          navigation: 'sidebar',
          liveReload: false,
        }),
      );
      await env.flush();

      expect(
        env.container.querySelector('.cso-workspace-title')?.textContent,
      ).toContain('Report Beta');
      expect(runCalls).toEqual(['report-b']);

      // Later hashchange navigation overrides initialReportId cleanly
      await act(async () => {
        env.window.location.hash = '#report-a';
        env.window.dispatchEvent(new MockEvent('hashchange'));
      });
      await env.flush();

      expect(
        env.container.querySelector('.cso-workspace-title')?.textContent,
      ).toContain('Report Alpha');
      expect(runCalls).toEqual(['report-b', 'report-a']);

      // Sidebar navigation continues to work cleanly
      const betaLink = env.container.querySelector('a[href="#report-b"]');
      if (!betaLink) throw new Error('Expected betaLink');
      await env.click(betaLink);
      await env.flush();

      expect(env.window.location.hash).toBe('#report-b');
      expect(
        env.container.querySelector('.cso-workspace-title')?.textContent,
      ).toContain('Report Beta');
      expect(previewSpyState.latest?.htmlUrl).toContain('/report-b/runs/');
      expect(runCalls).toEqual(['report-b', 'report-a']);

      const alphaLink = env.container.querySelector('a[href="#report-a"]');
      if (!alphaLink) throw new Error('Expected alphaLink');
      await env.click(alphaLink);
      await env.flush();

      expect(env.window.location.hash).toBe('#report-a');
      expect(
        env.container.querySelector('.cso-workspace-title')?.textContent,
      ).toContain('Report Alpha');
      expect(previewSpyState.latest?.htmlUrl).toContain('/report-a/runs/');
      expect(runCalls).toEqual(['report-b', 'report-a']);
    } finally {
      await env.cleanup();
    }
  });
});
