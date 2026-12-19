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
    html, body { min-height: 100%; background: #fff; }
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

export function ReportPreview({
  htmlUrl,
  searchQuery = '',
  activeMatchIndex = 0,
  onSearchMatchCountChange,
}: ReportPreviewProps) {
  const [html, setHtml] = useState<string>();
  const [error, setError] = useState<string>();
  const [frameReady, setFrameReady] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const matchesRef = useRef<Element[]>([]);
  const activeIndexRef = useRef(activeMatchIndex);
  activeIndexRef.current = activeMatchIndex;
  const onCountRef = useRef(onSearchMatchCountChange);
  onCountRef.current = onSearchMatchCountChange;

  useEffect(() => {
    if (!htmlUrl) {
      setHtml(undefined);
      setError(undefined);
      setFrameReady(false);
      matchesRef.current = [];
      onCountRef.current?.(0);
      return;
    }
    const controller = new AbortController();
    setHtml(undefined);
    setError(undefined);
    setFrameReady(false);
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

  const runSearch = useCallback((query: string) => {
    const doc = iframeRef.current?.contentDocument;
    if (!doc) {
      matchesRef.current = [];
      onCountRef.current?.(0);
      return;
    }
    const hits = applyPageSearchHighlights(doc, query);
    matchesRef.current = hits;
    onCountRef.current?.(hits.length);
    if (hits.length > 0) {
      setActivePageSearchMatch(hits, activeIndexRef.current, { scroll: true });
    }
  }, []);

  useEffect(() => {
    if (!frameReady) return;
    runSearch(searchQuery);
  }, [frameReady, searchQuery, runSearch]);

  useEffect(() => {
    if (!frameReady || matchesRef.current.length === 0) return;
    setActivePageSearchMatch(matchesRef.current, activeMatchIndex, {
      scroll: true,
    });
  }, [frameReady, activeMatchIndex]);

  return html ? (
    <iframe
      ref={iframeRef}
      id="report"
      title="Formula sheet"
      sandbox="allow-same-origin"
      src={htmlUrl}
      srcDoc={html}
      onLoad={() => setFrameReady(true)}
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
