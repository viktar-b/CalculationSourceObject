import type { RawSectionRecord } from '../../schema.ts';

type ChsGroup = readonly [d: number, thicknesses: readonly number[]];
type ShsGroup = readonly [h: number, thicknesses: readonly number[]];
type RhsGroup = readonly [h: number, b: number, thicknesses: readonly number[]];
type EhsGroup = readonly [h: number, b: number, thicknesses: readonly number[]];

function buildChs(
  groups: readonly ChsGroup[],
  manufacturingProcess: 1 | 2,
): readonly RawSectionRecord[] {
  const out: RawSectionRecord[] = [];
  for (const [d, thicknesses] of groups) {
    for (const t of thicknesses) {
      const id = `${d}x${t}`;
      out.push({
        id,
        designation: `${id} CHS`,
        inputs: {
          outside_diameter: d,
          wall_thickness: t,
          manufacturing_process: manufacturingProcess,
        },
      });
    }
  }
  return out;
}

function buildShs(
  groups: readonly ShsGroup[],
  manufacturingProcess: 1 | 2,
): readonly RawSectionRecord[] {
  const out: RawSectionRecord[] = [];
  for (const [h, thicknesses] of groups) {
    for (const t of thicknesses) {
      const id = `${h}x${h}x${t}`;
      out.push({
        id,
        designation: `${id} SHS`,
        inputs: {
          section_depth: h,
          wall_thickness: t,
          manufacturing_process: manufacturingProcess,
        },
      });
    }
  }
  return out;
}

function buildRhs(
  groups: readonly RhsGroup[],
  manufacturingProcess: 1 | 2,
): readonly RawSectionRecord[] {
  const out: RawSectionRecord[] = [];
  for (const [h, b, thicknesses] of groups) {
    for (const t of thicknesses) {
      const id = `${h}x${b}x${t}`;
      out.push({
        id,
        designation: `${id} RHS`,
        inputs: {
          section_depth: h,
          section_width: b,
          wall_thickness: t,
          manufacturing_process: manufacturingProcess,
        },
      });
    }
  }
  return out;
}

function buildEhs(groups: readonly EhsGroup[]): readonly RawSectionRecord[] {
  const out: RawSectionRecord[] = [];
  for (const [h, b, thicknesses] of groups) {
    for (const t of thicknesses) {
      const id = `${h}x${b}x${t}`;
      out.push({
        id,
        designation: `${id} EHS`,
        inputs: {
          major_outer_diameter: h,
          minor_outer_diameter: b,
          wall_thickness: t,
        },
      });
    }
  }
  return out;
}

const CHS_HF_GROUPS: readonly ChsGroup[] = [
  [21.3, [3.2]],
  [26.9, [3.2]],
  [33.7, [3.2, 4.0]],
  [42.4, [3.2, 4.0]],
  [48.3, [3.2, 4.0, 5.0]],
  [60.3, [3.2, 4.0, 5.0]],
  [76.1, [3.2, 4.0, 5.0]],
  [88.9, [3.2, 4.0, 5.0, 6.3]],
  [101.6, [3.6, 5.0, 6.3]],
  [114.3, [3.6, 5.0, 6.3, 8.0]],
  [139.7, [5.0, 6.3, 8.0, 10.0]],
  [168.3, [5.0, 6.3, 8.0, 10.0, 12.5]],
  [193.7, [5.0, 6.3, 8.0, 10.0, 12.5]],
  [219.1, [6.3, 8.0, 10.0, 12.5, 16.0]],
  [244.5, [6.3, 8.0, 10.0, 12.5, 16.0]],
  [273.0, [6.3, 8.0, 10.0, 12.5, 16.0]],
  [323.9, [8.0, 10.0, 12.5, 16.0, 20.0]],
  [355.6, [8.0, 10.0, 12.5, 16.0, 20.0]],
  [406.4, [10.0, 12.5, 16.0, 20.0]],
  [457.0, [10.0, 12.5, 16.0, 20.0]],
  [508.0, [12.5, 16.0, 20.0, 25.0]],
];

