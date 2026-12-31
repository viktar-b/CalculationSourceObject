'use client';

import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { WorkspaceEmpty } from './CalculationWorkspace.tsx';
import {
  applyPageSearchHighlights,
  setActivePageSearchMatch,
} from './page-search.ts';
import {
  getCachedWorkspacePreviewHtml,
  getWorkspacePreviewCacheEpoch,
  setCachedWorkspacePreviewHtml,
} from './run-cache.ts';
import {
  extractSheetInvocations,
  extractSheetOutline,
  findOutlineTarget,
  type OutlinePosition,
  resolveActiveOutlineId,
  type SheetInvocationEntry,
  type SheetOutlineEntry,
} from './sheet-outline.ts';
import { cn } from './ui/cn.ts';

export interface ReportPreviewScrollTarget {
  readonly id: string;
  readonly nonce: number;
  readonly behavior?: ScrollBehavior;
}

export interface ReportPreviewProps {
  readonly htmlUrl?: string;
  readonly title?: string;
  readonly loading?: boolean;
  readonly onLoadingChange?: (loading: boolean) => void;
  readonly iframeRef?: RefObject<HTMLIFrameElement | null>;
  readonly searchQuery?: string;
  readonly activeMatchIndex?: number;
  readonly onSearchMatchCountChange?: (count: number) => void;
  readonly onOutlineChange?: (entries: readonly SheetOutlineEntry[]) => void;
  readonly onActiveOutlineIdChange?: (id: string | undefined) => void;
  readonly onAnchorSelect?: (id: string) => void;
  readonly scrollTarget?: ReportPreviewScrollTarget;
  readonly showFunctionLabels?: boolean;
  readonly activeInvocationId?: string;
  readonly activeInvocationModule?: string;
  readonly buildInvocationHref?: (
    invocation: SheetInvocationEntry,
  ) => string | undefined;
  readonly onInvocationsChange?: (
    invocations: readonly SheetInvocationEntry[],
  ) => void;
  readonly onSelectInvocation?: (invocationId: string) => void;
  readonly onOpenInvocation?: (invocationId: string) => void;
}

const searchHighlightStyles = `
  @media screen {
    mark[data-cso-search-hit] {
      background: #fef08a;
      color: inherit;
      border-radius: 2px;
      padding: 0 1px;
      box-shadow: 0 0 0 1px rgba(202, 138, 4, 0.35);
    }
    mark[data-cso-search-hit][data-cso-search-active="true"] {
      background: #fde047;
      box-shadow: 0 0 0 2px #ca8a04;
    }
    [data-cso-math-hit] {
      background: #fef08a;
      border-radius: 3px;
      outline: 1px solid rgba(202, 138, 4, 0.55);
      outline-offset: 1px;
    }
    [data-cso-math-hit][data-cso-search-active="true"] {
      background: #fde047;
      outline: 2px solid #ca8a04;
      outline-offset: 2px;
    }
    html[data-cso-functions-lens="off"] [data-formula-sheet] .cso-section-fn-bar {
      display: none !important;
    }
    html[data-cso-functions-lens="off"] [data-formula-sheet] .cso-section-heading[data-invocation-id] {
      margin-bottom: 2mm;
    }
    html[data-cso-preview="embedded"] [data-formula-sheet] .cso-section-fn-inspect {
      display: inline;
      cursor: pointer;
      transition: color 120ms ease;
    }
    html[data-cso-preview="embedded"] [data-formula-sheet] .cso-section-fn-inspect:hover {
      color: #1d4ed8;
      text-decoration: underline;
    }
    [data-formula-sheet] a.cso-section-fn {
      cursor: pointer;
      color: #334155;
      border-bottom: 1px dotted rgba(51, 65, 85, 0.35);
      transition: color 120ms ease, border-color 120ms ease;
    }
    [data-formula-sheet] a.cso-section-fn::after {
      content: " ↗";
      font-family: ui-sans-serif, system-ui, -apple-system, sans-serif;
      font-size: 9px;
      opacity: 0.65;
    }
    [data-formula-sheet] a.cso-section-fn:hover {
      color: #1d4ed8;
      border-bottom-color: rgba(29, 78, 216, 0.65);
    }
    [data-formula-sheet] a.cso-section-fn:hover::after,
    [data-formula-sheet] a.cso-section-fn:hover .cso-section-fn-index {
      color: #1d4ed8;
      opacity: 1;
    }
    [data-formula-sheet] .cso-section-heading[data-cso-peer-state="peer"],
    [data-formula-sheet] .cso-section-fn-bar[data-cso-peer-state="peer"] {
      background: rgba(29, 78, 216, 0.045);
      margin-left: -6px;
      margin-right: -6px;
      padding-left: 6px;
      padding-right: 6px;
      border-radius: 2px;
    }
    [data-formula-sheet] .cso-section-heading[data-cso-peer-state="focused"],
    [data-formula-sheet] .cso-section-fn-bar[data-cso-peer-state="focused"] {
      background: rgba(29, 78, 216, 0.09);
      margin-left: -6px;
      margin-right: -6px;
      padding-left: 6px;
      padding-right: 6px;
      border-radius: 2px;
    }
    [data-formula-sheet] .cso-section-fn-bar[data-cso-peer-state] .cso-section-fn,
    [data-formula-sheet] .cso-section-fn-bar[data-cso-peer-state] .cso-section-fn-index,
    [data-formula-sheet] .cso-section-fn-bar[data-cso-peer-state] .cso-section-fn-glyph {
      color: #1d4ed8;
    }
  }
`;

