"""Pure compression and buckling resistance for square hollow sections (SHS)."""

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
    title="Blue Book: Square hollow section compression capacity",
    metadata={
        "ogFixture": "fixtures/og-cso/38-pure-compression-section-capacity-hot-formed-square-hollow-sections-wsw2bc7311b.json",
        "ogSourceId": "wsw2bc7311b",
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-5 / SCI P363",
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
        float, symbol(glyph="v_{t}", description="Poisson's ratio", unit="")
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
            description="Flexural buckling length about principal axis (y-y or z-z)",
            unit="mm",
        ),
    ] = 14000.0,
    buckling_length_t: Annotated[
        float,
        symbol(
            glyph='L_{"cr,t"}',
            description="Torsional buckling length (not used in N_cr,t because warping constant I_w = 0 for a closed SHS)",
            unit="mm",
        ),
    ] = 14000.0,
) -> CalculationResults:
    assert section_depth > 0, "Section depth must be positive"
    assert section_thickness > 0, "Section thickness must be positive"
    assert section_thickness <= 150.0, "Section thickness must not exceed 150 mm"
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
    assert 0 <= poisson_ratio < 0.5, "Poisson's ratio must satisfy 0 <= v_t < 0.5"
    assert density > 0, "Density must be positive"
    assert (
        en10025_part != 2 or steel_grade != 420
    ), "S420 is not in EN 10025-2; select EN 10025-3 (N/NL) or EN 10025-4 (M/ML)"
    assert (
        en10025_part == 2 or steel_grade != 235
    ), "S235 is only covered under EN 10025-2"
    assert not (
        en10025_part == 4
        and (steel_grade == 420 or steel_grade == 460)
        and section_thickness > 120.0
    ), "EN 10025-4 S420M/S460M table values cover thicknesses up to 120 mm"
    assert gamma_m0 > 0, "Partial factor gamma_M0 must be positive"
    assert gamma_m1 > 0, "Partial factor gamma_M1 must be positive"
    assert buckling_length_y > 0, "Flexural buckling length must be positive"
    assert buckling_length_t > 0, "Torsional buckling length must be positive"

    text(
        id="scope",
        content=(
            "Cross-section resistance and member buckling resistance in uniform "
            "pure compression for a hot-finished square hollow section (SHS) per "
            "BS EN 1993-1-1 Cl. 6.2.4 and 6.3.1.1 to 6.3.1.4, BS EN 1993-1-5 "
            "Cl. 4.4(2), and SCI P363, anchored to frozen fixture #38 "
            "(wsw2bc7311b; default 400 x 17.5 SHS, S355, L_cr = 14000 mm, "
            "gamma_M0 = gamma_M1 = 1.0 per the UK National Annex). Composes "
            "steel/blue_book/effective_compression/shs once (providing gross "
            "geometry, thickness-stepped yield strength f_y, classification, "
            "and A_eff, which equals gross A_t for Class 1 to 3 and the reduced "
            "area for Class 4) and shared/en1993/buckling/perry_robertson twice "
            "(call suffixes fb for flexural buckling and tb for torsional "
            "buckling). The upstream gross shs profile uses the BS EN 10219-2 "
            "Annex B tiered corner radii (r_in = t_t, 1.5 t_t, 2 t_t and "
            "r_out = 2 t_t, 2.5 t_t, 3 t_t for t_t <= 6, 6 < t_t <= 10, and "
            "t_t > 10 mm) rather than BS EN 10210-2 hot-finished radii "
            "(r_in = t_t, r_out = 1.5 t_t), matching fixtures #22, #30, and #38; "
            "verify BS EN 10210-1/2 corner radii and nominal yield strengths for "
            "project use. Buckling curve selection follows BS EN 1993-1-1 "
            "Table 6.2 for hot-finished hollow sections: curve a0 (alpha = 0.13) "
            "for S460 and curve a (alpha = 0.21) for S235 to S420 about any "
            "axis, and for torsional buckling per Cl. 6.3.1.4(4). Cold-formed "
            "hollow sections (BS EN 10219) require buckling curve c "
            "(alpha = 0.49) and are outside the buckling-curve scope of this "
            "sheet. Because an SHS is closed and doubly symmetric, flexural "
            "properties are identical about y-y and z-z (I_y = I_z = I_xx, "
            "i_y = i_z = K_t; the upstream I_xx glyph is retained from "
            "sections/shs), the shear centre coincides with the centroid "
            "(y_0 = z_0 = 0, i_0^2 = 2 K_t^2), and warping stiffness is "
            "negligible (I_w = 0), so N_cr,t = G_t I_T / (2 K_t^2) does not "
            "depend on L_cr,t (retained as a positive input for parity with "
            "fixture #38). Intentional differences versus fixture #38: "
            "(1) fixed the Class 4 flexural slenderness double-reduction bug: "
            "fixture #38 multiplied A_eff * f_y / N_cr,y by "
            "Delta_a,reduction = A_eff / A_t when Class 4, unconservatively "
            "lowering lambda_yy by sqrt(A_eff / A_t); this sheet computes "
            "lambda_yy = sqrt(A_eff * f_y / N_cr,y) directly per BS EN 1993-1-1 "
            "Cl. 6.3.1.3(1) eq. (6.50) because A_eff is already reduced for "
            "Class 4; "
            "(2) distinguished flexural buckling resistance N_b,y,Rd from the "
            "governing member buckling resistance "
            "N_b,Rd = min(N_b,y,Rd, N_b,t,Rd) (fixture #38 labelled flexural "
            "resistance directly as N_b,Rd without taking the minimum with "
            "torsion); "
            "(3) corrected the gamma_M1 description from resistance of "
            "cross-sections to resistance of members to instability assessed by "
            "member checks, populated all blank descriptions, and normalised "
            "dimensionless units from '-' to ''; "
            "(4) replaced duplicated inline Perry-Robertson equations with "
            "shared/en1993/buckling/perry_robertson (which caps chi = 1.0 for "
            "lambda <= 0.2 per Cl. 6.3.1.2(4) and chi <= 1.0); and "
            "(5) inherited upstream effective_compression/shs improvements "
            "(validated SteelGrade and En10025Part choice inputs via "
            "yield_strength replacing bare SteelGrade, unstepped S420 = "
            "420 N/mm^2, and -1 fallback; fixed BS EN 1993-1-5 Table 4.1 "
            "citation on k_sigma; integer C_sec and 0/1 flags isClassOne to "
            "isClassFour replacing boolean flags; direct rho <= 1.0 clamping "
            "omitting checkPsi; and explicit leading input guards). "
            "Concentric axial compression resistance only; does not cover "
            "bending, shear, combined axial-bending interaction, connections, "
            "or independent engineering approval."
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
                glyph='lambda_{"yy"}',
                description="Non-dimensional slenderness for flexural buckling",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.3.1.3(1), eq. (6.50); uses A_eff without double reduction",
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
                description="Imperfection factor for hot-finished hollow section (curve a0 for S460, curve a for S235 to S420)",
                unit="",
                comment="BS EN 1993-1-1 Table 6.1 and Table 6.2",
            ),
        ] = 0.13 if steel_grade == 460 else 0.21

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
                glyph='lambda_{"torsion"}',
                description="Non-dimensional slenderness for torsional buckling",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.3.1.4(1), eq. (6.52) / (6.53)",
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