const CHS_CF_GROUPS: readonly ChsGroup[] = [
  [21.3, [2.5, 3.0]],
  [26.9, [2.5, 3.0]],
  [33.7, [2.5, 3.0, 4.0]],
  [42.4, [2.5, 3.0, 4.0]],
  [48.3, [3.0, 4.0, 5.0]],
  [60.3, [3.0, 4.0, 5.0]],
  [76.1, [3.0, 4.0, 5.0]],
  [88.9, [3.0, 4.0, 5.0, 6.0]],
  [101.6, [3.0, 4.0, 5.0, 6.0]],
  [114.3, [3.0, 4.0, 5.0, 6.0, 8.0]],
  [139.7, [4.0, 5.0, 6.0, 8.0, 10.0]],
  [168.3, [4.0, 5.0, 6.0, 8.0, 10.0]],
  [193.7, [5.0, 6.0, 8.0, 10.0, 12.0]],
  [219.1, [5.0, 6.0, 8.0, 10.0, 12.0]],
  [244.5, [6.0, 8.0, 10.0, 12.0]],
  [273.0, [6.0, 8.0, 10.0, 12.0, 16.0]],
  [323.9, [6.0, 8.0, 10.0, 12.0, 16.0]],
  [355.6, [8.0, 10.0, 12.0, 16.0]],
  [406.4, [8.0, 10.0, 12.0, 16.0]],
  [457.0, [10.0, 12.0, 16.0]],
  [508.0, [10.0, 12.0, 16.0]],
];

const SHS_HF_GROUPS: readonly ShsGroup[] = [
  [40, [3.0, 4.0, 5.0]],
  [50, [3.0, 4.0, 5.0, 6.3]],
  [60, [3.0, 4.0, 5.0, 6.3]],
  [70, [3.6, 5.0, 6.3, 8.0]],
  [80, [3.6, 5.0, 6.3, 8.0]],
  [90, [3.6, 5.0, 6.3, 8.0]],
  [100, [4.0, 5.0, 6.3, 8.0, 10.0]],
  [120, [5.0, 6.3, 8.0, 10.0, 12.5]],
  [140, [5.0, 6.3, 8.0, 10.0, 12.5]],
  [150, [5.0, 6.3, 8.0, 10.0, 12.5]],
  [160, [5.0, 6.3, 8.0, 10.0, 12.5]],
  [180, [6.3, 8.0, 10.0, 12.5, 16.0]],
  [200, [6.3, 8.0, 10.0, 12.5, 16.0]],
  [250, [6.3, 8.0, 10.0, 12.5, 16.0]],
  [300, [8.0, 10.0, 12.5, 16.0]],
  [350, [10.0, 12.5, 16.0]],
  [400, [10.0, 12.5, 16.0, 20.0]],
];

const SHS_CF_GROUPS: readonly ShsGroup[] = [
  [40, [3.0, 4.0, 5.0]],
  [50, [3.0, 4.0, 5.0, 6.0]],
  [60, [3.0, 4.0, 5.0, 6.0]],
  [70, [3.0, 4.0, 5.0, 6.0]],
  [80, [3.0, 4.0, 5.0, 6.0, 8.0]],
  [90, [4.0, 5.0, 6.0, 8.0]],
  [100, [4.0, 5.0, 6.0, 8.0, 10.0]],
  [120, [4.0, 5.0, 6.0, 8.0, 10.0, 12.0]],
  [140, [5.0, 6.0, 8.0, 10.0, 12.0]],
  [150, [5.0, 6.0, 8.0, 10.0, 12.0]],
  [160, [5.0, 6.0, 8.0, 10.0, 12.0]],
  [180, [5.0, 6.0, 8.0, 10.0, 12.0]],
  [200, [6.0, 8.0, 10.0, 12.0, 16.0]],
  [250, [6.0, 8.0, 10.0, 12.0, 16.0]],
  [300, [8.0, 10.0, 12.0, 16.0]],
  [350, [8.0, 10.0, 12.0, 16.0]],
  [400, [10.0, 12.0, 16.0]],
];

