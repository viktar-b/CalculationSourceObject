import type { RawSectionRecord } from '../schema.ts';

type IsoBoltTuple = readonly [
  id: string,
  designation: string,
  d: number,
  as: number,
  d0: number,
  dm: number,
];

const ISO_BOLT_ROWS: readonly IsoBoltTuple[] = [
  ['m12', 'M12', 12.0, 84.3, 13.0, 19.0],
  ['m14', 'M14', 14.0, 115.0, 15.0, 22.2],
  ['m16', 'M16', 16.0, 157.0, 18.0, 25.4],
  ['m18', 'M18', 18.0, 192.0, 20.0, 28.6],
  ['m20', 'M20', 20.0, 245.0, 22.0, 31.5],
  ['m22', 'M22', 22.0, 303.0, 24.0, 35.6],
  ['m24', 'M24', 24.0, 353.0, 26.0, 37.8],
  ['m27', 'M27', 27.0, 459.0, 30.0, 43.1],
  ['m30', 'M30', 30.0, 561.0, 33.0, 48.4],
  ['m36', 'M36', 36.0, 817.0, 39.0, 57.9],
];

export const ISO_BOLT_SECTIONS: readonly RawSectionRecord[] = ISO_BOLT_ROWS.map(
  ([id, designation, d, as, d0, dm]) => ({
    id,
    designation,
    inputs: {
      bolt_diameter: d,
      tensile_stress_area: as,
      hole_diameter: d0,
      mean_head_diameter: dm,
    },
  }),
);
