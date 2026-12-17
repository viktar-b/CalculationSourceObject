"""Effective section properties for square hollow sections (SHS) in pure compression."""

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
from _cso_bindings.shared.en1993.material.yield_strength import (
    calculate as select_yield_strength,
)
from _cso_bindings.shared.en1993.plates.internal_element import (
    calculate as internal_plate_reduction,
)
from _cso_bindings.steel.blue_book.sections.shs.calculate import (
    calculate as section_properties,
)
from shared.en1993.material.grades import En10025Part, SteelGrade


@calculation(
    id="blue-book-shs-effective-compression",
    title="Blue Book: Square hollow section effective properties (pure compression)",
    metadata={
        "ogFixture": "fixtures/og-cso/30-pure-compression-effective-section-properties-hot-formed-square-hollow-sections-wsw18d572f5.json",
        "ogSourceId": "wsw18d572f5",
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-5 / SCI P363",
    },
)
@section(
    id="effective-compression",
    title="Effective section properties in pure compression",
    root=True,
)
def calculate(
    section_depth: Annotated[
        float, symbol(glyph="h_{t}", description="Section depth", unit="mm")
    ] = 200.0,
    section_thickness: Annotated[
        float, symbol(glyph="t_{t}", description="Section thickness", unit="mm")
    ] = 12.5,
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
) -> CalculationResults:
    text(
        id="scope",
        content=(
            "Cross-section classification and effective area in uniform pure "
            "compression (psi = 1.0) for a square hollow section (SHS) per "
            "BS EN 1993-1-1 Table 5.2 (sheet 1 of 3), BS EN 1993-1-5 Cl. 4.4(2) "
            "and Table 4.1, and SCI P363, matching frozen fixture #30 "
            "(wsw18d572f5). Gross section properties compose "
            "steel/blue_book/sections/shs and therefore use the BS EN 10219-2 "
            "Annex B tiered corner radii (r_in = t_t, 1.5 t_t, 2 t_t and "
            "r_out = 2 t_t, 2.5 t_t, 3 t_t for t_t <= 6, 6 < t_t <= 10, and "
            "t_t > 10 mm) matching fixtures #22 and #30; for BS EN 10210-1/2 "
            "hot-finished hollow sections, check r_in = t_t, r_out = 1.5 t_t "
            "and BS EN 10210-1 nominal yield strengths for project use. The "
            "flat width follows EN 1993-1-1 Table 5.2 for hollow sections, "
            "c = h_t - 3 t_t (c/t = (h_t - 3 t_t) / t_t). For Class 4 sections "
            "(c/t > 42 epsilon), A_eff reduces all four identical flat faces: "
            "A_eff = A_t - 4 c t_t (1 - rho) = A_t - 4 t_t^2 (c/t) (1 - rho), "
            "matching fixture #30's factor of 4. Class 1 to 3 sections retain "
            "the full gross area A_t even when c/t falls between the Winter "
            "threshold (lambda_p = 0.6732) and 42 epsilon. "
            "Intentional differences versus fixture #30: fixed the "
            "'BS EN 1993-1-4 Table 4.1' citation typo on k_sigma to "
            "'BS EN 1993-1-5 Table 4.1' via shared/en1993/plates/internal_element; "
            "replaced the inline yield-strength ladder (which hardcoded "
            "f_y,420 = 420 N/mm^2 without thickness stepping and returned -1 "
            "for unknown grades) with shared/en1993/material/yield_strength "
            "across EN 10025-2/-3/-4 (adding en10025_part and S235, enforcing "
            "valid grade/part combinations, and thickness-stepping S420 under "
            "EN 10025-3/-4); replaced boolean flags isClassOne..isClassFour "
            "with mutually exclusive int indicators (0 or 1) plus integer "
            "section_class (1 to 4); clamped rho <= 1.0 directly in "
            "internal_element instead of emitting a separate checkPsi boolean; "
            "and restored blank descriptions and normalized dimensionless units "
            "from '-' to ''. Effective section properties only; does not "
            "establish compression resistance, buckling capacity, or code "
            "compliance."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption="Schematic square hollow section showing side dimension h_t, wall thickness t_t, corner radii r_in and r_out, and EN 1993-1-1 centroidal axes y-y and z-z.",
        alt="Schematic square hollow section of outer width and depth h_t, wall thickness t_t, inner corner radius r_in, outer corner radius r_out, and orthogonal centroidal axes y and z.",
    )

    profile = section_properties(
        section_depth=section_depth,
        section_thickness=section_thickness,
        young_modulus=young_modulus,
        poisson_ratio=poisson_ratio,
        density=density,
    )
    material = select_yield_strength(
        thickness=section_thickness,
        steel_grade=steel_grade,
        en10025_part=en10025_part,
    )
    plate = internal_plate_reduction(
        slenderness_ratio=profile["local_buckling_ratio"],
        yield_strength=material["yield_strength"],
        stress_ratio=1.0,
    )

    with document_section(id="classification", title="Cross-section classification"):
        section_class: Annotated[
            int,
            symbol(
                id="C_sec",
                glyph='C_{"sec"}',
                description="Cross-section class in pure compression (1 to 4)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 1 of 3)",
            ),
        ] = (
            1
            if profile["local_buckling_ratio"] <= 33 * plate["epsilon"]
            else 2
            if profile["local_buckling_ratio"] <= 38 * plate["epsilon"]
            else 3
            if profile["local_buckling_ratio"] <= 42 * plate["epsilon"]
            else 4
        )

        is_class_one: Annotated[
            int,
            symbol(
                id="is_class_one",
                glyph='"isClassOne"',
                description="Class 1 indicator (1 if c/t <= 33 epsilon, else 0)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 1 of 3)",
            ),
        ] = 1 if section_class == 1 else 0

        is_class_two: Annotated[
            int,
            symbol(
                id="is_class_two",
                glyph='"isClassTwo"',
                description="Class 2 indicator (1 if 33 epsilon < c/t <= 38 epsilon, else 0)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 1 of 3)",
            ),
        ] = 1 if section_class == 2 else 0

        is_class_three: Annotated[
            int,
            symbol(
                id="is_class_three",
                glyph='"isClassThree"',
                description="Class 3 indicator (1 if 38 epsilon < c/t <= 42 epsilon, else 0)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 1 of 3)",
            ),
        ] = 1 if section_class == 3 else 0

        is_class_four: Annotated[
            int,
            symbol(
                id="is_class_four",
                glyph='"isClassFour"',
                description="Class 4 indicator (1 if c/t > 42 epsilon, else 0)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 1 of 3)",
            ),
        ] = 1 if section_class == 4 else 0

    with document_section(id="effective-properties", title="Effective section area"):
        effective_area: Annotated[
            float,
            symbol(
                id="A_eff",
                glyph='A_{"eff"}',
                description="Effective cross-sectional area in pure compression",
                unit="mm^2",
                comment="BS EN 1993-1-5 Cl. 4.4(2); reduces all four flat faces when Class 4",
            ),
        ] = (
            profile["cross_section_area"]
            - 4
            * section_thickness**2
            * profile["local_buckling_ratio"]
            * (1 - plate["reduction_factor"])
            if is_class_four == 1
            else profile["cross_section_area"]
        )

        area_reduction_factor: Annotated[
            float,
            symbol(
                id="Delta_a_reduction",
                glyph='Delta_{a,"reduction"}',
                description="Ratio of effective area to gross cross-sectional area",
                unit="",
                comment="BS EN 1993-1-5 Cl. 4.4(2)",
            ),
        ] = effective_area / profile["cross_section_area"]

    return {
        "governing_yield_strength": material["yield_strength"],
        "epsilon": plate["epsilon"],
        "buckling_factor": plate["buckling_factor"],
        "plate_slenderness": plate["plate_slenderness"],
        "reduction_factor": plate["reduction_factor"],
        "is_class_one": is_class_one,
        "is_class_two": is_class_two,
        "is_class_three": is_class_three,
        "is_class_four": is_class_four,
        "section_class": section_class,
        "effective_area": effective_area,
        "area_reduction_factor": area_reduction_factor,
        "shear_modulus": profile["shear_modulus"],
        "cross_section_area": profile["cross_section_area"],
        "mass_per_metre_length": profile["mass_per_metre_length"],
        "local_buckling_ratio": profile["local_buckling_ratio"],
        "second_moment_of_area": profile["second_moment_of_area"],
        "second_moment_of_area_y": profile["second_moment_of_area_y"],
        "second_moment_of_area_z": profile["second_moment_of_area_z"],
        "radius_of_gyration": profile["radius_of_gyration"],
        "radius_of_gyration_y": profile["radius_of_gyration_y"],
        "radius_of_gyration_z": profile["radius_of_gyration_z"],
        "torsional_constant": profile["torsional_constant"],
    }
