"""Pure compression and buckling resistance for cold-formed square hollow sections (SHS)."""

import math
from typing import Annotated

from cso_python import (
    CalculationResults,
    calculation,
    document_section,
    figure,
    section,
    symbol,
    text,
)
from _cso_bindings.shared.en1993.buckling.perry_robertson import (
    calculate as perry_robertson,
)
from _cso_bindings.steel.blue_book.effective_compression.shs.calculate import (
    calculate as effective_compression,
)
from shared.en1993.material.grades import En10025Part, SteelGrade


@calculation(
    id="blue-book-shs-capacity-compression",
    title="Blue Book: Cold-formed square hollow section compression capacity",
    metadata={
        "ogFixture": "fixtures/og-cso/38-pure-compression-section-capacity-hot-formed-square-hollow-sections-wsw2bc7311b.json",
        "ogSourceId": "wsw2bc7311b",
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-5 / BS EN 10219-1/-2:2006 / SCI P363",
    },
)
@section(
    id="compression-capacity",
    title="Compression resistance and buckling capacity",
    root=True,
)
def calculate(
    section_depth: Annotated[
        float, symbol(glyph="h_{t}", description="Section depth", unit="mm")
    ] = 400.0,
    section_thickness: Annotated[
        float, symbol(glyph="t_{t}", description="Section thickness", unit="mm")
    ] = 17.5,
    young_modulus: Annotated[
        float, symbol(glyph="E_{t}", description="Young's modulus", unit="N/mm^2")
    ] = 210000.0,
    poisson_ratio: Annotated[
        float, symbol(glyph="nu_{t}", description="Poisson's ratio", unit="")
    ] = 0.3,
    density: Annotated[
        float, symbol(glyph="rho_{t}", description="Density", unit="kg/m^3")
    ] = 7850.0,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
    gamma_m0: Annotated[
        float,
        symbol(
            glyph='gamma_{"M0"}',
            description="Partial factor for resistance of cross-sections",
            unit="",
        ),
    ] = 1.0,
    gamma_m1: Annotated[
        float,
        symbol(
            glyph='gamma_{"M1"}',
            description="Partial factor for resistance of members to instability assessed by member checks",
            unit="",
        ),
    ] = 1.0,
    buckling_length_y: Annotated[
        float,
        symbol(
            glyph='L_{"cr,y"}',
            description="Governing flexural buckling length, max(L_cr,y, L_cr,z)",
            unit="mm",
            comment="Enter max(L_cr,y, L_cr,z) when restraint lengths differ about y-y and z-z",
        ),
    ] = 14000.0,
    buckling_length_t: Annotated[
        float,
        symbol(
            glyph='L_{"cr,t"}',
            description="Torsional buckling length (not used in N_cr,t; warping constant I_w = 0 for a closed SHS)",
            unit="mm",
        ),
    ] = 14000.0,
) -> CalculationResults:
    assert section_depth > 0, "Section depth must be positive"
    assert section_thickness > 0, "Section thickness must be positive"
    assert (
        section_thickness <= 40.0
    ), "Section thickness must not exceed 40 mm (BS EN 10219-1/-2:2006)"
    assert (
        (section_thickness <= 6.0 and section_depth > 4.0 * section_thickness)
        or (
            section_thickness > 6.0
            and section_thickness <= 10.0
            and section_depth > 5.0 * section_thickness
        )
        or (section_thickness > 10.0 and section_depth > 6.0 * section_thickness)
    ), "Section depth must exceed twice the BS EN 10219-2 outer corner radius"
    assert young_modulus > 0, "Young's modulus must be positive"
    assert 0 <= poisson_ratio < 0.5, "Poisson's ratio must satisfy 0 <= ν_t < 0.5"
    assert density > 0, "Density must be positive"
    assert (
        en10025_part != 2 or steel_grade != 420
    ), "S420 is not in EN 10025-2; select EN 10025-3 (N/NL) or EN 10025-4 (M/ML)"
    assert (
        en10025_part == 2 or steel_grade != 235
    ), "S235 is only covered under EN 10025-2"
    assert gamma_m0 > 0, "Partial factor gamma_M0 must be positive"
    assert gamma_m1 > 0, "Partial factor gamma_M1 must be positive"
    assert buckling_length_y > 0, "Flexural buckling length must be positive"
    assert buckling_length_t > 0, "Torsional buckling length must be positive"

    text(
        id="scope",
        content=(
            "Cross-section resistance and member buckling resistance in uniform "
            "pure compression for a cold-formed square hollow section (SHS) per "
            "BS EN 1993-1-1 Cl. 6.2.4 and 6.3.1.1 to 6.3.1.4, BS EN 1993-1-5 "
            "Cl. 4.4(2), BS EN 10219-1/-2:2006, and SCI P363, valid for wall "
            "thickness t_t <= 40 mm (default gamma_M0 = gamma_M1 = 1.0 per UK "
            "National Annex). Gross properties use BS EN 10219-2:2006 Annex B "
            "cold-formed concentric corner radii. Hot-finished hollow sections "
            "to BS EN 10210-2 (r_in = t_t, r_out = 1.5 t_t, buckling curves "
            "a/a0) are a separate product standard and are excluded. "
            "Cold-formed hollow-section yield strengths are governed by "
            "BS EN 10219-1 (t_t <= 40 mm), which matches EN 10025 values up to "
            "40 mm for the covered grades and should be verified directly "
            "against the product standard or mill certificate. Buckling curve "
            "selection follows BS EN 1993-1-1 Table 6.2 for cold-formed hollow "
            "sections using basic yield strength f_yb: curve c (alpha = 0.49) "
            "for all steel grades S235 to S460 about any axis, and for torsional "
            "buckling per Cl. 6.3.1.4(3) (note Cl. 6.3.1.4 strictly targets open "
            "sections). Using the increased average yield strength f_ya from "
            "BS EN 1993-1-3 gives curve b and is not implemented here. Embedded "
            "buckling-reduction blocks use call suffixes fb (flexural) and tb "
            "(torsional). Enter L_cr,y = max(L_cr,y, L_cr,z) when restraint "
            "lengths differ about y-y and z-z. Because an SHS is closed and "
            "doubly symmetric, y_0 = z_0 = 0, i_0^2 = 2 K_t^2, and warping "
            "stiffness is neglected (I_w = 0), so N_cr,t = G_t I_T / (2 K_t^2) "
            "is independent of L_cr,t. Non-dimensional slendernesses use A_eff "
            "directly without double reduction per Eq. (6.50)-(6.51) and "
            "Eq. (6.52)-(6.53). Concentric axial compression only; does not "
            "cover bending, shear, combined axial-bending interaction, "
            "connections, or independent engineering approval."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption="Schematic square hollow section showing side dimension h_t, wall thickness t_t, corner radii r_in and r_out, and EN 1993-1-1 centroidal axes y-y and z-z.",
        alt="Schematic square hollow section of outer width and depth h_t, wall thickness t_t, inner corner radius r_in, outer corner radius r_out, and orthogonal centroidal axes y and z.",
    )

    eff = effective_compression(
        section_depth=section_depth,
        section_thickness=section_thickness,
        young_modulus=young_modulus,
        poisson_ratio=poisson_ratio,
        density=density,
        steel_grade=steel_grade,
        en10025_part=en10025_part,
    )

    with document_section(
        id="cross-section-resistance",
        title="Design resistance under uniform compression",
    ):
        compression_resistance: Annotated[
            float,
            symbol(
                id="N_c_Rd",
                glyph='N_{"c,Rd"}',
                description="Design resistance of cross-section for uniform compression",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.2.4, eq. (6.10) / (6.11); A_eff = A_t for Class 1 to 3",
            ),
        ] = (
            eff["effective_area"]
            * eff["governing_yield_strength"]
            / (gamma_m0 * 1000.0)
        )

    with document_section(
        id="flexural-buckling",
        title="Flexural buckling slenderness and curve",
    ):
        elastic_critical_force_y: Annotated[
            float,
            symbol(
                id="N_cr_y",
                glyph='N_{"cr,y"}',
                description="Elastic critical flexural buckling force (y-y or z-z axis)",
                unit="N",
                comment="BS EN 1993-1-1 Cl. 6.3.1.2; identical about y-y and z-z for equal buckling lengths",
            ),
        ] = (
            math.pi**2
            * young_modulus
            * eff["second_moment_of_area_y"]
            / buckling_length_y**2
        )

        slenderness_y: Annotated[
            float,
            symbol(
                id="lambda_yy",
                glyph='bar(lambda)_{"yy"}',
                description="Non-dimensional slenderness for flexural buckling",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.3.1.3(1), Eq. (6.50)-(6.51); uses A_eff without double reduction",
            ),
        ] = math.sqrt(
            eff["effective_area"]
            * eff["governing_yield_strength"]
            / elastic_critical_force_y
        )

        imperfection_factor: Annotated[
            float,
            symbol(
                id="alpha_buckling",
                glyph='alpha_{"buckling"}',
                description="Imperfection factor for cold-formed hollow section using f_yb (curve c, all grades S235 to S460)",
                unit="",
                comment="BS EN 1993-1-1 Tables 6.1 and 6.2 (curve c, alpha = 0.49; f_ya gives curve b, not used)",
            ),
        ] = 0.49

    flex_buckling = perry_robertson(
        slenderness=slenderness_y,
        imperfection_factor=imperfection_factor,
    )

    with document_section(
        id="flexural-buckling-resistance",
        title="Flexural buckling resistance",
    ):
        flexural_buckling_resistance: Annotated[
            float,
            symbol(
                id="N_b_y_Rd",
                glyph='N_{"b,y,Rd"}',
                description="Design flexural buckling resistance of compression member",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.3.1.1(3), eq. (6.47) / (6.48)",
            ),
        ] = (
            flex_buckling["reduction_factor"]
            * eff["effective_area"]
            * eff["governing_yield_strength"]
            / (gamma_m1 * 1000.0)
        )

    with document_section(
        id="torsional-buckling",
        title="Torsional buckling slenderness",
    ):
        elastic_critical_force_t: Annotated[
            float,
            symbol(
                id="N_cr_t",
                glyph='N_{"cr,t"}',
                description="Elastic critical torsional buckling force",
                unit="N",
                comment="BS EN 1993-1-1 Cl. 6.3.1.4; closed SHS with I_w = 0, y_0 = z_0 = 0, i_0^2 = 2 K_t^2",
            ),
        ] = (
            eff["shear_modulus"]
            * eff["torsional_constant"]
            / (2.0 * eff["radius_of_gyration"] ** 2)
        )

        slenderness_t: Annotated[
            float,
            symbol(
                id="lambda_torsion",
                glyph='bar(lambda)_{"torsion"}',
                description="Non-dimensional slenderness for torsional buckling",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.3.1.4(2), Eq. (6.52)-(6.53)",
            ),
        ] = math.sqrt(
            eff["effective_area"]
            * eff["governing_yield_strength"]
            / elastic_critical_force_t
        )

    tors_buckling = perry_robertson(
        slenderness=slenderness_t,
        imperfection_factor=imperfection_factor,
    )

    with document_section(
        id="governing-buckling-resistance",
        title="Torsional and governing buckling resistance",
    ):
        torsional_buckling_resistance: Annotated[
            float,
            symbol(
                id="N_b_t_Rd",
                glyph='N_{"b,t,Rd"}',
                description="Design torsional buckling resistance of compression member",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.3.1.1(3) and 6.3.1.4, eq. (6.47) / (6.48)",
            ),
        ] = (
            tors_buckling["reduction_factor"]
            * eff["effective_area"]
            * eff["governing_yield_strength"]
            / (gamma_m1 * 1000.0)
        )

        buckling_resistance: Annotated[
            float,
            symbol(
                id="N_b_Rd",
                glyph='N_{"b,Rd"}',
                description="Governing design buckling resistance of compression member",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.3.1.1 and 6.3.1.4; minimum of flexural and torsional modes",
            ),
        ] = min(flexural_buckling_resistance, torsional_buckling_resistance)

    return {
        "compression_resistance": compression_resistance,
        "buckling_resistance": buckling_resistance,
        "flexural_buckling_resistance": flexural_buckling_resistance,
        "torsional_buckling_resistance": torsional_buckling_resistance,
        "elastic_critical_force_y": elastic_critical_force_y,
        "slenderness_y": slenderness_y,
        "imperfection_factor": imperfection_factor,
        "flexural_auxiliary_factor": flex_buckling["auxiliary_factor"],
        "flexural_reduction_factor": flex_buckling["reduction_factor"],
        "elastic_critical_force_t": elastic_critical_force_t,
        "slenderness_t": slenderness_t,
        "torsional_auxiliary_factor": tors_buckling["auxiliary_factor"],
        "torsional_reduction_factor": tors_buckling["reduction_factor"],
        "governing_yield_strength": eff["governing_yield_strength"],
        "section_class": eff["section_class"],
        "is_class_one": eff["is_class_one"],
        "is_class_two": eff["is_class_two"],
        "is_class_three": eff["is_class_three"],
        "is_class_four": eff["is_class_four"],
        "cross_section_area": eff["cross_section_area"],
        "effective_area": eff["effective_area"],
        "area_reduction_factor": eff["area_reduction_factor"],
        "shear_modulus": eff["shear_modulus"],
        "second_moment_of_area_y": eff["second_moment_of_area_y"],
        "radius_of_gyration_y": eff["radius_of_gyration_y"],
        "torsional_constant": eff["torsional_constant"],
    }
