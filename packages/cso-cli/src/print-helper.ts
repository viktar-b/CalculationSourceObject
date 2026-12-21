import {
  measureComparisons,
  partitionRowAxis,
  renderComparisonParts,
} from '@cs-object/react/print';

export interface CsoPrintHelper {
  readonly measureComparisons: typeof measureComparisons;
  readonly partitionRowAxis: typeof partitionRowAxis;
  readonly renderComparisonParts: typeof renderComparisonParts;
}

declare global {
  interface Window {
    __csoPrintHelper?: CsoPrintHelper;
  }
}

const helper: CsoPrintHelper = {
  measureComparisons,
  partitionRowAxis,
  renderComparisonParts,
};

(globalThis as Window & typeof globalThis).__csoPrintHelper = helper;
