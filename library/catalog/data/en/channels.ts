import type { RawSectionRecord } from '../../schema.ts';

type ChannelTuple = readonly [
  id: string,
  designation: string,
  h: number,
  b: number,
  tw: number,
  tf: number,
  r: number,
];

function fromChannelTuples(
  rows: readonly ChannelTuple[],
): readonly RawSectionRecord[] {
  return rows.map(([id, designation, h, b, tw, tf, r]) => ({
    id,
    designation,
    inputs: {
      section_depth: h,
      section_width: b,
      web_thickness: tw,
      flange_thickness: tf,
      root_radius: r,
    },
  }));
}

const UPE_ROWS: readonly ChannelTuple[] = [
  ['upe-80', 'UPE 80', 80.0, 50.0, 4.0, 7.0, 10.0],
  ['upe-100', 'UPE 100', 100.0, 55.0, 4.5, 7.5, 10.0],
  ['upe-120', 'UPE 120', 120.0, 60.0, 5.0, 8.0, 12.0],
  ['upe-140', 'UPE 140', 140.0, 65.0, 5.0, 9.0, 12.0],
  ['upe-160', 'UPE 160', 160.0, 70.0, 5.5, 9.5, 12.0],
  ['upe-180', 'UPE 180', 180.0, 75.0, 5.5, 10.5, 12.0],
  ['upe-200', 'UPE 200', 200.0, 80.0, 6.0, 11.0, 13.0],
  ['upe-220', 'UPE 220', 220.0, 85.0, 6.5, 12.0, 13.0],
  ['upe-240', 'UPE 240', 240.0, 90.0, 7.0, 12.5, 15.0],
  ['upe-270', 'UPE 270', 270.0, 95.0, 7.5, 13.5, 15.0],
  ['upe-300', 'UPE 300', 300.0, 100.0, 9.5, 15.0, 15.0],
  ['upe-330', 'UPE 330', 330.0, 105.0, 11.0, 16.0, 18.0],
  ['upe-360', 'UPE 360', 360.0, 110.0, 12.0, 17.0, 18.0],
  ['upe-400', 'UPE 400', 400.0, 115.0, 13.5, 18.0, 18.0],
];

const PFC_ROWS: readonly ChannelTuple[] = [
  ['100x50x10', '100x50x10 PFC', 100.0, 50.0, 5.0, 8.5, 9.0],
  ['125x65x15', '125x65x15 PFC', 125.0, 65.0, 5.5, 9.5, 12.0],
  ['150x75x18', '150x75x18 PFC', 150.0, 75.0, 5.5, 10.0, 12.0],
  ['150x90x24', '150x90x24 PFC', 150.0, 90.0, 6.5, 12.0, 12.0],
  ['180x75x20', '180x75x20 PFC', 180.0, 75.0, 6.0, 10.5, 12.0],
  ['180x90x26', '180x90x26 PFC', 180.0, 90.0, 6.5, 12.5, 12.0],
  ['200x75x23', '200x75x23 PFC', 200.0, 75.0, 6.0, 12.5, 12.0],
  ['200x90x30', '200x90x30 PFC', 200.0, 90.0, 7.0, 14.0, 12.0],
  ['230x75x26', '230x75x26 PFC', 230.0, 75.0, 6.5, 12.5, 12.0],
  ['230x90x32', '230x90x32 PFC', 230.0, 90.0, 7.5, 14.0, 12.0],
  ['260x75x28', '260x75x28 PFC', 260.0, 75.0, 7.0, 12.0, 12.0],
  ['260x90x35', '260x90x35 PFC', 260.0, 90.0, 8.0, 14.0, 12.0],
  ['300x90x41', '300x90x41 PFC', 300.0, 90.0, 9.0, 15.5, 12.0],
  ['300x100x46', '300x100x46 PFC', 300.0, 100.0, 9.0, 16.5, 15.0],
  ['380x100x54', '380x100x54 PFC', 380.0, 100.0, 9.5, 17.5, 15.0],
  ['430x100x64', '430x100x64 PFC', 430.0, 100.0, 11.0, 19.0, 15.0],
];

export const UPE_SECTIONS: readonly RawSectionRecord[] =
  fromChannelTuples(UPE_ROWS);
export const PFC_SECTIONS: readonly RawSectionRecord[] =
  fromChannelTuples(PFC_ROWS);