function findPreviewRoot(doc: Document): Element | null {
  return (
    doc.querySelector(
      '.cso-standalone-page, [data-formula-sheet-print-root]',
    ) ?? doc.body
  );
}

function measureFrameContentHeight(doc: Document): number | undefined {
  const root = findPreviewRoot(doc);
  if (!root) return undefined;
  const rectHeight = root.getBoundingClientRect().height;
  const scrollHeight = root.scrollHeight;
  const measured = Math.ceil(Math.max(rectHeight, scrollHeight));
  return measured > 0 ? measured : undefined;
}

function previewScrollContainer(
  iframe: HTMLIFrameElement,
): HTMLElement | undefined {
  const preview = iframe.closest('.cso-workspace-preview');
  if (!(preview instanceof HTMLElement)) return undefined;
  const overflowY = window.getComputedStyle(preview).overflowY;
  if (
    overflowY === 'auto' ||
    overflowY === 'scroll' ||
    preview.scrollHeight > preview.clientHeight + 1
  ) {
    return preview;
  }
  return undefined;
}

function scrollElementIntoPreview(
  iframe: HTMLIFrameElement,
  target: Element,
  align: 'center' | 'top',
  behavior: ScrollBehavior = 'smooth',
): void {
  const targetRect = target.getBoundingClientRect();
  const iframeRect = iframe.getBoundingClientRect();
  const preview = previewScrollContainer(iframe);
  if (preview) {
    const previewRect = preview.getBoundingClientRect();
    const elementOffset =
      preview.scrollTop + (iframeRect.top - previewRect.top) + targetRect.top;
    const nextTop =
      align === 'center'
        ? elementOffset - preview.clientHeight / 2 + targetRect.height / 2
        : elementOffset - 24;
    preview.scrollTo({ top: Math.max(0, nextTop), behavior });
    return;
  }
  const elementOffset = window.scrollY + iframeRect.top + targetRect.top;
  const nextTop =
    align === 'center'
      ? elementOffset - window.innerHeight / 2 + targetRect.height / 2
      : elementOffset - 88;
  window.scrollTo({ top: Math.max(0, nextTop), behavior });
}

function eventTargetElement(target: EventTarget | null): Element | null {
  if (!target || typeof target !== 'object') return null;
  if ('closest' in target && typeof target.closest === 'function') {
    return target as Element;
  }
  if ('parentElement' in target) {
    const parent = (target as { parentElement?: Element | null }).parentElement;
    if (parent && typeof parent.closest === 'function') {
      return parent;
    }
  }
  return null;
}

