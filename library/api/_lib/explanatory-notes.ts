import type { CatalogReportSummary } from '@cs-object/core';
import {
  LEGAL_URL,
  LICENSE_URL,
  REPOSITORY_URL,
  SITE_NAME,
  SITE_ORIGIN,
} from './site-config.ts';
import { escapeHtml, renderStandardPageShell } from './site-content.ts';

type NoteBlock =
  | { readonly kind: 'paragraph'; readonly text: string }
  | { readonly kind: 'subheading'; readonly text: string }
  | {
      readonly kind: 'list';
      readonly ordered?: boolean;
      readonly items: readonly string[];
    }
  | {
      readonly kind: 'table';
      readonly headers: readonly string[];
      readonly rows: readonly (readonly string[])[];
    };

export interface ExplanatoryNoteSection {
  readonly number: number;
  readonly id: string;
  readonly title: string;
  readonly standards: readonly string[];
  readonly blocks: readonly NoteBlock[];
  readonly matchCatalog: (report: CatalogReportSummary) => boolean;
}

function hasTag(report: CatalogReportSummary, tag: string): boolean {
  return (report.tags ?? []).includes(tag);
}

export const EXPLANATORY_NOTES_SECTIONS: readonly ExplanatoryNoteSection[] = [
  {
    number: 1,
    id: 'scope-and-conventions',
    title: 'General scope, units, and sign conventions',
    standards: ['BS EN 1993-1-1', 'BS EN 1991-1-1'],
    blocks: [
      {
        kind: 'paragraph',
        text: 'This design basis documents the structural mechanics, parameter choices, and modeling boundaries used across the Eurocode 3 calculations in this library. Every runnable module executes constrained Python source and passes independent symbolic verification before returning outputs or HTML sheets.',
      },
      {
        kind: 'subheading',
        text: 'Member axes and notation',
      },
      {
        kind: 'list',
        items: [
          'All structural steel modules use EN 1993-1-1 coordinate axes: `x-x` runs along the member length, `y-y` is the major cross-section axis, and `z-z` is the minor cross-section axis.',
          'Angles and asymmetric sections also report rotated principal axes `u-u` (major principal) and `v-v` (minor principal).',
          'Section properties follow Eurocode 3 glyphs: `A`, `I_y`, `I_z`, `i_y`, `i_z`, `W_el,y`, `W_pl,y`, `W_eff,y`, `I_T`, `I_w`, and `A_v,z`.',
        ],
      },
      {
        kind: 'subheading',
        text: 'Canonical units',
      },
      {
        kind: 'paragraph',
        text: 'All EN 1993 modules use one consistent unit system across inputs and returned quantities:',
      },
      {
        kind: 'table',
        headers: ['Quantity category', 'Canonical unit'],
        rows: [
          ['Cross-section dimensions, radii, and buckling lengths', '`mm`'],
          ['Gross area, shear area, and effective area', '`mm^2`'],
          ['Section moduli (`W_el`, `W_pl`, `W_eff`, `W_t`)', '`mm^3`'],
          [
            'Second moments of area (`I_y`, `I_z`, `I_u`, `I_v`) and `I_T`',
            '`mm^4`',
          ],
          ['Warping constant (`I_w`)', '`mm^6`'],
          [
            'Yield strength `f_y`, ultimate strength `f_u`, `E`, and `G`',
            '`N/mm^2`',
          ],
          ['Internal elastic critical forces (`N_cr`, `F_cr`)', '`N`'],
          [
            'Design force resistances (`N_c,Rd`, `N_b,Rd`, `V_pl,Rd`, `N_t,Rd`)',
            '`kN`',
          ],
          [
            'Design moment resistances (`M_c,Rd`, `M_b,Rd`, `M_cr` output)',
            '`kNm`',
          ],
          ['Mass per unit length (`m`)', '`kg/m`'],
          ['Surface area per unit length (`A_m`)', '`m^2/m`'],
          ['Fire section factor (`A_m / V`)', '`m^-1`'],
        ],
      },
      {
        kind: 'subheading',
        text: 'Sign conventions',
      },
      {
        kind: 'list',
        items: [
          'Plate stress ratios use compression as positive: `psi = sigma_2 / sigma_1`, where `sigma_1` is the maximum compressive edge stress and `-3 <= psi <= 1`.',
          'Member resistance and interaction modules accept applied design forces `N_Ed`, `M_y,Ed`, `M_z,Ed`, and `V_Ed` as non-negative magnitudes unless a parameter note specifies a sign.',
          'Directional fillet weld checks treat throat normal stress `sigma_perp > 0` as tension. Compressive normal stress (`sigma_perp < 0`) enters the equivalent stress check and does not trigger the `0.9 f_u / gamma_M2` tensile cap.',
        ],
      },
      {
        kind: 'subheading',
        text: 'Three separate verification judgments',
      },
      {
        kind: 'paragraph',
        text: 'CalculationSourceObject keeps three verification judgments separate so automation never substitutes for engineering sign-off:',
      },
      {
        kind: 'list',
        ordered: true,
        items: [
          'Source-to-document consistency. `@cs-object/core` independently parses and evaluates the documented formulas and checks that rendered reports match the Python execution without layout defects.',
          'Independent numerical reference agreement. Optional `reference.json` fixtures compare computed symbols against independently derived analytical values.',
          'Human engineering approval. A qualified structural engineer must review inputs, boundary conditions, load combinations, National Annex settings, and outputs before design, fabrication, or construction use.',
        ],
      },
    ],
    matchCatalog: (report) =>
      report.id === 'en1993-elastic-constants' ||
      report.id === 'en1993-national-annex' ||
      report.id === 'en1993-hot-formed-i-summary',
  },
  {
    number: 2,
    id: 'materials-and-ndps',
    title: 'Materials and National Annex parameters',
    standards: [
      'BS EN 1993-1-1 Cl. 3.2 & 6.1',
      'BS EN 10025-2/-3/-4',
      'BS EN 10210-1',
      'BS EN 10219-1',
      'BS EN 1993-1-6',
      'BS EN 1993-1-8',
    ],
    blocks: [
      {
        kind: 'paragraph',
        text: 'Fixed physical constants for structural carbon steel come from BS EN 1993-1-1 Cl. 3.2.6 and BS EN 1991-1-1 Table A.4: modulus of elasticity `E = 210,000 N/mm^2`, Poisson ratio `nu = 0.3`, derived shear modulus `G = E / (2(1 + nu)) = 80,769.23 N/mm^2`, mass density `rho = 7850 kg/m^3`, and linear thermal expansion coefficient `alpha_th = 12 x 10^-6 /K` for temperatures up to 100 °C.',
      },
      {
        kind: 'subheading',
        text: 'Thickness-stepped steel strengths',
      },
      {
        kind: 'list',
        items: [
          'Open rolled sections and plates follow BS EN 10025-2:2019 (Table 6), BS EN 10025-3:2019 (normalized N and NL, Table 4), and BS EN 10025-4:2019 (thermomechanical M and ML, Table 4) across nominal grades S235, S275, S355, S420, and S460 for thicknesses up to 150 mm. Part 2 excludes S420 and restricts S460 to long products with `3 <= t <= 150 mm`. S235 appears in Part 2 only.',
          'Structural hollow sections follow BS EN 10210-1:2006 (hot-finished up to 65 mm, non-alloy JRH/J0H/J2H/K2H and normalized NH/NLH) and BS EN 10219-1:2006 (cold-formed up to 40 mm, non-alloy, NH/NLH, and thermomechanical MH/MLH). Cold-formed modules use basic yield strength `f_yb` and exclude EN 1993-1-3 average corner yield enhancement `f_ya`.',
          'For rolled and welded profiles with distinct web and flange thicknesses, each element evaluates its own thickness-stepped yield strength, and member checks use the governing minimum where required by clause scope.',
        ],
      },
      {
        kind: 'subheading',
        text: 'National Annex parameters (UK NA default versus CEN recommended)',
      },
      {
        kind: 'paragraph',
        text: 'Every member calculation accepts a `national_annex` selector (`1` for UK National Annex default, `2` for CEN Recommended). The table below summarizes the Nationally Determined Parameters: `en1993-national-annex` supplies the general and rolled/hollow NDPs, while the welded UK NA.2.17(b) LTB parameters (`0.2` / `1.0`) are documented there and applied in `welded_i/bending_ltb.cso.py`:',
      },
      {
        kind: 'table',
        headers: [
          'Parameter',
          'UK NA (default)',
          'CEN recommended',
          'Governing clause',
        ],
        rows: [
          [
            '`gamma_M0`',
            '`1.0`',
            '`1.0`',
            'EN 1993-1-1 Cl. 6.1(1) and UK NA.2.15',
          ],
          [
            '`gamma_M1`',
            '`1.0`',
            '`1.0`',
            'EN 1993-1-1 Cl. 6.1(1) and UK NA.2.15',
          ],
          [
            '`gamma_M2` (tension fracture)',
            '`1.1`',
            '`1.25`',
            'EN 1993-1-1 Cl. 6.1(1) and UK NA.2.15',
          ],
          [
            '`gamma_M1,sh` (Class 4 shells)',
            '`1.1`',
            '`1.1`',
            'EN 1993-1-6 Cl. 8.5.2(2) minimum',
          ],
          [
            '`gamma_M2,conn` (bolts, welds, bearing)',
            '`1.25`',
            '`1.25`',
            'EN 1993-1-8 Table 2.1 and UK NA Table NA.1',
          ],
          [
            '`gamma_M3` (ULS Cat C slip)',
            '`1.25`',
            '`1.25`',
            'EN 1993-1-8 Table 2.1 and UK NA Table NA.1',
          ],
          [
            '`gamma_M3,ser` (SLS Cat B slip)',
            '`1.1`',
            '`1.1`',
            'EN 1993-1-8 Table 2.1 and UK NA Table NA.1',
          ],
          [
            '`lambda_bar_LT,0` (rolled and hollow)',
            '`0.4`',
            '`0.4`',
            'EN 1993-1-1 Cl. 6.3.2.3(1) and UK NA.2.17(a)',
          ],
          [
            '`beta_LT` (rolled and hollow)',
            '`0.75`',
            '`0.75`',
            'EN 1993-1-1 Cl. 6.3.2.3(1) and UK NA.2.17(a)',
          ],
          [
            '`lambda_bar_LT,0` (welded I/H)',
            '`0.2`',
            '`0.4`',
            'UK NA.2.17(b) versus CEN Cl. 6.3.2.3',
          ],
          [
            '`beta_LT` (welded I/H)',
            '`1.0`',
            '`0.75`',
            'UK NA.2.17(b) versus CEN Cl. 6.3.2.3',
          ],
        ],
      },
    ],
    matchCatalog: (report) =>
      hasTag(report, 'material') || hasTag(report, 'national-annex'),
  },
  {
    number: 3,
    id: 'section-geometry',
    title: 'Section geometry and property formulations',
    standards: [
      'BS EN 1993-1-1 Cl. 6.2.6(3)',
      'BS EN 10365',
      'BS EN 10210-2',
      'BS EN 10219-2',
      'BS EN 10056-1',
    ],
    blocks: [
      {
        kind: 'paragraph',
        text: 'Gross cross-section modules derive every geometric property from nominal profile dimensions with no external lookup tables. Pure geometric modules exclude fixed material constants except `rho_st = 7850 kg/m^3` for mass per unit length.',
      },
      {
        kind: 'subheading',
        text: 'Root fillet spandrels and three-region plastic neutral axis',
      },
      {
        kind: 'list',
        items: [
          'Each quarter-circle root fillet of radius `r` adds spandrel area `A_r = r^2 (1 - pi / 4)`. Its centroid sits at `0.2234 r` from the tangent face (`0.7766 r` from the concave arc centre).',
          'For monosymmetric profiles such as channels and split tees, the minor-axis or major-axis plastic neutral axis (PNA) can fall in the flange, inside the concave root-fillet zone, or in the web. The shared primitive `geometry-fillet-zone-pna` integrates the exact section width `w(u) = t_s + 2 r - 2 sqrt(2 r u - u^2)` and swept first moment `u w(u)` across `[0, u]` and solves `A(u) = A_req` in six clamped Newton-Raphson updates.',
        ],
      },
      {
        kind: 'subheading',
        text: 'Torsional constant I_T and warping constant I_w',
      },
      {
        kind: 'list',
        items: [
          'Open hot-rolled sections compute St Venant torsion `I_T` by summing thin-rectangle terms `(1/3) b t^3` with the El Darwish and Johnston (1965) web-flange junction term `alpha_1 D_1^4`, where `D_1` is the inscribed junction circle diameter. That regression is calibrated for `t_w <= t_f` and `r / t_f <= 1.0`. Outside that domain it overpredicts `I_T`.',
          'Doubly symmetric rolled and welded I- and H-sections use the exact thin-walled Vlasov flange warping constant `I_w = t_f b^3 (h - t_f)^2 / 24` rather than the full-`I_z` approximation.',
          'Closed circular tubes use `I_T = 2 I_y` and `I_w = 0`. Closed rectangular and square hollow sections use Bredt thin-walled closed-cell torsion with rounded corners. Single angles have `I_w = 0` about their heel shear centre.',
        ],
      },
      {
        kind: 'subheading',
        text: 'Hollow section corners and rounded angle toes',
      },
      {
        kind: 'list',
        items: [
          'Hot-finished SHS and RHS (EN 10210-2 Annex B) use fixed corner radii `r_out = 1.5 t` and `r_in = 1.0 t`. Cold-formed SHS and RHS (EN 10219-2 Annex B) step concentric radii by wall thickness: `r_out = 2.0 t, r_in = 1.0 t` for `t <= 6 mm`; `r_out = 2.5 t, r_in = 1.5 t` for `6 < t <= 10 mm`; and `r_out = 3.0 t, r_in = 2.0 t` for `t > 10 mm`.',
          'Flat wall slenderness for SHS and RHS uses `c = h - 3 t` per EN 1993-1-1 Table 5.2, which stays conservative relative to `h - 2 r_out` on cold-formed tubes.',
          'Hot-rolled equal and unequal leg angles model both inner root fillet `r_1` and inner toe rounding `r_2`. When a Class 4 angle trims an ineffective tip strip of width `b_s`, `geometry-angle-toe-strip` subtracts the exact quarter-circle overlap `u_toe = min(b_s, r_toe)` so effective area and second moments stay exact.',
        ],
      },
      {
        kind: 'subheading',
        text: 'Shear area A_v,z per Cl. 6.2.6(3)',
      },
      {
        kind: 'table',
        headers: [
          'Profile family',
          'Shear area formula (`A_v,z` parallel to web)',
          'Reference',
        ],
        rows: [
          [
            'Hot-rolled I and H sections',
            '`max(A - 2 b t_f + (t_w + 2 r) t_f, h_w t_w)` (with `eta = 1.0`)',
            'EN 1993-1-1 Cl. 6.2.6(3)(a)',
          ],
          [
            'Parallel flange channels (PFC)',
            '`A - 2 b t_f + (t_w + r) t_f`',
            'EN 1993-1-1 Cl. 6.2.6(3)(b)',
          ],
          [
            'Welded I and H sections',
            '`h_w t_w` (with conservative `eta = 1.0`)',
            'EN 1993-1-1 Cl. 6.2.6(3)(d)',
          ],
          [
            'SHS and RHS (loaded parallel to depth `h`)',
            '`A h / (b + h)`',
            'EN 1993-1-1 Cl. 6.2.6(3)(f)',
          ],
          [
            'Circular hollow sections (CHS)',
            '`2 A / pi`',
            'EN 1993-1-1 Cl. 6.2.6(3)(g)',
          ],
          [
            'Rolled equal and unequal leg angles',
            '`h t` (single-leg gross area)',
            'Nominal engineering convention',
          ],
        ],
      },
    ],
    matchCatalog: (report) =>
      report.group === 'EN 1993 · Sections' ||
      report.id === 'geometry-fillet-zone-pna' ||
      report.id === 'geometry-angle-toe-strip',
  },
  {
    number: 4,
    id: 'classification-and-class-4',
    title: 'Cross-section classification and Class 4 effective properties',
    standards: [
      'BS EN 1993-1-1 Table 5.2',
      'BS EN 1993-1-5 Cl. 4.3 & 4.4',
      'BS EN 1993-1-6:2007 Annex D',
    ],
    blocks: [
      {
        kind: 'paragraph',
        text: 'EN 1993-1-1 Table 5.2 assigns every compression element to Class 1 (plastic with rotation capacity), Class 2 (compact plastic resistance), Class 3 (semi-compact elastic yield), or Class 4 (local buckling before yield). The governing cross-section class is the highest class among its compressed parts and is returned as a single integer `section_class` from `1` to `4`.',
      },
      {
        kind: 'subheading',
        text: 'Table 5.2 slenderness factor and plate limits',
      },
      {
        kind: 'list',
        items: [
          'Material factor `epsilon = sqrt(235 / f_y)` scales every flat element limit (`f_y` in `N/mm^2`).',
          'For circular hollow sections, Table 5.2 (sheet 3) classifies `d / t` against `50 epsilon^2` (Class 1), `70 epsilon^2` (Class 2), and `90 epsilon^2` (Class 3). Sections above `90 epsilon^2` are Class 4.',
          'For welded I-sections, flat widths deduct the fillet weld leg `sqrt(2) a_w` on each side of the junction: `c_w = h - 2 t_f - 2 sqrt(2) a_w` and `c_f = (b - t_w) / 2 - sqrt(2) a_w`.',
        ],
      },
      {
        kind: 'subheading',
        text: 'EN 1993-1-5 Cl. 4.4 effective width method',
      },
      {
        kind: 'list',
        items: [
          'Non-dimensional plate slenderness is `lambda_bar_p = (c / t) / (28.4 epsilon sqrt(k_sigma))`.',
          'Internal compression elements use Table 4.1 buckling factors `k_sigma` across `-3 <= psi <= 1`, full-effectiveness plateau `lambda_bar_p,lim = 0.5 + sqrt(0.085 - 0.055 psi)`, and Winter reduction `rho = (lambda_bar_p - 0.055 (3 + psi)) / lambda_bar_p^2 <= 1.0`. Effective width `b_eff = rho c` (for `psi >= 0`) or `rho c / (1 - psi)` (for `psi < 0`) splits into edge strips `b_e1` and `b_e2`.',
          'Outstand compression elements use Table 4.2 buckling factors for tip-compressed (`1 >= psi >= -3`) or root-compressed (`1 >= psi >= -1`) modes, plateau `lambda_bar_p,lim = 0.748`, and `rho = (lambda_bar_p - 0.188) / lambda_bar_p^2 <= 1.0`.',
        ],
      },
      {
        kind: 'subheading',
        text: 'Class 4 pure bending procedure (EN 1993-1-5 Cl. 4.3(4))',
      },
      {
        kind: 'paragraph',
        text: 'Class 4 bending modules follow the explicit single-pass Cl. 4.3(4) sequence. First, reduce the compression flange using its gross stress distribution. Second, locate the shifted elastic neutral axis from the effective compression flange and the gross web to evaluate the web stress ratio `psi`. Third, reduce the web using that `psi` and compute the final effective second moment `I_eff` and minimum effective section modulus `W_eff`.',
      },
      {
        kind: 'subheading',
        text: 'Tubular Class 4 shell buckling (CHS and EHS)',
      },
      {
        kind: 'list',
        items: [
          'Class 4 circular hollow sections use EN 1993-1-6:2007 Annex D meridional shell buckling on mean radius `r_m = (d - t) / 2`. The length parameter `omega = L_sh / sqrt(r_m t)`, boundary factor `C_xb` (`1`, `3`, or `6`), and fabrication quality class `Q` (`16` Class C, `25` Class B, `40` Class A) determine elastic critical stress `sigma_x,Rcr`, shell slenderness `lambda_bar_x`, and reduction factor `chi_x`. Class 4 shell checks apply `gamma_M1,sh = 1.1` rather than `gamma_M0`.',
          'Elliptical hollow sections in uniform compression map onto the Chan and Gardner equivalent circular diameter `D_e,c = h^2 / b` (curvature radius at the flattest point on the minor axis). When `h = b`, `D_e,c` reduces exactly to `d`, recovering the CHS formulation.',
        ],
      },
    ],
    matchCatalog: (report) =>
      report.group === 'EN 1993 · Effective Compression' ||
      report.group === 'EN 1993 · Effective Bending' ||
      hasTag(report, 'plate-buckling'),
  },
  {
    number: 5,
    id: 'compression-and-buckling',
    title: 'Axial compression and buckling',
    standards: [
      'BS EN 1993-1-1 Cl. 6.2.4, 6.3.1 & Annex BB.1.2',
      'BS EN 1993-1-1 Tables 6.1, 6.2 & 6.9',
    ],
    blocks: [
      {
        kind: 'paragraph',
        text: 'Design cross-section compression resistance per Cl. 6.2.4 is `N_c,Rd = A f_y / gamma_M0` for Classes 1 to 3 and `A_eff f_y / gamma_M0` for Class 4 plated sections (or `chi_x A f_y / gamma_M1,sh` for Class 4 shells).',
      },
      {
        kind: 'subheading',
        text: 'Perry-Robertson buckling curves (Cl. 6.3.1.2)',
      },
      {
        kind: 'paragraph',
        text: 'Member flexural buckling resistance is `N_b,Rd = chi A_eff f_y / gamma_M1` (with `A_eff = A` for Classes 1 to 3). From Euler critical load `N_cr = pi^2 E I / L_cr^2` and relative slenderness `lambda_bar = sqrt(A_eff f_y / N_cr)`, Cl. 6.3.1.2 Eq. (6.49) computes `Phi = 0.5 [1 + alpha (lambda_bar - 0.2) + lambda_bar^2]` and `chi = 1 / (Phi + sqrt(Phi^2 - lambda_bar^2)) <= 1.0`. On the plateau `lambda_bar <= 0.2`, buckling effects are ignored and `chi = 1.0`.',
      },
      {
        kind: 'table',
        headers: [
          'Buckling curve',
          'Table 6.1 imperfection factor `alpha`',
          'Typical Table 6.2 section assignments',
        ],
        rows: [
          [
            '`a0`',
            '`0.13`',
            'S460 hot-finished hollow sections; S460 rolled I/H (`h/b > 1.2`, `t_f <= 40 mm`)',
          ],
          [
            '`a`',
            '`0.21`',
            'Hot-finished hollow sections (S235 to S420); rolled I/H major axis (`h/b > 1.2`, `t_f <= 40 mm`)',
          ],
          [
            '`b`',
            '`0.34`',
            'Rolled I/H minor axis (`h/b > 1.2`, `t_f <= 40 mm`), welded I/H major axis (`t_f <= 40 mm`), single angles',
          ],
          [
            '`c`',
            '`0.49`',
            'Cold-formed hollow sections, channels (PFC), split tees, back-to-back angles, welded I/H minor axis (`t_f <= 40 mm`)',
          ],
          [
            '`d`',
            '`0.76`',
            'Thick rolled I/H (`t_f > 100 mm`, S235 to S420) and thick welded I/H (`t_f > 40 mm`) minor axis',
          ],
        ],
      },
      {
        kind: 'subheading',
        text: 'Torsional and monosymmetric torsional-flexural buckling (Cl. 6.3.1.4)',
      },
      {
        kind: 'paragraph',
        text: 'Open profiles with low torsional stiffness or a centroid-to-shear-centre offset `e_sc` check pure torsional buckling `N_cr,T = (1 / i_0^2) (G I_T + pi^2 E I_w / L_cr,T^2)` where `i_0^2 = i_1^2 + i_2^2 + e_sc^2`. For monosymmetric profiles (channels, tees, equal angles, and back-to-back angles), flexural buckling about the symmetry axis couples with torsion through the quadratic root `N_cr,TF`, evaluated on the Table 6.2 minor-axis buckling curve.',
      },
      {
        kind: 'subheading',
        text: 'Eccentrically connected and built-up strut assemblies',
      },
      {
        kind: 'list',
        items: [
          'One-leg-connected angles in triangulated structures (Annex BB.1.2): for web members connected through one leg by welds or at least two bolts with adequate chord fixity, buckling uses curve `b` (`alpha = 0.34`) with effective slendernesses `lambda_bar_eff,v = 0.35 + 0.7 lambda_bar_v`, `lambda_bar_eff,y = 0.50 + 0.7 lambda_bar_y`, and `lambda_bar_eff,z = 0.50 + 0.7 lambda_bar_z`. Single-bolt connections fall outside Annex BB.1.2(1B) and require explicit eccentric interaction checks.',
          'Web-connected parallel flange channels (PFC): load applied along the web mid-plane creates minor-axis eccentricity `e_web = |C_y,eff - t_w / 2|` and uniform moment `M_z,Ed = N_Ed e_web` (`C_mz = 1.0`). The module solves Cl. 6.3.3 Eqs. (6.61) and (6.62) in closed form with Annex B Table B.1 factors on curve `c`.',
          'Closely spaced back-to-back angles: pairs with packing gap `s_t <= 3 t` and interconnection spacing `s_conn <= 15 i_v` (Table 6.9) act as a single compound strut checked on curve `c` for `y-y`, `z-z`, and coupled `z-z` torsional-flexural modes.',
        ],
      },
    ],
    matchCatalog: (report) =>
      report.group === 'EN 1993 · Compression Capacity' ||
      report.id === 'en1993-perry-robertson-buckling' ||
      report.id === 'en1993-flexural-buckling-member' ||
      report.id === 'en1993-torsional-flexural-buckling',
  },
  {
    number: 6,
    id: 'bending-and-ltb',
    title: 'Bending and lateral-torsional buckling',
    standards: ['BS EN 1993-1-1 Cl. 6.2.5, 6.2.8 & 6.3.2', 'UK NA.2.17'],
    blocks: [
      {
        kind: 'paragraph',
        text: 'Uniaxial cross-section bending resistance per Cl. 6.2.5 is `M_c,Rd = W_pl f_y / gamma_M0` for Classes 1 and 2, `W_el,min f_y / gamma_M0` for Class 3, and `W_eff,min f_y / gamma_M0` for Class 4.',
      },
      {
        kind: 'subheading',
        text: 'High-shear bending reduction (Cl. 6.2.8)',
      },
      {
        kind: 'paragraph',
        text: 'Shear does not reduce bending resistance when `V_Ed <= 0.5 V_pl,Rd`. Above half the plastic shear resistance, `rho_V = (2 V_Ed / V_pl,Rd - 1)^2` reduces web yield strength to `(1 - rho_V) f_y`. For Class 1 and 2 doubly symmetric I- and H-sections, Eq. (6.30) evaluates `M_y,V,Rd = [W_pl,y - rho_V A_w^2 / (4 t_w)] f_y / gamma_M0`. For Class 3 and 4 sections, modules apply the conservative full-section factor `(1 - rho_V)`.',
      },
      {
        kind: 'subheading',
        text: 'Elastic critical moment M_cr',
      },
      {
        kind: 'paragraph',
        text: 'For uniform doubly symmetric beams with transverse load at the shear centre (`C_2 = z_g = 0`), the elastic critical moment is `M_cr = C_1 (pi^2 E I_z / (k L_LT)^2) sqrt((k / k_w)^2 (I_w / I_z) + (k L_LT)^2 G I_T / (pi^2 E I_z))`. Here `C_1` accounts for the bending moment diagram shape, `k` is the lateral bending end-restraint factor (`1.0` fork supports, `0.5` full fixity), and `k_w` is the warping restraint factor (`1.0` free warping). Closed hollow sections set `I_w = 0`.',
      },
      {
        kind: 'subheading',
        text: 'Lateral-torsional buckling curves and UK NA.2.17 bands',
      },
      {
        kind: 'paragraph',
        text: 'Non-dimensional LTB slenderness is `lambda_bar_LT = sqrt(W_y f_y / M_cr)`, and design buckling resistance moment is `M_b,Rd = chi_LT,mod W_y f_y / gamma_M1`. Modules support both Cl. 6.3.2.2 (general case: plateau `0.2`, `beta_LT = 1.0`, `f_LT = 1.0`) and Cl. 6.3.2.3 (rolled and equivalent welded case with moment-distribution factor `f_LT = min(1.0, 1 - 0.5 (1 - k_c) [1 - 2 (lambda_bar_LT - 0.8)^2])` and `chi_LT,mod = min(chi_LT / f_LT, 1.0, 1 / lambda_bar_LT^2)`).',
      },
      {
        kind: 'table',
        headers: [
          'Section and Annex',
          '`h / b` band',
          'Curve (`alpha_LT`)',
          'Plateau `lambda_bar_LT,0` and `beta_LT`',
        ],
        rows: [
          [
            'Rolled I/H, UK NA.2.17(a)',
            '`h / b <= 2.0`',
            '`b` (`0.34`)',
            '`0.4`, `0.75`',
          ],
          [
            'Rolled I/H, UK NA.2.17(a)',
            '`2.0 < h / b <= 3.1`',
            '`c` (`0.49`)',
            '`0.4`, `0.75`',
          ],
          [
            'Rolled I/H, UK NA.2.17(a)',
            '`h / b > 3.1`',
            '`d` (`0.76`)',
            '`0.4`, `0.75`',
          ],
          [
            'Rolled I/H, CEN Table 6.5',
            '`h / b <= 2.0` / `h / b > 2.0`',
            '`b` (`0.34`) / `c` (`0.49`)',
            '`0.4`, `0.75`',
          ],
          [
            'Welded I/H, UK NA.2.17(b)',
            '`h / b <= 2.0` / `2.0 < h / b <= 3.1`',
            '`c` (`0.49`) / `d` (`0.76`)',
            '`0.2`, `1.0` (falls back to Cl. 6.3.2.2 for `h / b > 3.1`)',
          ],
          [
            'Welded I/H, CEN Table 6.5',
            '`h / b <= 2.0` / `h / b > 2.0`',
            '`c` (`0.49`) / `d` (`0.76`)',
            '`0.4`, `0.75`',
          ],
          [
            'General case (Cl. 6.3.2.2 Table 6.4)',
            'Rolled `<= 2` / `> 2`; welded `<= 2` / `> 2`',
            '`a` / `b`; `c` / `d`',
            '`0.2`, `1.0` (`f_LT = 1.0`)',
          ],
        ],
      },
    ],
    matchCatalog: (report) =>
      report.group === 'EN 1993 · Bending & LTB' ||
      report.id === 'en1993-bending-resistance' ||
      report.id === 'en1993-elastic-critical-moment' ||
      report.id === 'en1993-lateral-torsional-buckling' ||
      report.id.endsWith('-beam-check'),
  },
  {
    number: 7,
    id: 'shear-and-transverse-force',
    title: 'Shear and transverse web force resistance',
    standards: [
      'BS EN 1993-1-1 Cl. 6.2.6 & 6.2.8',
      'BS EN 1993-1-5 Cl. 5.1 & Cl. 6',
    ],
    blocks: [
      {
        kind: 'subheading',
        text: 'Plastic shear resistance and web shear-buckling exemption',
      },
      {
        kind: 'list',
        items: [
          'In the absence of torsion, plastic shear resistance per EN 1993-1-1 Cl. 6.2.6 Eq. (6.18) is `V_pl,Rd = A_v (f_y / sqrt(3)) / gamma_M0`.',
          'Unstiffened flat webs require no shear-buckling verification when clear web slenderness satisfies `h_w / t_w <= 72 epsilon / eta` (EN 1993-1-1 Cl. 6.2.6(6) and EN 1993-1-5 Cl. 5.1(2)). Library defaults use conservative `eta = 1.0`; EN 1993-1-5 allows up to `1.2` for grades up to S460.',
          'For circular hollow sections (`h_w = 0`), flat-web slenderness does not apply and cylindrical shell shear buckling follows EN 1993-1-6.',
        ],
      },
      {
        kind: 'subheading',
        text: 'Unstiffened open-web resistance to concentrated transverse forces (EN 1993-1-5 Cl. 6)',
      },
      {
        kind: 'paragraph',
        text: 'For unstiffened I-, H-, and channel webs restrained laterally at the loaded flange, design resistance to concentrated patch loads is `F_Rd = f_yw L_eff t_w / gamma_M1`, where `L_eff = chi_F l_y`, `chi_F = min(0.5 / lambda_bar_F, 1.0)`, `lambda_bar_F = sqrt(l_y t_w f_yw / F_cr)`, and `F_cr = 0.9 k_F E t_w^3 / h_w`. Effective stiff bearing length is capped at `s_s,eff = min(s_s, h_w)` per Cl. 6.3(1).',
      },
      {
        kind: 'table',
        headers: [
          'Load application type (Fig. 6.1)',
          'Buckling coefficient `k_F`',
          'Effective loaded length `l_y`',
        ],
        rows: [
          [
            'Type (a): load on one flange, resisted by web shear',
            '`6 + 2 (h_w / a)^2`',
            '`min(s_s,eff + 2 t_f (1 + sqrt(m_1 + m_2)), a)`',
          ],
          [
            'Type (b): opposing loads on both flanges',
            '`3.5 + 2 (h_w / a)^2`',
            '`min(s_s,eff + 2 t_f (1 + sqrt(m_1 + m_2)), a)`',
          ],
          [
            'Type (c): load near an unstiffened member end (distance `c`)',
            '`min(2 + 6 (s_s,eff + c) / h_w, 6)`',
            'Minimum of Type (a)/(b) Eq. (6.10) and end-dispersion Eqs. (6.11) and (6.12) using `l_e`',
          ],
        ],
      },
      {
        kind: 'paragraph',
        text: 'Flange parameter `m_1 = f_yf b_f / (f_yw t_w)` and web parameter `m_2 = 0.02 (h_w / t_f)^2` follow the two-pass Cl. 6.5(1) rule: `m_2` is active when the trial slenderness exceeds `0.5` and set to zero otherwise.',
      },
    ],
    matchCatalog: (report) =>
      report.group === 'EN 1993 · Shear & Web Force' ||
      report.id === 'en1993-shear-resistance' ||
      report.id === 'en1993-web-transverse-force',
  },
  {
    number: 8,
    id: 'axial-tension',
    title: 'Axial tension resistance',
    standards: [
      'BS EN 1993-1-1 Cl. 6.2.3',
      'BS EN 1993-1-8 Cl. 3.10.3 & Table 3.8',
    ],
    blocks: [
      {
        kind: 'paragraph',
        text: 'Concentric axial tension resistance per EN 1993-1-1 Cl. 6.2.3 is the lesser of gross plastic yielding and net-section fracture at fastener holes: `N_t,Rd = min(N_pl,Rd, N_u,Rd)`.',
      },
      {
        kind: 'list',
        items: [
          'Gross plastic resistance (Eq. 6.6): `N_pl,Rd = A f_y / gamma_M0`.',
          'Net-section ultimate resistance (Eq. 6.7): `N_u,Rd = 0.9 A_net f_u / gamma_M2`, where `gamma_M2 = 1.1` under UK NA.2.15 and `1.25` under CEN recommended values.',
          'Category C slip-resistant preloaded connections (Cl. 6.2.3(4)) and block tearing (EN 1993-1-8 Cl. 3.10.2) are checked separately.',
        ],
      },
      {
        kind: 'subheading',
        text: 'Single-leg bolted angles (EN 1993-1-8 Cl. 3.10.3)',
      },
      {
        kind: 'paragraph',
        text: 'An angle connected by one leg carries tension eccentrically. EN 1993-1-8 Cl. 3.10.3(2) allows checking the member as concentrically loaded with a reduced net-section resistance using `gamma_M2,conn = 1.25`:',
      },
      {
        kind: 'list',
        items: [
          '1 bolt: `N_u,Rd = 2.0 (e_2 - 0.5 d_0) t f_u / gamma_M2,conn`.',
          '2 bolts in one line: `N_u,Rd = beta_2 A_net f_u / gamma_M2,conn`, where `beta_2` interpolates linearly from `0.4` at `p_1 <= 2.5 d_0` to `0.7` at `p_1 >= 5.0 d_0` (Table 3.8).',
          '3 or more bolts in one line: `N_u,Rd = beta_3 A_net f_u / gamma_M2,conn`, where `beta_3` interpolates linearly from `0.5` at `p_1 <= 2.5 d_0` to `0.7` at `p_1 >= 5.0 d_0` (Table 3.8).',
        ],
      },
    ],
    matchCatalog: (report) =>
      report.group === 'EN 1993 · Tension Capacity' ||
      report.id === 'en1993-tension-resistance',
  },
  {
    number: 9,
    id: 'combined-interaction',
    title: 'Combined axial force and biaxial bending',
    standards: ['BS EN 1993-1-1 Cl. 6.2.9, Cl. 6.3.3 & Annex B'],
    blocks: [
      {
        kind: 'subheading',
        text: 'Cross-section interaction (Cl. 6.2.9, Classes 1 to 3)',
      },
      {
        kind: 'paragraph',
        text: 'With axial utilization `n = N_Ed / N_Rd`, Class 1 and 2 doubly symmetric sections compute reduced uniaxial plastic bending resistances `M_N,y,Rd` and `M_N,z,Rd` before evaluating the biaxial envelope `(M_y,Ed / M_N,y,Rd)^alpha + (M_z,Ed / M_N,z,Rd)^beta <= 1.0` (Eq. 6.41). Class 3 sections and monosymmetric open sections (channels) use the conservative linear check `N_Ed / N_Rd + M_y,Ed / M_c,y,Rd + M_z,Ed / M_c,z,Rd <= 1.0` (Cl. 6.2.1(7) and Cl. 6.2.9.2).',
      },
      {
        kind: 'table',
        headers: [
          'Class 1 and 2 profile family',
          'Reduced uniaxial moments (`a_w, a_f <= 0.5`)',
          'Biaxial exponents `alpha`, `beta`',
        ],
        rows: [
          [
            'Doubly symmetric I and H sections',
            '`M_N,y,Rd = min(M_pl,y,Rd (1 - n) / (1 - 0.5 a_w), M_pl,y,Rd)`; `M_N,z,Rd = M_pl,z,Rd` for `n <= a_w` else `M_pl,z,Rd [1 - ((n - a_w) / (1 - a_w))^2]`',
            '`alpha = 2`, `beta = max(5 n, 1)`',
          ],
          [
            'Circular hollow sections (CHS)',
            '`M_N,y,Rd = M_N,z,Rd = M_pl,Rd (1 - n^1.7)`',
            '`alpha = 2`, `beta = 2`',
          ],
          [
            'Rectangular and square hollow sections (RHS and SHS)',
            '`M_N,y,Rd` uses `a_w = min((A - 2 b t) / A, 0.5)`; `M_N,z,Rd` uses `a_f = min((A - 2 h t) / A, 0.5)`',
            '`alpha = beta = min(1.66 / (1 - 1.13 n^2), 6.0)`',
          ],
        ],
      },
      {
        kind: 'subheading',
        text: 'Member buckling interaction (Cl. 6.3.3 Annex B Method 2)',
      },
      {
        kind: 'paragraph',
        text: 'Uniform Class 1 to 3 members under compression and biaxial bending satisfy both Cl. 6.3.3 interaction equations using Annex B (Method 2) Tables B.1 and B.2:',
      },
      {
        kind: 'list',
        items: [
          'Eq. (6.61): `N_Ed / N_b,y,Rd + k_yy (M_y,Ed / M_b,y,Rd) + k_yz (M_z,Ed / M_z,b,Rd) <= 1.0`.',
          'Eq. (6.62): `N_Ed / N_b,z,Rd + k_zy (M_y,Ed / M_b,y,Rd) + k_zz (M_z,Ed / M_z,b,Rd) <= 1.0`.',
          'Members not susceptible to torsional deformations (closed hollow sections and laterally restrained beams) use Table B.1 with `chi_LT = 1.0` (`k_zy = 0.6 k_yy` for Class 1 and 2; `0.8 k_yy` for Class 3). Torsionally susceptible open members use Table B.2 with equivalent uniform moment factors `C_my`, `C_mz`, and `C_mLT`.',
          'Method 1 (Annex A) and Class 4 centroid-shift moments `Delta M_Ed = N_Ed e_N` are outside the current Cl. 6.3.3 module scope.',
        ],
      },
    ],
    matchCatalog: (report) =>
      report.group === 'EN 1993 · Combined Interaction' ||
      report.id === 'en1993-interaction-cross-section' ||
      report.id === 'en1993-interaction-member-annex-b' ||
      report.id.endsWith('-beam-column-check'),
  },
  {
    number: 10,
    id: 'connections-bolts-and-welds',
    title: 'Connections: bolts and welds (EN 1993-1-8)',
    standards: [
      'BS EN 1993-1-8 Cl. 3.6, 3.9 & 4.5.3',
      'BS EN 1993-1-8 Tables 3.1, 3.3, 3.4, 3.6, 3.7 & 4.1',
    ],
    blocks: [
      {
        kind: 'subheading',
        text: 'Non-preloaded bolts (Cl. 3.6 Table 3.4)',
      },
      {
        kind: 'paragraph',
        text: 'Non-preloaded fastener checks cover Property Classes 4.6, 5.6, 8.8, and 10.9 (Table 3.1) in standard round holes meeting Table 3.3 minimums (`e_1 >= 1.2 d_0`, `e_2 >= 1.2 d_0`, `p_1 >= 2.2 d_0`, `p_2 >= 2.4 d_0`) with `gamma_M2,conn = 1.25`:',
      },
      {
        kind: 'list',
        items: [
          'Shear per active plane: `F_v,Rd,1 = alpha_v f_ub A_v / gamma_M2`, where `alpha_v = 0.6` (or `0.5` for Class 10.9 with shear plane in threads) and `A_v` is tensile stress area `A_s` in threads or gross shank area `pi d_b^2 / 4` in the unthreaded shank.',
          'Tension: `F_t,Rd = k_2 f_ub A_s / gamma_M2`, with `k_2 = 0.9` for hexagonal heads and `0.63` for countersunk bolts.',
          'Plate bearing and punching shear: `F_b,Rd = k_1 alpha_b f_u d_b t_p / gamma_M2` and `B_p,Rd = 0.6 pi d_m t_p f_u / gamma_M2`.',
          'Combined shear and tension interaction: `F_v,Ed / F_v,Rd + F_t,Ed / (1.4 F_t,Rd) <= 1.0`.',
        ],
      },
      {
        kind: 'subheading',
        text: 'Preloaded HSFG bolts (Cl. 3.9 Categories B and C)',
      },
      {
        kind: 'list',
        items: [
          'EN 14399 Class 8.8 and 10.9 assemblies use design preload `F_p,C = 0.7 f_ub A_s` (Eq. 3.7).',
          'Pure-shear slip resistance is `F_s,Rd = k_s n_f mu_f F_p,C / gamma_M3` at ULS (Category C, `gamma_M3 = 1.25`) and `F_s,Rd,ser` at SLS (Category B, `gamma_M3,ser = 1.1`). Hole factors `k_s` follow Table 3.6 (`1.0` normal, `0.85` oversized or short slotted perpendicular, `0.76` short slotted parallel, `0.70` long slotted perpendicular, `0.63` long slotted parallel). Friction classes A to D use `mu_f = 0.5, 0.4, 0.3, 0.2` (Table 3.7).',
          'Under co-existing tension `F_t,Ed` (Cl. 3.9.2 Eqs. 3.8a and 3.8b), remaining clamping force reduces to `max(0, F_p,C - 0.8 F_t,Ed)`. Companion ULS shear, bearing, tension, and net-section checks per Table 3.2 remain required.',
        ],
      },
      {
        kind: 'subheading',
        text: 'Fillet welds (Cl. 4.5.3 and Table 4.1)',
      },
      {
        kind: 'paragraph',
        text: 'Structural fillet welds require effective throat thickness `a_w >= 3 mm` (Cl. 4.5.2(2)), `gamma_M2,conn = 1.25`, and Table 4.1 correlation factor `beta_w` (`0.80` for S235, `0.85` for S275, `0.90` for S355, `1.00` for S420 and S460):',
      },
      {
        kind: 'list',
        items: [
          'Simplified method (Cl. 4.5.3.3): design shear strength `f_vw,d = (f_u / sqrt(3)) / (beta_w gamma_M2)` and resistance per unit length `F_w,Rd = f_vw,d a_w`.',
          'Directional method (Cl. 4.5.3.2 Eq. 4.1): equivalent throat stress `sigma_w,eq = sqrt(sigma_perp^2 + 3 (tau_perp^2 + tau_parallel^2)) <= f_u / (beta_w gamma_M2)` and tensile normal stress `max(0, sigma_perp) <= 0.9 f_u / gamma_M2`.',
        ],
      },
    ],
    matchCatalog: (report) => hasTag(report, 'connections'),
  },
  {
    number: 11,
    id: 'fire-and-tolerances',
    title: 'Fire design parameters (EN 1993-1-2) and manufacturing tolerances',
    standards: [
      'BS EN 1993-1-2:2005 Tables 3.1, 4.2, 4.3 & Annex E',
      'BS EN 10034',
      'BS EN 10279',
      'BS EN 10056-2',
      'BS EN 10210-2',
      'BS EN 10219-2',
    ],
    blocks: [
      {
        kind: 'subheading',
        text: 'Fire section factor A_m / V (Tables 4.2 and 4.3)',
      },
      {
        kind: 'list',
        items: [
          'Unprotected profiles and uniform contour-encased protection (Table 4.2) use fire-exposed perimeter `P_exp,p = P_sec` (4-sided exposure) or `P_sec - b_sec` (3-sided exposure with a concrete slab shielding the top face of width `b_sec`). The profile section factor is `[A_m / V]_prof = 1000 P_exp,p / A_sec` in `m^-1` (`P` in `mm`, `A_sec` in `mm^2`).',
          'Hollow box encasement (Table 4.3) uses `P_exp,b = 2 (b_sec + h_sec)` (4-sided) or `2 h_sec + b_sec` (3-sided), giving `[A_m / V]_b = 1000 P_exp,b / A_sec`. This box factor also feeds EN 1993-1-2 Cl. 4.2.5.1 shadow-factor (`k_sh`) calculations for unprotected I-sections.',
        ],
      },
      {
        kind: 'subheading',
        text: 'Elevated-temperature carbon steel reduction factors (Table 3.1 and Annex E)',
      },
      {
        kind: 'paragraph',
        text: 'Mechanical properties of structural carbon steel degrade with uniform temperature `theta_a` from 20 °C to 1200 °C. Intermediate temperatures interpolate linearly between the 100 °C breakpoints per Cl. 3.2.1(4). Classes 1 to 3 use effective yield factor `k_y,theta`; Class 4 sections use 0.2% proof-stress factor `k_p0.2,theta` from Annex E Table E.1.',
      },
      {
        kind: 'table',
        headers: [
          'Steel temperature `theta_a` (°C)',
          '`k_y,theta` (Class 1 to 3)',
          '`k_p0.2,theta` (Class 4)',
          '`k_p,theta`',
          '`k_E,theta`',
        ],
        rows: [
          ['20 to 100', '`1.00`', '`1.00`', '`1.000`', '`1.000`'],
          ['200', '`1.00`', '`0.89`', '`0.807`', '`0.900`'],
          ['300', '`1.00`', '`0.78`', '`0.613`', '`0.800`'],
          ['400', '`1.00`', '`0.65`', '`0.420`', '`0.700`'],
          ['500', '`0.78`', '`0.53`', '`0.360`', '`0.600`'],
          ['600', '`0.47`', '`0.30`', '`0.180`', '`0.310`'],
          ['700', '`0.23`', '`0.13`', '`0.075`', '`0.130`'],
          ['800', '`0.11`', '`0.07`', '`0.050`', '`0.090`'],
          ['900', '`0.06`', '`0.05`', '`0.0375`', '`0.0675`'],
          ['1000', '`0.04`', '`0.03`', '`0.0250`', '`0.0450`'],
          ['1100', '`0.02`', '`0.02`', '`0.0125`', '`0.0225`'],
          ['1200', '`0.00`', '`0.00`', '`0.000`', '`0.000`'],
        ],
      },
      {
        kind: 'subheading',
        text: 'European product and execution tolerances',
      },
      {
        kind: 'paragraph',
        text: 'Calculations assume sections comply with the dimensional, mass, and straightness tolerances of their governing European product standard (and EN 1090-2 for welded fabrication):',
      },
      {
        kind: 'table',
        headers: [
          'Product family',
          'Governing tolerance standard',
          'Primary tolerance scope',
        ],
        rows: [
          [
            'Hot-rolled I and H sections',
            'EN 10034',
            'Depth, flange width, web and flange thickness, web off-centre, out-of-squareness, straightness, mass',
          ],
          [
            'Hot-rolled steel channels (PFC)',
            'EN 10279',
            'Depth, flange width, thickness, out-of-squareness, straightness, length, mass',
          ],
          [
            'Hot-rolled equal and unequal leg angles',
            'EN 10056-2',
            'Leg length, leg thickness, out-of-squareness, straightness, length, mass',
          ],
          [
            'Hot-finished hollow sections (CHS, SHS, RHS, EHS)',
            'EN 10210-2',
            'Outside dimensions, wall thickness, corner profile, concavity, squareness, twist, straightness, mass',
          ],
          [
            'Cold-formed hollow sections (CHS, SHS, RHS, EHS)',
            'EN 10219-2',
            'Outside dimensions, wall thickness, stepped external corner radius, squareness, twist, straightness, mass',
          ],
          [
            'Welded plate girders and hot-rolled plates',
            'EN 10029 and EN 1090-2',
            'Plate thickness classes, weld geometry, flange tilt, web flatness, member straightness',
          ],
        ],
      },
    ],
    matchCatalog: (report) => hasTag(report, 'fire'),
  },
];

