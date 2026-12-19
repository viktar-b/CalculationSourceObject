'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { WorkspaceEmpty } from './CalculationWorkspace.tsx';
import {
  applyPageSearchHighlights,
  setActivePageSearchMatch,
} from './page-search.ts';
import {
  extractSheetOutline,
  findOutlineTarget,
  type OutlinePosition,
  resolveActiveOutlineId,
  type SheetOutlineEntry,
} from './sheet-outline.ts';

export interface ReportPreviewScrollTarget {
  readonly id: string;
  readonly nonce: number;
}

export interface ReportPreviewProps {
  readonly htmlUrl?: string;
  readonly searchQuery?: string;
  readonly activeMatchIndex?: number;
  readonly onSearchMatchCountChange?: (count: number) => void;
  readonly onOutlineChange?: (entries: readonly SheetOutlineEntry[]) => void;
  readonly onActiveOutlineIdChange?: (id: string | undefined) => void;
  readonly scrollTarget?: ReportPreviewScrollTarget;
}

const previewStyles = `
  @media screen {
    html, body { height: auto; min-height: 0; overflow: hidden; background: #fff; }
    body.cso-standalone-report {
      width: auto;
      min-width: 0;
      padding: 0;
    }
    body.cso-standalone-report [data-formula-sheet-print-root] {
      box-sizing: border-box;
      width: 100%;
      min-height: 141.4286vw;
      margin: 0;
      padding: var(--cso-page-pad, 10mm) var(--cso-page-pad, 10mm) var(--cso-page-pad-bottom, 14mm);
      border: 0;
      box-shadow: none;
      background: #fff;
    }
    body.cso-standalone-report [data-formula-sheet] {
      box-sizing: border-box;
      width: 100%;
      min-width: 0;
      padding: 0;
      margin: 0;
      border: 0;
      box-shadow: none;
    }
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
  }
`;

function measureFrameContentHeight(doc: Document): number | undefined {
  const root = doc.querySelector('[data-formula-sheet-print-root]') ?? doc.body;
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
    preview.scrollTo({ top: Math.max(0, nextTop), behavior: 'smooth' });
    return;
  }
  const elementOffset = window.scrollY + iframeRect.top + targetRect.top;
  const nextTop =
    align === 'center'
      ? elementOffset - window.innerHeight / 2 + targetRect.height / 2
      : elementOffset - 88;
  window.scrollTo({ top: Math.max(0, nextTop), behavior: 'smooth' });
}

export function ReportPreview({
  htmlUrl,
  searchQuery = '',
  activeMatchIndex = 0,
  onSearchMatchCountChange,
  onOutlineChange,
  onActiveOutlineIdChange,
  scrollTarget,
}: ReportPreviewProps) {
  const [html, setHtml] = useState<string>();
  const [error, setError] = useState<string>();
  const [frameReady, setFrameReady] = useState(false);
  const [frameHeight, setFrameHeight] = useState<number>();
  const iframeRef = useRef<HTMLIFrameElement>(null);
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
    const doc = iframeRef.current?.contentDocument;
    if (!doc) return;
    const measured = measureFrameContentHeight(doc);
    if (measured !== undefined) {
      setFrameHeight((previous) =>
        previous === measured ? previous : measured,
      );
    }
  }, []);

  useEffect(() => {
    if (!htmlUrl) {
      setHtml(undefined);
      setError(undefined);
      setFrameReady(false);
      setFrameHeight(undefined);
      matchesRef.current = [];
      outlineRef.current = [];
      onCountRef.current?.(0);
      onOutlineRef.current?.([]);
      publishActiveOutline(undefined);
      return;
    }
    const controller = new AbortController();
    setHtml(undefined);
    setError(undefined);
    setFrameReady(false);
    setFrameHeight(undefined);
    matchesRef.current = [];
    outlineRef.current = [];
    onCountRef.current?.(0);
    onOutlineRef.current?.([]);
    publishActiveOutline(undefined);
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
        const style = doc.createElement('style');
        style.textContent = previewStyles;
        doc.head.append(style);
        if (!controller.signal.aborted) {
          outlineRef.current = extracted;
          onOutlineRef.current?.(extracted);
          publishActiveOutline(extracted[0]?.id);
          setHtml(`<!doctype html>${doc.documentElement.outerHTML}`);
        }
      } catch (cause) {
        if (!controller.signal.aborted) {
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
    const root =
      doc.querySelector('[data-formula-sheet-print-root]') ?? doc.body;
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
      const origin = event.target as { closest?: (selector: string) => Element | null } | null;
      const anchor =
        origin && typeof origin.closest === 'function'
          ? origin.closest('a[href^="#"]')
          : null;
      if (!anchor) return;
      const hashId = anchor.getAttribute('href')?.slice(1);
      if (!hashId) return;
      const destination = doc.getElementById(hashId);
      if (!destination) return;
      event.preventDefault();
      scrollElementIntoPreview(iframe, destination, 'top');
    };
    doc.addEventListener('click', onAnchorClick);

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
      doc.removeEventListener('click', onAnchorClick);
      observer?.disconnect();
    };
  }, [frameReady, syncFrameHeight, syncScrollSpy]);

  useEffect(() => {
    if (!frameReady || !scrollTarget) return;
    const iframe = iframeRef.current;
    const doc = iframe?.contentDocument;
    if (!iframe || !doc) return;
    const target = findOutlineTarget(doc, scrollTarget.id);
    if (!target) return;
    scrollElementIntoPreview(iframe, target, 'top');
    publishActiveOutline(scrollTarget.id);
  }, [frameReady, scrollTarget, publishActiveOutline]);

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
    runSearch(searchQuery);
  }, [frameReady, searchQuery, runSearch]);

  useEffect(() => {
    if (!frameReady || matchesRef.current.length === 0) return;
    highlightActive(activeMatchIndex);
  }, [frameReady, activeMatchIndex, highlightActive]);

  return html ? (
    <iframe
      ref={iframeRef}
      id="report"
      title="Formula sheet"
      sandbox="allow-same-origin"
      scrolling="no"
      src={htmlUrl}
      srcDoc={html}
      onLoad={() => {
        syncFrameHeight();
        setFrameReady(true);
      }}
      style={
        frameHeight !== undefined
          ? { height: `${frameHeight}px`, aspectRatio: 'auto' }
          : undefined
      }
      className="cso-workspace-paper"
    />
  ) : (
    <WorkspaceEmpty>
      {error ??
        (htmlUrl
          ? 'Loading formula sheet…'
          : 'Calculate to preview the report.')}
    </WorkspaceEmpty>
  );
}
