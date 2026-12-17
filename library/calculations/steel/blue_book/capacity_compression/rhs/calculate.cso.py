"""Cross-section and member buckling compression capacity for rectangular hollow sections (RHS)."""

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
    calculate as perry_robertson_buckling,
)
from _cso_bindings.steel.blue_book.effective_compression.rhs.calculate import (
    calculate as effective_compression_properties,
)
from shared.en1993.material.grades import En10025Part, SteelGrade


@calculation(
    id="blue-book-rhs-capacity-compression",
    title="Blue Book: Rectangular hollow section compression capacity",
    metadata={
        "ogFixture": "fixtures/og-cso/39-pure-compression-section-capacity-hot-formed-rectangular-hollow-sections-wsw4b0e25bd.json",
        "ogSourceId": "wsw4b0e25bd",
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
    ] = 100.0,
    section_width: Annotated[
        float, symbol(glyph="b_{t}", description="Section breadth", unit="mm")
    ] = 50.0,
    section_thickness: Annotated[
        float, symbol(glyph="t_{t}", description="Section thickness", unit="mm")
    ] = 6.3,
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
            glyph="gamma_{M0}",
            description="Partial factor for resistance of cross-sections",
            unit="",
        ),
    ] = 1.0,
    gamma_m1: Annotated[
        float,
        symbol(
            glyph="gamma_{M1}",
            description="Partial factor for resistance of members to instability assessed by member checks",
            unit="",
        ),
    ] = 1.0,
    buckling_length_y: Annotated[
        float,
        symbol(
            glyph="L_{cr,y}",
            description="Buckling length about major axis y-y",
            unit="mm",
        ),
    ] = 14000.0,
    buckling_length_z: Annotated[
        float,
        symbol(
            glyph="L_{cr,z}",
            description="Buckling length about minor axis z-z",
            unit="mm",
        ),
    ] = 14000.0,
    buckling_length_t: Annotated[
        float,
        symbol(
            glyph="L_{cr,t}",
            description="Torsional buckling length (retained for interface parity; warping constant I_w = 0 for closed RHS)",
            unit="mm",
        ),
    ] = 14000.0,
) -> CalculationResults:
    assert section_depth > 0, "Section depth must be positive"
    assert section_width > 0, "Section breadth must be positive"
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
    assert (
        (section_thickness <= 6.0 and section_width > 4.0 * section_thickness)
        or (
            section_thickness > 6.0
            and section_thickness <= 10.0
            and section_width > 5.0 * section_thickness
        )
        or (section_thickness > 10.0 and section_width > 6.0 * section_thickness)
    ), "Section breadth must exceed twice the BS EN 10219-2 outer corner radius"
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
    assert buckling_length_y > 0, "Buckling length about y-y axis must be positive"
    assert buckling_length_z > 0, "Buckling length about z-z axis must be positive"
    assert buckling_length_t > 0, "Torsional buckling length must be positive"

    text(
        id="scope",
        content=(
            "Cross-section compression resistance and member buckling resistance "
            "(major-axis flexural y-y, minor-axis flexural z-z, and torsional T) "
            "under uniform concentric axial compression for a rectangular hollow "
            "section (RHS) per BS EN 1993-1-1 Cl. 6.2.4 and 6.3.1.1-6.3.1.4, "
            "BS EN 1993-1-5 Cl. 4.4(2), and SCI P363, anchored to frozen fixture "
            "#39 (wsw4b0e25bd). Composes steel/blue_book/effective_compression/rhs "
            "once for gross properties, thickness-stepped yield strength, section "
            "classification, and effective area, and composes "
            "shared/en1993/buckling/perry_robertson three times for y-y flexural "
            "(call suffix by), z-z flexural (suffix bz), and torsional buckling "
            "(suffix bt). For a doubly symmetric closed RHS the warping constant "
            "is taken as I_w = 0 and shear-centre offsets are y_0 = z_0 = 0, so "
            "i_0^2 = K_yy^2 + K_zz^2 and N_cr,T = G_t I_t / (K_yy^2 + K_zz^2); "
            "torsional buckling uses the z-z axis buckling curve (alpha_b) per "
            "Cl. 6.3.1.4(3). Input L_cr,t is retained for interface parity with "
            "fixture #39, although the warping term pi^2 E_t I_w / L_cr,t^2 "
            "vanishes identically. "
            "Product-standard and curve note: buckling curve selection uses "
            "BS EN 1993-1-1 Table 6.2 for hot-finished hollow sections (curve a0, "
            "alpha_b = 0.13 for S460; curve a, alpha_b = 0.21 for all other "
            "grades); cold-formed hollow sections to BS EN 10219 require curve c "
            "(alpha = 0.49). However, matching fixtures #23, #31, and #39 (whose "
            "sub-heading reads 'Cold Formed' despite the 'Hot Formed' title), "
            "upstream steel/blue_book/sections/rhs uses BS EN 10219-2 Annex B "
            "calculation corner radii (r_in = t_t, 1.5 t_t, 2 t_t and "
            "r_out = 2 t_t, 2.5 t_t, 3 t_t for t_t <= 6, 6 < t_t <= 10, and "
            "t_t > 10 mm) rather than hot-finished BS EN 10210-2 radii "
            "(r_in = t_t, r_out = 1.5 t_t). Verify against the applicable product "
            "standard and national annex before project use. "
            "Baseline defaults note: the default 100 x 50 x 6.3 RHS (S355) with "
            "L_cr,y = L_cr,z = L_cr,t = 14000 mm preserves the fixture #39 "
            "baseline and represents an extremely slender column "
            "(lambda_zz approx 9.6). "
            "Intentional differences versus fixture #39: "
            "(1) removes the spurious extra Delta_a,reduction factor inside "
            "sqrt(...) for Class 4 flexural slenderness lambda_yy and lambda_zz, "
            "computing sqrt(A_eff f_y / N_cr) per BS EN 1993-1-1 Cl. 6.3.1.3(1) "
            "Eq. (6.50) without double-reducing A_eff (fixture #39 multiplied "
            "A_eff f_y / N_cr by A_eff / A_t, unconservatively lowering slenderness "
            "and overstating buckling resistance for Class 4 sections; unchanged "
            "for Class 1 to 3 sections); "
            "(2) inherits fixture #31's (effective_compression/rhs) fixes, "
            "including the 2-web plus 2-flange A_eff reduction (fixing the 4-web "
            "SHS copy-paste bug), governing max(c_w/t_t, c_f/t_t) classification, "
            "thickness-stepped EN 10025-2/-3/-4 yield strength (adding "
            "en10025_part and S235), and integer class indicators in place of "
            "booleans; "
            "(3) corrects the gamma_M1 description from 'The partial factor for "
            "the resistance of cross-sections' to 'Partial factor for resistance "
            "of members to instability assessed by member checks'; "
            "(4) consolidates fixture #39's duplicate alpha_buckling,y and "
            "alpha_buckling,z symbols into a single alpha_b (identical values) "
            "and evaluates Phi, chi_0, and chi via "
            "shared/en1993/buckling/perry_robertson (clamping chi = 1.0 for "
            "lambda-bar <= 0.2 per Cl. 6.3.1.2(4)); "
            "(5) adds governing member buckling resistance "
            "N_b,Rd = min(N_b,y,Rd, N_b,z,Rd, N_b,T,Rd); "
            "(6) uses uppercase T subscripts (N_cr,T, lambda_T, N_b,T,Rd) per "
            "Cl. 6.3.1.4, drops the identically zero warping term in N_cr,T, "
            "fills blank descriptions, and adds leading input precondition guards. "
            "Pure concentric axial compression only; does not cover bending, "
            "shear, combined axial-bending interaction, or human engineering "
            "approval."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption="Schematic rectangular hollow section showing depth h_t, breadth b_t, wall thickness t_t, corner radii r_in and r_out, and EN 1993-1-1 axes y-y and z-z.",
        alt="Schematic rectangular hollow section of depth h_t, breadth b_t, wall thickness t_t, inner corner radius r_in, outer corner radius r_out, and principal axes y and z.",
    )

    effective = effective_compression_properties(
        section_depth=section_depth,
        section_width=section_width,
        section_thickness=section_thickness,
        young_modulus=young_modulus,
        poisson_ratio=poisson_ratio,
        density=density,
        steel_grade=steel_grade,
        en10025_part=en10025_part,
    )

    with document_section(
        id="cross-section-resistance",
        title="Cross-section compression resistance",
    ):
        compression_resistance: Annotated[
            float,
            symbol(
                id="N_c_Rd",
                glyph="N_{c,Rd}",
                description="Design resistance of cross-section for uniform compression",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.2.4 Eq. (6.10) / (6.11)",
            ),
        ] = (
            effective["effective_area"] * effective["governing_yield_strength"]
        ) / (gamma_m0 * 1000.0)

    with document_section(
        id="buckling-curve",
        title="Member buckling imperfection factor",
    ):
        imperfection_factor: Annotated[
            float,
            symbol(
                id="alpha_b",
                glyph="alpha_{b}",
                description="Imperfection factor (curve a0 for S460, curve a otherwise; hot-finished hollow section)",
                unit="",
                comment="BS EN 1993-1-1 Tables 6.1 and 6.2; cold-formed EN 10219 uses curve c (0.49)",
            ),
        ] = 0.13 if steel_grade == 460 else 0.21

    with document_section(
        id="buckling-y",
        title="Flexural buckling about major axis (y-y)",
    ):
        critical_force_y: Annotated[
            float,
            symbol(
                id="N_cr_y",
                glyph="N_{cr,y}",
                description="Elastic critical flexural buckling force about major axis y-y",
                unit="N",
                comment="BS EN 1993-1-1 Cl. 6.3.1.2 / 6.3.1.3",
            ),
        ] = (
            math.pi**2 * young_modulus * effective["second_moment_of_area_y"]
        ) / (buckling_length_y**2)

        slenderness_y: Annotated[
            float,
            symbol(
                id="lambda_yy",
                glyph="lambda_{yy}",
                description="Non-dimensional slenderness for flexural buckling about y-y axis",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.3.1.3(1) Eq. (6.50)",
            ),
        ] = math.sqrt(
            (effective["effective_area"] * effective["governing_yield_strength"])
            / critical_force_y
        )

    buckling_y = perry_robertson_buckling(
        slenderness=slenderness_y,
        imperfection_factor=imperfection_factor,
    )

    with document_section(
        id="buckling-z",
        title="Flexural buckling about minor axis (z-z)",
    ):
        critical_force_z: Annotated[
            float,
            symbol(
                id="N_cr_z",
                glyph="N_{cr,z}",
                description="Elastic critical flexural buckling force about minor axis z-z",
                unit="N",
                comment="BS EN 1993-1-1 Cl. 6.3.1.2 / 6.3.1.3",
            ),
        ] = (
            math.pi**2 * young_modulus * effective["second_moment_of_area_z"]
        ) / (buckling_length_z**2)

        slenderness_z: Annotated[
            float,
            symbol(
                id="lambda_zz",
                glyph="lambda_{zz}",
                description="Non-dimensional slenderness for flexural buckling about z-z axis",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.3.1.3(1) Eq. (6.50)",
            ),
        ] = math.sqrt(
            (effective["effective_area"] * effective["governing_yield_strength"])
            / critical_force_z
        )

    buckling_z = perry_robertson_buckling(
        slenderness=slenderness_z,
        imperfection_factor=imperfection_factor,
    )

    with document_section(
        id="buckling-torsion",
        title="Torsional buckling (T)",
    ):
        critical_force_t: Annotated[
            float,
            symbol(
                id="N_cr_T",
                glyph="N_{cr,T}",
                description="Elastic critical torsional buckling force (doubly symmetric closed RHS, I_w = 0)",
                unit="N",
                comment="BS EN 1993-1-1 Cl. 6.3.1.4; y_0 = z_0 = 0, i_0^2 = K_yy^2 + K_zz^2",
            ),
        ] = (
            effective["shear_modulus"] * effective["torsional_constant"]
        ) / (
            effective["radius_of_gyration_y"] ** 2
            + effective["radius_of_gyration_z"] ** 2
        )

        slenderness_t: Annotated[
            float,
            symbol(
                id="lambda_T",
                glyph="lambda_{T}",
                description="Non-dimensional slenderness for torsional buckling",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.3.1.4(2) Eq. (6.52); uses z-z buckling curve per Cl. 6.3.1.4(3)",
            ),
        ] = math.sqrt(
            (effective["effective_area"] * effective["governing_yield_strength"])
            / critical_force_t
        )

    buckling_t = perry_robertson_buckling(
        slenderness=slenderness_t,
        imperfection_factor=imperfection_factor,
    )

    with document_section(
        id="buckling-resistances",
        title="Design member buckling resistances",
    ):
        buckling_resistance_y: Annotated[
            float,
            symbol(
                id="N_b_y_Rd",
                glyph="N_{b,y,Rd}",
                description="Design flexural buckling resistance about major axis y-y",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.3.1.1(3) Eq. (6.47) / (6.48)",
            ),
        ] = (
            buckling_y["reduction_factor"]
            * effective["effective_area"]
            * effective["governing_yield_strength"]
        ) / (gamma_m1 * 1000.0)

        buckling_resistance_z: Annotated[
            float,
            symbol(
                id="N_b_z_Rd",
                glyph="N_{b,z,Rd}",
                description="Design flexural buckling resistance about minor axis z-z",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.3.1.1(3) Eq. (6.47) / (6.48)",
            ),
        ] = (
            buckling_z["reduction_factor"]
            * effective["effective_area"]
            * effective["governing_yield_strength"]
        ) / (gamma_m1 * 1000.0)

        buckling_resistance_t: Annotated[
            float,
            symbol(
                id="N_b_T_Rd",
                glyph="N_{b,T,Rd}",
                description="Design torsional buckling resistance",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.3.1.1(3) / 6.3.1.4",
            ),
        ] = (
            buckling_t["reduction_factor"]
            * effective["effective_area"]
            * effective["governing_yield_strength"]
        ) / (gamma_m1 * 1000.0)

        governing_buckling_resistance: Annotated[
            float,
            symbol(
                id="N_b_Rd",
                glyph="N_{b,Rd}",
                description="Governing design buckling resistance of compression member",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.3.1.1 / 6.3.1.4; minimum of y-y, z-z, and T",
            ),
        ] = min(buckling_resistance_y, buckling_resistance_z, buckling_resistance_t)

    return {
        "compression_resistance": compression_resistance,
        "imperfection_factor": imperfection_factor,
        "critical_force_y": critical_force_y,
        "slenderness_y": slenderness_y,
        "auxiliary_factor_y": buckling_y["auxiliary_factor"],
        "unclamped_reduction_factor_y": buckling_y["unclamped_reduction_factor"],
        "reduction_factor_y": buckling_y["reduction_factor"],
        "buckling_resistance_y": buckling_resistance_y,
        "critical_force_z": critical_force_z,
        "slenderness_z": slenderness_z,
        "auxiliary_factor_z": buckling_z["auxiliary_factor"],
        "unclamped_reduction_factor_z": buckling_z["unclamped_reduction_factor"],
        "reduction_factor_z": buckling_z["reduction_factor"],
        "buckling_resistance_z": buckling_resistance_z,
        "critical_force_t": critical_force_t,
        "slenderness_t": slenderness_t,
        "auxiliary_factor_t": buckling_t["auxiliary_factor"],
        "unclamped_reduction_factor_t": buckling_t["unclamped_reduction_factor"],
        "reduction_factor_t": buckling_t["reduction_factor"],
        "buckling_resistance_t": buckling_resistance_t,
        "governing_buckling_resistance": governing_buckling_resistance,
        "governing_yield_strength": effective["governing_yield_strength"],
        "epsilon": effective["epsilon"],
        "section_class": effective["section_class"],
        "shear_modulus": effective["shear_modulus"],
        "cross_section_area": effective["cross_section_area"],
        "effective_area": effective["effective_area"],
        "area_reduction_factor": effective["area_reduction_factor"],
        "second_moment_of_area_y": effective["second_moment_of_area_y"],
        "second_moment_of_area_z": effective["second_moment_of_area_z"],
        "radius_of_gyration_y": effective["radius_of_gyration_y"],
        "radius_of_gyration_z": effective["radius_of_gyration_z"],
        "torsional_constant": effective["torsional_constant"],
    }