function renderInlineHtml(text: string): string {
  const segments = text.split('`');
  return segments
    .map((segment, index) =>
      index % 2 === 1
        ? `<code>${escapeHtml(segment)}</code>`
        : escapeHtml(segment),
    )
    .join('');
}

function renderBlockHtml(block: NoteBlock): string {
  if (block.kind === 'paragraph') {
    return `        <p>${renderInlineHtml(block.text)}</p>`;
  }
  if (block.kind === 'subheading') {
    return `        <h3>${renderInlineHtml(block.text)}</h3>`;
  }
  if (block.kind === 'list') {
    const tag = block.ordered ? 'ol' : 'ul';
    const items = block.items
      .map((item) => `          <li>${renderInlineHtml(item)}</li>`)
      .join('\n');
    return `        <${tag}>\n${items}\n        </${tag}>`;
  }
  const head = block.headers
    .map((header) => `<th>${renderInlineHtml(header)}</th>`)
    .join('');
  const bodyRows = block.rows
    .map((row) => {
      const cells = row
        .map((cell) => `<td>${renderInlineHtml(cell)}</td>`)
        .join('');
      return `            <tr>${cells}</tr>`;
    })
    .join('\n');
  return [
    '        <table>',
    `          <thead><tr>${head}</tr></thead>`,
    '          <tbody>',
    bodyRows,
    '          </tbody>',
    '        </table>',
  ].join('\n');
}