const RHS_HF_GROUPS: readonly RhsGroup[] = [
  [50, 30, [3.2, 4.0, 5.0]],
  [60, 40, [3.2, 4.0, 5.0]],
  [80, 40, [3.2, 4.0, 5.0, 6.3]],
  [90, 50, [3.6, 5.0, 6.3]],
  [100, 50, [3.6, 5.0, 6.3, 8.0]],
  [100, 60, [3.6, 5.0, 6.3, 8.0]],
  [120, 60, [4.0, 5.0, 6.3, 8.0]],
  [120, 80, [5.0, 6.3, 8.0, 10.0]],
  [150, 100, [5.0, 6.3, 8.0, 10.0, 12.5]],
  [160, 80, [5.0, 6.3, 8.0, 10.0]],
  [180, 100, [5.0, 6.3, 8.0, 10.0, 12.5]],
  [200, 100, [5.0, 6.3, 8.0, 10.0, 12.5, 16.0]],
  [200, 120, [6.3, 8.0, 10.0, 12.5]],
  [250, 150, [6.3, 8.0, 10.0, 12.5, 16.0]],
  [300, 100, [6.3, 8.0, 10.0, 12.5]],
  [300, 200, [6.3, 8.0, 10.0, 12.5, 16.0]],
  [350, 250, [8.0, 10.0, 12.5, 16.0]],
  [400, 200, [8.0, 10.0, 12.5, 16.0]],
  [450, 250, [10.0, 12.5, 16.0]],
  [500, 300, [10.0, 12.5, 16.0, 20.0]],
];

const RHS_CF_GROUPS: readonly RhsGroup[] = [
  [50, 30, [3.0, 4.0, 5.0]],
  [60, 40, [3.0, 4.0, 5.0]],
  [80, 40, [3.0, 4.0, 5.0, 6.0]],
  [90, 50, [3.0, 4.0, 5.0, 6.0]],
  [100, 50, [3.0, 4.0, 5.0, 6.0, 8.0]],
  [100, 60, [3.0, 4.0, 5.0, 6.0, 8.0]],
  [120, 60, [4.0, 5.0, 6.0, 8.0]],
  [120, 80, [4.0, 5.0, 6.0, 8.0, 10.0]],
  [150, 100, [5.0, 6.0, 8.0, 10.0, 12.0]],
  [160, 80, [4.0, 5.0, 6.0, 8.0, 10.0]],
  [180, 100, [5.0, 6.0, 8.0, 10.0, 12.0]],
  [200, 100, [5.0, 6.0, 8.0, 10.0, 12.0]],
  [200, 120, [5.0, 6.0, 8.0, 10.0, 12.0]],
  [250, 150, [6.0, 8.0, 10.0, 12.0, 16.0]],
  [300, 100, [6.0, 8.0, 10.0, 12.0]],
  [300, 200, [6.0, 8.0, 10.0, 12.0, 16.0]],
  [350, 250, [8.0, 10.0, 12.0, 16.0]],
  [400, 200, [8.0, 10.0, 12.0, 16.0]],
  [450, 250, [10.0, 12.0, 16.0]],
  [500, 300, [10.0, 12.0, 16.0]],
];

const EHS_HF_GROUPS: readonly EhsGroup[] = [
  [150, 75, [4.0, 5.0, 6.3, 8.0]],
  [200, 100, [5.0, 6.3, 8.0, 10.0, 12.5]],
  [250, 125, [6.3, 8.0, 10.0, 12.5]],
  [300, 150, [8.0, 10.0, 12.5, 16.0]],
  [400, 200, [8.0, 10.0, 12.5, 16.0]],
  [500, 250, [10.0, 12.5, 16.0]],
];

export const CHS_HF_SECTIONS: readonly RawSectionRecord[] = buildChs(
  CHS_HF_GROUPS,
  1,
);
export const CHS_CF_SECTIONS: readonly RawSectionRecord[] = buildChs(
  CHS_CF_GROUPS,
  2,
);
export const SHS_HF_SECTIONS: readonly RawSectionRecord[] = buildShs(
  SHS_HF_GROUPS,
  1,
);
export const SHS_CF_SECTIONS: readonly RawSectionRecord[] = buildShs(
  SHS_CF_GROUPS,
  2,
);
export const RHS_HF_SECTIONS: readonly RawSectionRecord[] = buildRhs(
  RHS_HF_GROUPS,
  1,
);
export const RHS_CF_SECTIONS: readonly RawSectionRecord[] = buildRhs(
  RHS_CF_GROUPS,
  2,
);
export const EHS_HF_SECTIONS: readonly RawSectionRecord[] =
  buildEhs(EHS_HF_GROUPS);
