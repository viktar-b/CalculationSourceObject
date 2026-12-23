import { CalculationApp } from '@cs-object/react/workspace';
import { Analytics } from '@vercel/analytics/react';

export default function App() {
  return (
    <>
      <CalculationApp brand="CSO Library" liveReload={false} preferDefaultRun />
      <Analytics />
    </>
  );
}
