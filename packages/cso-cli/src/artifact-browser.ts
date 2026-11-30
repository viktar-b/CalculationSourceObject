import { ArtifactCollectionSchema, ArtifactPlanSchema } from '@cs-object/core';
import { ArtifactCalculator } from '@cs-object/react/artifact';
import '@cs-object/react/style.css';
import '@cs-object/react/workspace.css';
import './artifact-fonts.css';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';

const container = document.getElementById('cso-artifact');
if (container) {
  try {
    const json = document.getElementById('cso-plan')?.textContent ?? '';
    const data: unknown = JSON.parse(json);
    const props =
      typeof data === 'object' && data !== null && 'reports' in data
        ? { collection: ArtifactCollectionSchema.parse(data) }
        : { plan: ArtifactPlanSchema.parse(data) };
    createRoot(container).render(createElement(ArtifactCalculator, props));
  } catch (error) {
    container.textContent = `Cannot open this calculator. ${error instanceof Error ? error.message : String(error)}`;
  }
}
