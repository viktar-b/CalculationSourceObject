'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { WorkspaceEmpty } from './CalculationWorkspace.tsx';
import {
  applyPageSearchHighlights,
  setActivePageSearchMatch,
} from './page-search.ts';

export interface ReportPreviewProps {
  readonly htmlUrl?: string;
  readonly searchQuery?: string;
  readonly activeMatchIndex?: number;
  readonly onSearchMatchCountChange?: (count: number) => void;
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

function scrollMatchIntoPreview(
  iframe: HTMLIFrameElement,
  target: Element,
): void {
  const matchRect = target.getBoundingClientRect();
  const iframeRect = iframe.getBoundingClientRect();
  const preview = iframe.closest('.cso-workspace-preview');
  if (
    preview instanceof HTMLElement &&
    preview.scrollHeight > preview.clientHeight + 1
  ) {
    const previewRect = preview.getBoundingClientRect();
    const targetTop =
      preview.scrollTop +
      (iframeRect.top - previewRect.top) +
      matchRect.top -
      preview.clientHeight / 2 +
      matchRect.height / 2;
    preview.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
    return;
  }
  const pageTop =
    window.scrollY +
    iframeRect.top +
    matchRect.top -
    window.innerHeight / 2 +
    matchRect.height / 2;
  window.scrollTo({ top: Math.max(0, pageTop), behavior: 'smooth' });
}

export function ReportPreview({
  htmlUrl,
  searchQuery = '',
  activeMatchIndex = 0,
  onSearchMatchCountChange,
}: ReportPreviewProps) {
  const [html, setHtml] = useState<string>();
  const [error, setError] = useState<string>();
  const [frameReady, setFrameReady] = useState(false);
  const [frameHeight, setFrameHeight] = useState<number>();
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const matchesRef = useRef<Element[]>([]);
  const activeIndexRef = useRef(activeMatchIndex);
  activeIndexRef.current = activeMatchIndex;
  const onCountRef = useRef(onSearchMatchCountChange);
  onCountRef.current = onSearchMatchCountChange;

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
      onCountRef.current?.(0);
      return;
    }
    const controller = new AbortController();
    setHtml(undefined);
    setError(undefined);
    setFrameReady(false);
    setFrameHeight(undefined);
    matchesRef.current = [];
    onCountRef.current?.(0);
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
        const style = doc.createElement('style');
        style.textContent = previewStyles;
        doc.head.append(style);
        if (!controller.signal.aborted) {
          setHtml(`<!doctype html>${doc.documentElement.outerHTML}`);
        }
      } catch (cause) {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : 'Preview failed');
        }
      }
    })();
    return () => controller.abort();
  }, [htmlUrl]);

  useEffect(() => {
    if (!frameReady) return;
    const iframe = iframeRef.current;
    const doc = iframe?.contentDocument;
    if (!iframe || !doc) return;

    syncFrameHeight();
    const root =
      doc.querySelector('[data-formula-sheet-print-root]') ?? doc.body;
    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => syncFrameHeight())
        : undefined;
    if (observer && root) observer.observe(root);
    if (observer) observer.observe(iframe);

    let active = true;
    const fonts = doc.fonts;
    if (fonts?.ready) {
      void fonts.ready.then(() => {
        if (active) syncFrameHeight();
      });
    }
    return () => {
      active = false;
      observer?.disconnect();
    };
  }, [frameReady, syncFrameHeight]);

  const highlightActive = useCallback((index: number) => {
    const iframe = iframeRef.current;
    const matches = matchesRef.current;
    setActivePageSearchMatch(matches, index, { scroll: false });
    if (!iframe || matches.length === 0) return;
    const clamped =
      ((index % matches.length) + matches.length) % matches.length;
    const target = matches[clamped];
    if (target) {
      scrollMatchIntoPreview(iframe, target);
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