function renderBlockMarkdown(block: NoteBlock): string {
  if (block.kind === 'paragraph') {
    return block.text;
  }
  if (block.kind === 'subheading') {
    return `### ${block.text}`;
  }
  if (block.kind === 'list') {
    return block.items
      .map((item, index) =>
        block.ordered ? `${index + 1}. ${item}` : `- ${item}`,
      )
      .join('\n');
  }
  const headerLine = `| ${block.headers.join(' | ')} |`;
  const sepLine = `| ${block.headers.map(() => '---').join(' | ')} |`;
  const rowLines = block.rows.map((row) => `| ${row.join(' | ')} |`);
  return [headerLine, sepLine, ...rowLines].join('\n');
}

export function renderNotesMarkdown(
  catalog: readonly CatalogReportSummary[],
  origin = SITE_ORIGIN,
): string {
  const base = origin.replace(/\/+$/, '');
  const tocLines = EXPLANATORY_NOTES_SECTIONS.map(
    (section) => `${section.number}. [${section.title}](#${section.id})`,
  );

  const sectionChunks = EXPLANATORY_NOTES_SECTIONS.map((section) => {
    const matching = catalog.filter(section.matchCatalog);
    const body = section.blocks.map(renderBlockMarkdown).join('\n\n');
    const links =
      matching.length > 0
        ? [
            '### Live runnable calculations',
            '',
            ...matching.map(
              (report) =>
                `- [\`${report.id}\`](${base}/#${encodeURIComponent(report.id)}): ${report.title}`,
            ),
          ].join('\n')
        : '';

    return [
      `## ${section.number}. ${section.title} {#${section.id}}`,
      '',
      `Standards: ${section.standards.join(', ')}.`,
      '',
      body,
      ...(links ? ['', links] : []),
    ].join('\n');
  });

  return [
    '# EN 1993 Explanatory Notes and Design Basis',
    '',
    `Clean-room engineering methodology reference for **${SITE_NAME}** (${catalog.length} verified calculations). Every formula and note in this guide is authored from first principles and public Eurocode 3 mechanics under the Apache License 2.0.`,
    '',
    `- Interactive Library: ${base}/`,
    `- API Documentation: ${base}/docs`,
    `- MCP Server (resource \`cso://notes\`): ${base}/mcp`,
    `- Provenance and Legal Terms: ${LEGAL_URL}`,
    '',
    '## Contents',
    '',
    ...tocLines,
    '',
    ...sectionChunks,
    '',
    '## License and engineering responsibility',
    '',
    `Provided under the Apache License 2.0 (${LICENSE_URL}) "AS IS", without warranty. This library is an independent open-source project and requires qualified structural engineer review before design, fabrication, or construction use. See ${LEGAL_URL} and ${REPOSITORY_URL}.`,
    '',
  ].join('\n');
}

