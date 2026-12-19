'use client';

import { useEffect, useState } from 'react';
import { WorkspaceEmpty } from './CalculationWorkspace.tsx';

export interface ReportPreviewProps {
  readonly htmlUrl?: string;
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
  }
`;

export function ReportPreview({ htmlUrl }: ReportPreviewProps) {
  const [html, setHtml] = useState<string>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!htmlUrl) {
      setHtml(undefined);
      setError(undefined);
      return;
    }
    const controller = new AbortController();
    setHtml(undefined);
    setError(undefined);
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

  return html ? (
    <iframe
      id="report"
      title="Formula sheet"
      sandbox=""
      src={htmlUrl}
      srcDoc={html}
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