export function ReportPreview({
  htmlUrl,
  title,
  loading = false,
  onLoadingChange,
  iframeRef: externalIframeRef,
  searchQuery = '',
  activeMatchIndex = 0,
  onSearchMatchCountChange,
  onOutlineChange,
  onActiveOutlineIdChange,
  onAnchorSelect,
  scrollTarget,
  showFunctionLabels = true,
  activeInvocationId,
  activeInvocationModule,
  buildInvocationHref,
  onInvocationsChange,
  onSelectInvocation,
  onOpenInvocation,
}: ReportPreviewProps) {
  const [html, setHtml] = useState<string | undefined>(() =>
    htmlUrl ? getCachedWorkspacePreviewHtml(htmlUrl)?.html : undefined,
  );
  const [error, setError] = useState<string>();
  const [fetchingHtml, setFetchingHtml] = useState(false);
  const [frameLoadId, setFrameLoadId] = useState(0);
  const frameReady = frameLoadId > 0;
  const [frameHeight, setFrameHeight] = useState<number>();
  const renderedHtmlRef = useRef<string | undefined>(undefined);
  renderedHtmlRef.current = html;
  const internalIframeRef = useRef<HTMLIFrameElement>(null);
  const iframeRef = externalIframeRef ?? internalIframeRef;
  const matchesRef = useRef<Element[]>([]);
  const outlineRef = useRef<readonly SheetOutlineEntry[]>([]);
  const lastActiveOutlineIdRef = useRef<string | undefined>(undefined);
  const activeIndexRef = useRef(activeMatchIndex);
  activeIndexRef.current = activeMatchIndex;
  const onCountRef = useRef(onSearchMatchCountChange);
  onCountRef.current = onSearchMatchCountChange;
  const onOutlineRef = useRef(onOutlineChange);
  onOutlineRef.current = onOutlineChange;
  const onActiveOutlineRef = useRef(onActiveOutlineIdChange);
  onActiveOutlineRef.current = onActiveOutlineIdChange;
  const onAnchorSelectRef = useRef(onAnchorSelect);
  onAnchorSelectRef.current = onAnchorSelect;
  const onInvocationsRef = useRef(onInvocationsChange);
  onInvocationsRef.current = onInvocationsChange;
  const onSelectInvocationRef = useRef(onSelectInvocation);
  onSelectInvocationRef.current = onSelectInvocation;
  const onOpenInvocationRef = useRef(onOpenInvocation);
  onOpenInvocationRef.current = onOpenInvocation;
  const buildInvocationHrefRef = useRef(buildInvocationHref);
  buildInvocationHrefRef.current = buildInvocationHref;
  const invocationsRef = useRef<readonly SheetInvocationEntry[]>([]);
  const [hoveredModule, setHoveredModule] = useState<string | undefined>();
  const onLoadingChangeRef = useRef(onLoadingChange);
  onLoadingChangeRef.current = onLoadingChange;

  useEffect(() => {
    onLoadingChangeRef.current?.(fetchingHtml);
  }, [fetchingHtml]);

  useEffect(
    () => () => {
      onLoadingChangeRef.current?.(false);
    },
    [],
  );

  const publishActiveOutline = useCallback((id: string | undefined) => {
    if (lastActiveOutlineIdRef.current === id) return;
    lastActiveOutlineIdRef.current = id;
    onActiveOutlineRef.current?.(id);
  }, []);

  const syncScrollSpy = useCallback(() => {
    const iframe = iframeRef.current;
    const doc = iframe?.contentDocument;
    const entries = outlineRef.current;
    if (!iframe || !doc || entries.length === 0) {
      publishActiveOutline(undefined);
      return;
    }
    const iframeRect = iframe.getBoundingClientRect();
    const preview = previewScrollContainer(iframe);
    const viewportTop = preview ? preview.getBoundingClientRect().top : 0;
    const activationOffset = preview ? 72 : 132;
    const positions: OutlinePosition[] = [];
    for (const entry of entries) {
      const target = findOutlineTarget(doc, entry.id);
      if (!target) continue;
      const top =
        iframeRect.top - viewportTop + target.getBoundingClientRect().top;
      positions.push({ id: entry.id, top });
    }
    publishActiveOutline(resolveActiveOutlineId(positions, activationOffset));
  }, [publishActiveOutline]);

  const syncFrameHeight = useCallback(() => {
    const iframe = iframeRef.current;
    const doc = iframe?.contentDocument;
    if (!iframe || !doc) return;
    const measured = measureFrameContentHeight(doc);
    if (measured !== undefined) {
      iframe.style.height = `${measured}px`;
      iframe.style.aspectRatio = 'auto';
      setFrameHeight((previous) =>
        previous === measured ? previous : measured,
      );
    }
  }, [iframeRef]);

  useEffect(() => {
    if (!htmlUrl) {
      setFetchingHtml(false);
      setHtml(undefined);
      setError(undefined);
      setFrameLoadId(0);
      setFrameHeight(undefined);
      matchesRef.current = [];
      outlineRef.current = [];
      invocationsRef.current = [];
      setHoveredModule(undefined);
      onCountRef.current?.(0);
      onOutlineRef.current?.([]);
      onInvocationsRef.current?.([]);
      publishActiveOutline(undefined);
      return;
    }
    const cached = getCachedWorkspacePreviewHtml(htmlUrl);
    if (cached !== undefined) {
      setFetchingHtml(false);
      setError(undefined);
      if (renderedHtmlRef.current !== cached.html) {
        setFrameLoadId(0);
        setHoveredModule(undefined);
        matchesRef.current = [];
        onCountRef.current?.(0);
      }
      outlineRef.current = cached.outline;
      invocationsRef.current = cached.invocations ?? [];
      onOutlineRef.current?.(cached.outline);
      onInvocationsRef.current?.(cached.invocations ?? []);
      publishActiveOutline(cached.outline[0]?.id);
      setHtml(cached.html);
      return;
    }
    const controller = new AbortController();
    const cacheEpoch = getWorkspacePreviewCacheEpoch(htmlUrl);
    setFetchingHtml(true);
    setError(undefined);
    if (renderedHtmlRef.current === undefined) {
      setFrameLoadId(0);
      setFrameHeight(undefined);
      matchesRef.current = [];
      outlineRef.current = [];
      invocationsRef.current = [];
      setHoveredModule(undefined);
      onCountRef.current?.(0);
      onOutlineRef.current?.([]);
      onInvocationsRef.current?.([]);
      publishActiveOutline(undefined);
    }
    void (async () => {
      try {
        const response = await fetch(htmlUrl, { signal: controller.signal });
        if (!response.ok) {
          throw new Error(`Preview failed (${response.status})`);
        }
        const doc = new DOMParser().parseFromString(
          await response.text(),
          'text/html',
        );
        // Extract the outline before mounting the iframe so the workspace rail
        // is laid out on frame 1 with zero post-load horizontal shift (which
        // triggers stale 512px compositor tiles in Safari/WebKit).
        const extracted = extractSheetOutline(doc);
        const extractedInvocations = extractSheetInvocations(doc);
        doc.documentElement.setAttribute('data-cso-preview', 'embedded');
        doc.body?.setAttribute('data-cso-preview', 'embedded');
        const style = doc.createElement('style');
        style.textContent = searchHighlightStyles;
        doc.head.append(style);
        const preparedHtml = `<!doctype html>${doc.documentElement.outerHTML}`;
        if (controller.signal.aborted) return;
        if (getWorkspacePreviewCacheEpoch(htmlUrl) === cacheEpoch) {
          setCachedWorkspacePreviewHtml(htmlUrl, {
            html: preparedHtml,
            outline: extracted,
            invocations: extractedInvocations,
          });
        }
        if (renderedHtmlRef.current !== preparedHtml) {
          setFrameLoadId(0);
          setHoveredModule(undefined);
          matchesRef.current = [];
          onCountRef.current?.(0);
        }
        outlineRef.current = extracted;
        invocationsRef.current = extractedInvocations;
        onOutlineRef.current?.(extracted);
        onInvocationsRef.current?.(extractedInvocations);
        publishActiveOutline(extracted[0]?.id);
        setHtml(preparedHtml);
        setFetchingHtml(false);
      } catch (cause) {
        if (!controller.signal.aborted) {
          setFetchingHtml(false);
          setHtml(undefined);
          setFrameLoadId(0);
          setFrameHeight(undefined);
          matchesRef.current = [];
          outlineRef.current = [];
          onCountRef.current?.(0);
          onOutlineRef.current?.([]);
          onInvocationsRef.current?.([]);
          publishActiveOutline(undefined);
          setError(cause instanceof Error ? cause.message : 'Preview failed');
        }
      }
    })();
    return () => controller.abort();
  }, [htmlUrl, publishActiveOutline]);

  useEffect(() => {
    if (!frameReady) return;
    const iframe = iframeRef.current;
    const doc = iframe?.contentDocument;
    if (!iframe || !doc) return;

    syncFrameHeight();
    syncScrollSpy();
    const root = findPreviewRoot(doc);
    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            syncFrameHeight();
            syncScrollSpy();
          })
        : undefined;
    if (observer && root) observer.observe(root);
    if (observer) observer.observe(iframe);

    let rafId = 0;
    const scheduleSpy = () => {
      if (rafId !== 0) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        syncScrollSpy();
      });
    };
    const scrollTargetEl = previewScrollContainer(iframe) ?? window;
    scrollTargetEl.addEventListener('scroll', scheduleSpy, { passive: true });
    window.addEventListener('resize', scheduleSpy, { passive: true });

    const onAnchorClick = (event: MouseEvent) => {
      const origin = eventTargetElement(event.target);
      const openLink = origin?.closest('a[data-cso-invocation-open]') ?? null;
      if (openLink) {
        const invocationId = openLink.getAttribute('data-cso-invocation-open');
        const href = openLink.getAttribute('href');
        const isModified =
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey;
        if (isModified) {
          if (href) {
            event.preventDefault();
            window.open(href, '_blank', 'noopener,noreferrer');
          }
          return;
        }
        event.preventDefault();
        if (invocationId && onOpenInvocationRef.current) {
          onOpenInvocationRef.current(invocationId);
        } else if (href && typeof window !== 'undefined') {
          window.location.assign(href);
        } else if (invocationId) {
          onSelectInvocationRef.current?.(invocationId);
        }
        return;
      }
      const invocationTrigger =
        origin?.closest('[data-cso-invocation-trigger]') ?? null;
      if (invocationTrigger) {
        const invocationId = invocationTrigger.getAttribute(
          'data-cso-invocation-trigger',
        );
        if (invocationId) {
          event.preventDefault();
          onSelectInvocationRef.current?.(invocationId);
        }
        return;
      }
      const anchor = origin?.closest('a[href^="#"]') ?? null;
      if (!anchor) return;
      const rawHash = anchor.getAttribute('href')?.slice(1);
      if (!rawHash) return;
      let hashId = rawHash;
      try {
        hashId = decodeURIComponent(rawHash);
      } catch {
        // Keep raw fragment if percent-encoding is malformed.
      }
      const destination = findOutlineTarget(doc, hashId);
      if (!destination) return;
      event.preventDefault();
      syncFrameHeight();
      scrollElementIntoPreview(iframe, destination, 'top');
      onAnchorSelectRef.current?.(hashId);
    };
    const onMouseOver = (event: MouseEvent) => {
      const origin = eventTargetElement(event.target);
      const trigger = origin?.closest('[data-cso-invocation-module]') ?? null;
      const mod = trigger?.getAttribute('data-cso-invocation-module') || undefined;
      setHoveredModule(mod);
    };
    const onMouseLeave = () => {
      setHoveredModule(undefined);
    };
    doc.addEventListener('click', onAnchorClick, true);
    doc.addEventListener('mouseover', onMouseOver);
    doc.addEventListener('mouseleave', onMouseLeave);

    let active = true;
    const fonts = doc.fonts;
    if (fonts?.ready) {
      void fonts.ready.then(() => {
        if (active) {
          syncFrameHeight();
          syncScrollSpy();
        }
      });
    }
    return () => {
      active = false;
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
      scrollTargetEl.removeEventListener('scroll', scheduleSpy);
      window.removeEventListener('resize', scheduleSpy);
      doc.removeEventListener('click', onAnchorClick, true);
      doc.removeEventListener('mouseover', onMouseOver);
      doc.removeEventListener('mouseleave', onMouseLeave);
      observer?.disconnect();
    };
  }, [frameLoadId, frameReady, syncFrameHeight, syncScrollSpy]);

  useEffect(() => {
    if (!frameReady || !scrollTarget) return;
    const iframe = iframeRef.current;
    const doc = iframe?.contentDocument;
    if (!iframe || !doc) return;
    const target = findOutlineTarget(doc, scrollTarget.id);
    if (!target) return;

    syncFrameHeight();
    scrollElementIntoPreview(
      iframe,
      target,
      'top',
      scrollTarget.behavior ?? 'smooth',
    );
    if (outlineRef.current.some((entry) => entry.id === scrollTarget.id)) {
      publishActiveOutline(scrollTarget.id);
    }

    const fonts = doc.fonts;
    if (!fonts?.ready || fonts.status === 'loaded') {
      return;
    }

    let active = true;
    let userScrolledAway = false;
    const markUserScrolled = () => {
      userScrolledAway = true;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === 'PageUp' ||
        event.key === 'PageDown' ||
        event.key === 'ArrowUp' ||
        event.key === 'ArrowDown' ||
        event.key === 'Home' ||
        event.key === 'End' ||
        event.key === ' '
      ) {
        userScrolledAway = true;
      }
    };

    const scrollContainer = previewScrollContainer(iframe) ?? window;
    scrollContainer.addEventListener('wheel', markUserScrolled, {
      passive: true,
    });
    scrollContainer.addEventListener('touchstart', markUserScrolled, {
      passive: true,
    });
    scrollContainer.addEventListener('pointerdown', markUserScrolled, {
      passive: true,
    });
    window.addEventListener('keydown', onKeyDown);
    doc.addEventListener('wheel', markUserScrolled, { passive: true });
    doc.addEventListener('touchstart', markUserScrolled, { passive: true });
    doc.addEventListener('pointerdown', markUserScrolled, { passive: true });
    doc.addEventListener('keydown', onKeyDown);

    let rafId = 0;
    void fonts.ready.then(() => {
      if (!active || userScrolledAway) return;
      syncFrameHeight();
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        if (!active || userScrolledAway) return;
        const refreshed = findOutlineTarget(doc, scrollTarget.id);
        if (!refreshed) return;
        scrollElementIntoPreview(iframe, refreshed, 'top', 'auto');
        if (outlineRef.current.some((entry) => entry.id === scrollTarget.id)) {
          publishActiveOutline(scrollTarget.id);
        } else {
          syncScrollSpy();
        }
      });
    });

    return () => {
      active = false;
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
      scrollContainer.removeEventListener('wheel', markUserScrolled);
      scrollContainer.removeEventListener('touchstart', markUserScrolled);
      scrollContainer.removeEventListener('pointerdown', markUserScrolled);
      window.removeEventListener('keydown', onKeyDown);
      doc.removeEventListener('wheel', markUserScrolled);
      doc.removeEventListener('touchstart', markUserScrolled);
      doc.removeEventListener('pointerdown', markUserScrolled);
      doc.removeEventListener('keydown', onKeyDown);
    };
  }, [
    frameReady,
    iframeRef,
    publishActiveOutline,
    scrollTarget,
    syncFrameHeight,
    syncScrollSpy,
  ]);

  const highlightActive = useCallback((index: number) => {
    const iframe = iframeRef.current;
    const matches = matchesRef.current;
    setActivePageSearchMatch(matches, index, { scroll: false });
    if (!iframe || matches.length === 0) return;
    const clamped =
      ((index % matches.length) + matches.length) % matches.length;
    const target = matches[clamped];
    if (target) {
      scrollElementIntoPreview(iframe, target, 'center');
    }
  }, []);

  const runSearch = useCallback(
    (query: string) => {
      const doc = iframeRef.current?.contentDocument;
      if (!doc) {
        matchesRef.current = [];
        onCountRef.current?.(0);
        return;
      }
      const hits = applyPageSearchHighlights(doc, query);
      matchesRef.current = hits;
      onCountRef.current?.(hits.length);
      syncFrameHeight();
      if (hits.length > 0) {
        highlightActive(activeIndexRef.current);
      }
    },
    [highlightActive, syncFrameHeight],
  );

  useEffect(() => {
    if (!frameReady) return;
    const doc = iframeRef.current?.contentDocument;
    if (!doc) return;
    const resolver = buildInvocationHrefRef.current;
    const invocations = invocationsRef.current;
    if (!resolver || invocations.length === 0) return;
    const byId = new Map(invocations.map((inv) => [inv.id, inv]));
    const nodes = doc.querySelectorAll('[data-cso-invocation-link]');
    for (const node of nodes) {
      const invId = node.getAttribute('data-cso-invocation-link');
      if (!invId) continue;
      const inv = byId.get(invId);
      if (!inv) continue;
      const href = resolver(inv);
      if (!href) continue;
      if (node.tagName.toLowerCase() === 'a') {
        node.setAttribute('href', href);
        node.setAttribute('target', '_blank');
        node.setAttribute('rel', 'noopener noreferrer');
        continue;
      }
      const anchor = doc.createElement('a');
      anchor.className = node.className;
      anchor.setAttribute('href', href);
      anchor.setAttribute('target', '_blank');
      anchor.setAttribute('rel', 'noopener noreferrer');
      anchor.setAttribute('data-cso-invocation-open', inv.id);
      anchor.setAttribute('data-cso-invocation-link', inv.id);
      anchor.setAttribute('data-cso-invocation-module', inv.moduleId);
      anchor.setAttribute(
        'title',
        `Open ${inv.label} standalone with these inputs (${inv.moduleId})`,
      );
      while (node.firstChild) {
        anchor.appendChild(node.firstChild);
      }
      node.replaceWith(anchor);
    }
  }, [frameLoadId, frameReady, iframeRef, buildInvocationHref]);

  useEffect(() => {
    if (!frameReady) return;
    const doc = iframeRef.current?.contentDocument;
    if (!doc) return;
    doc.documentElement.setAttribute(
      'data-cso-functions-lens',
      showFunctionLabels ? 'on' : 'off',
    );
    syncFrameHeight();
  }, [frameLoadId, frameReady, iframeRef, showFunctionLabels, syncFrameHeight]);

  useEffect(() => {
    if (!frameReady) return;
    const doc = iframeRef.current?.contentDocument;
    if (!doc) return;
    const targetModule = hoveredModule ?? activeInvocationModule;
    const targets = doc.querySelectorAll(
      '.cso-section-heading[data-invocation-module], .cso-section-fn-bar[data-cso-invocation-module]',
    );
    for (const el of targets) {
      const mod =
        el.getAttribute('data-invocation-module') ??
        el.getAttribute('data-cso-invocation-module');
      const id =
        el.getAttribute('data-invocation-id') ??
        el.getAttribute('data-cso-invocation-bar');
      if (targetModule && mod === targetModule) {
        el.setAttribute(
          'data-cso-peer-state',
          !hoveredModule && activeInvocationId && id === activeInvocationId
            ? 'focused'
            : 'peer',
        );
      } else {
        el.removeAttribute('data-cso-peer-state');
      }
    }
  }, [
    frameLoadId,
    frameReady,
    iframeRef,
    hoveredModule,
    activeInvocationId,
    activeInvocationModule,
  ]);

  useEffect(() => {
    if (!frameReady) return;
    runSearch(searchQuery);
  }, [frameReady, searchQuery, runSearch]);

  useEffect(() => {
    if (!frameReady || matchesRef.current.length === 0) return;
    highlightActive(activeMatchIndex);
  }, [frameReady, activeMatchIndex, highlightActive]);

  const isLoading = Boolean(loading) || fetchingHtml;

  return html ? (
    <iframe
      ref={iframeRef}
      id="report"
      title={title || 'Formula sheet'}
      sandbox="allow-same-origin allow-modals allow-popups allow-popups-to-escape-sandbox"
      scrolling="no"
      aria-busy={isLoading || undefined}
      data-loading={isLoading ? 'true' : undefined}
      data-report-src={htmlUrl}
      srcDoc={html}
      onLoad={() => {
        let frameHref: string | undefined;
        try {
          frameHref = iframeRef.current?.contentWindow?.location?.href;
        } catch {
          frameHref = undefined;
        }
        if (
          frameHref &&
          frameHref !== 'about:srcdoc' &&
          frameHref !== 'about:blank'
        ) {
          if (
            typeof window !== 'undefined' &&
            frameHref.startsWith(window.location.origin)
          ) {
            window.location.assign(frameHref);
          }
          return;
        }
        syncFrameHeight();
        setFrameLoadId((n) => n + 1);
      }}
      style={
        frameHeight !== undefined
          ? { height: `${frameHeight}px`, aspectRatio: 'auto' }
          : undefined
      }
      className={cn(
        'cso-workspace-paper transition-opacity duration-150',
        isLoading && 'opacity-55',
      )}
    />
  ) : (
    <WorkspaceEmpty>
      {error ??
        (htmlUrl || loading
          ? 'Loading formula sheet…'
          : 'Calculate to preview the report.')}
    </WorkspaceEmpty>
  );
}