export function renderNotesHtml(
  catalog: readonly CatalogReportSummary[],
  origin = SITE_ORIGIN,
): string {
  const base = origin.replace(/\/+$/, '');
  const tocItems = EXPLANATORY_NOTES_SECTIONS.map(
    (section) =>
      `          <li><a href="#${escapeHtml(section.id)}">${section.number}. ${escapeHtml(section.title)}</a></li>`,
  ).join('\n');

  const sectionsHtml = EXPLANATORY_NOTES_SECTIONS.map((section) => {
    const matching = catalog.filter(section.matchCatalog);
    const blocksHtml = section.blocks.map(renderBlockHtml).join('\n');
    const calcLinksHtml =
      matching.length > 0
        ? [
            '        <h3>Live runnable calculations</h3>',
            '        <ul>',
            ...matching.map(
              (report) =>
                `          <li><a href="/#${encodeURIComponent(report.id)}"><code>${escapeHtml(report.id)}</code></a>: ${escapeHtml(report.title)}</li>`,
            ),
            '        </ul>',
          ].join('\n')
        : '';

    return [
      `      <section id="${escapeHtml(section.id)}">`,
      `        <h2>${section.number}. ${escapeHtml(section.title)}</h2>`,
      `        <p><strong>Standards:</strong> ${escapeHtml(section.standards.join(', '))}.</p>`,
      blocksHtml,
      ...(calcLinksHtml ? [calcLinksHtml] : []),
      '      </section>',
    ].join('\n');
  }).join('\n\n');

  return renderStandardPageShell({
    title: `EN 1993 Explanatory Notes and Design Basis | ${SITE_NAME}`,
    description: `Clean-room Eurocode 3 (EN 1993) explanatory notes and design basis covering units, National Annex NDPs, section geometry, Class 4 plates and shells, buckling, LTB, shear, tension, interaction, connections, and fire parameters across ${catalog.length} verified calculations.`,
    canonicalUrl: `${base}/notes`,
    siteType: 'content',
    bodyHtml: `      <header>
        <nav aria-label="Primary navigation">
          <a href="/">Interactive Library</a>
          <a href="/notes">Explanatory Notes</a>
          <a href="/notes.md">Notes (Markdown)</a>
          <a href="/developers">Developers</a>
          <a href="/docs">API Docs</a>
          <a href="/mcp">MCP Server</a>
          <a href="/llms.txt">llms.txt</a>
        </nav>
        <h1>EN 1993 Explanatory Notes and Design Basis</h1>
        <p>Clean-room Eurocode 3 methodology guide for <strong>${escapeHtml(SITE_NAME)}</strong> (<strong>${catalog.length}</strong> verified calculations). Every section explains the governing equations, National Annex choices, and modeling boundaries, then links directly to runnable calculations in the interactive workbench.</p>
      </header>

      <section id="contents">
        <h2>Contents</h2>
        <ol>
${tocItems}
        </ol>
      </section>

${sectionsHtml}

      <section id="responsibility">
        <h2>License and engineering responsibility</h2>
        <p>Distributed under the <a href="${escapeHtml(LICENSE_URL)}">Apache License 2.0</a> ("AS IS", without warranty). Automated source-to-document checks and analytical reference benchmarks do not constitute design certification. Qualified structural engineer review and sign-off remain required before design, fabrication, or construction use. Read <a href="${escapeHtml(LEGAL_URL)}">LEGAL.md</a>.</p>
      </section>`,
  });
}
