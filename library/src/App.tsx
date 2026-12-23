import { CalculationApp } from '@cs-object/react/workspace';
import { Analytics } from '@vercel/analytics/react';
import { eurocodeCatalog } from './lib/eurocode-catalog.tsx';

export default function App() {
  return (
    <>
      <CalculationApp
        brand="CSO Library"
        catalog={eurocodeCatalog}
        liveReload={false}
        preferDefaultRun
      />
      <Analytics />
    </>
  );
}
