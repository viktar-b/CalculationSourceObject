"""Gross section properties for back-to-back equal leg angles (SCI P363)."""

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


@calculation(
    id="blue-book-back-to-back-equal-angles",
    title="Blue Book: Back-to-back equal angle properties",
    metadata={
        "ogFixture": "fixtures/og-cso/27-basic-section-properties-back-to-back-equal-angles-wsw6216df5d.json",
        "ogSourceId": "wsw6216df5d",
        "standard": "BS EN 1993-1-1 / SCI P363",
    },
)
@section(
    id="back-to-back-equal-angles",
    title="Back-to-back equal angle section properties",
    root=True,
)
def calculate(
    side_length: Annotated[
        float, symbol(glyph="h_{t}", description="Side length", unit="mm")
    ] = 65.0,
    thickness: Annotated[
        float, symbol(glyph="t_{t}", description="Leg thickness", unit="mm")
    ] = 7.0,
    root_radius: Annotated[
        float, symbol(glyph="r_{root}", description="Root radius", unit="mm")
    ] = 9.0,
    toe_radius: Annotated[
        float, symbol(glyph="r_{toe}", description="Toe radius", unit="mm")
    ] = 4.5,
    angle_spacing: Annotated[
        float, symbol(glyph="s_{t}", description="Space between angles", unit="mm")
    ] = 0.0,
    young_modulus: Annotated[
        float,
        symbol(
            glyph="E_{t}",
            description="Young's modulus",
            unit="N/mm^2",
            comment="Reference only; unused in geometric formulas.",
        ),
    ] = 210000.0,
    poisson_ratio: Annotated[
        float,
        symbol(
            glyph="ν_{t}",
            description="Poisson's ratio",
            unit="",
            comment="Reference only; unused in geometric formulas.",
        ),
    ] = 0.3,
    density: Annotated[
        float, symbol(glyph="rho_{t}", description="Density", unit="kg/m^3")
    ] = 7850.0,
) -> CalculationResults:
    assert side_length > 0, "Side length h_t must be positive."
    assert thickness > 0, "Leg thickness t_t must be positive."
    assert thickness < side_length, "Leg thickness must be less than side length (t_t < h_t)."
    assert root_radius >= 0, "Root radius r_root must be non-negative."
    assert toe_radius >= 0, "Toe radius r_toe must be non-negative."
    assert toe_radius <= thickness, "Toe radius must not exceed leg thickness (r_toe ≤ t_t)."
    assert (
        root_radius + toe_radius <= side_length - thickness
    ), "Root and toe radii must fit along the inner leg face (r_root + r_toe ≤ h_t − t_t)."
    assert angle_spacing >= 0, "Space between angles s_t must be non-negative."
    assert young_modulus > 0, "Young's modulus E_t must be positive."
    assert (
        -1 < poisson_ratio < 0.5
    ), "Poisson's ratio must satisfy −1 < ν_t < 0.5."
    assert density > 0, "Density ρ_t must be positive."

    text(
        id="scope",
        content=(
            "Gross section properties for two hot-rolled equal leg angles "
            "arranged back-to-back (T-configuration, horizontal legs at top, "
            "vertical legs separated by gusset gap s_t ≥ 0) to BS EN 10056-1, "
            "SCI P363 (Blue Book), and BS EN 1993-1-1. Default parameters "
            "represent 2 × 65 × 65 × 7 (r_root = r_1 = 9 mm, r_toe = r_2 = 4.5 mm, "
            "s_t = 0 mm) when run standalone. Retains legacy BS 5950 axis names: "
            "x-x is the horizontal centroidal axis (corresponding to EN 1993-1-1 "
            "y-y) and y-y is the vertical axis of symmetry through the gap "
            "(corresponding to EN 1993-1-1 z-z). Symbol convention relative to "
            "EN 1993-1-1 / SCI P363: K denotes radius of gyration (i) and S "
            "denotes elastic section modulus (W_el) — not BS 5950 plastic modulus "
            "S. Single-angle centroid coordinates C_y and C_x are measured from "
            "the outer leg toes (so distance from the outer back is h_t − C_x), "
            "and exact circular-spandrel local inertia factor γ_sp,local is used "
            "for root and toe fillets. Material properties E_t, ν_t, and G_t are "
            "included for reference only; all section properties are purely "
            "geometric. Assumes the two angles act compositely as a compound "
            "section (interconnection spacing checks are out of scope). Does not "
            "establish structural capacity or code compliance."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Schematic back-to-back equal leg angles showing overall breadth "
            "b_total, leg length h_t, thickness t_t, root radius r_root (r_1), "
            "toe radius r_toe (r_2), gap s_t (shown open for s_t > 0), compound "
            "centroid C, single-angle centroid coordinates C_x and C_y, centroid "
            "offset d_x, and compound axes x-x and y-y."
        ),
        alt=(
            "Schematic pair of equal leg angles arranged back-to-back in a T "
            "shape with horizontal legs along the top and vertical legs pointing "
            "down separated by schematic gap s_t, showing overall breadth b_total, "
            "side length h_t, thickness t_t, root radius r_root, toe radius r_toe, "
            "compound centroid C, single-angle centroids at distances C_x and C_y "
            "from the outer toes, horizontal offset d_x from the symmetry axis, "
            "horizontal centroidal axis x-x, and vertical symmetry axis y-y."
        ),
    )

    with document_section(id="material", title="Material properties"):
        shear_modulus: Annotated[
            float,
            symbol(
                id="G_t",
                glyph="G_{t}",
                description="Shear modulus",
                unit="N/mm^2",
                comment="Reference only; unused in geometric formulas.",
            ),
        ] = young_modulus / (2 * (1 + poisson_ratio))

    with document_section(
        id="area-and-centroid", title="Geometry, area, mass and centroid"
    ):
        overall_breadth: Annotated[
            float,
            symbol(
                id="b_total",
                glyph="b_{total}",
                description="Overall breadth",
                unit="mm",
            ),
        ] = 2 * side_length + angle_spacing

        web_area: Annotated[
            float,
            symbol(
                id="A_web",
                glyph="A_{web}",
                description="Single-angle vertical leg area excluding heel overlap",
                unit="mm^2",
            ),
        ] = (side_length - thickness) * thickness

        flange_area: Annotated[
            float,
            symbol(
                id="A_flange",
                glyph="A_{flange}",
                description="Single-angle horizontal leg area including heel",
                unit="mm^2",
            ),
        ] = side_length * thickness

        root_fillet_area: Annotated[
            float,
            symbol(
                id="A_root",
                glyph="A_{root}",
                description="Single-angle root fillet area (added spandrel)",
                unit="mm^2",
            ),
        ] = (1 - math.pi / 4) * root_radius**2

        toe_fillet_area: Annotated[
            float,
            symbol(
                id="A_toe",
                glyph="A_{toe}",
                description="Single toe rounding area (removed spandrel)",
                unit="mm^2",
            ),
        ] = -(1 - math.pi / 4) * toe_radius**2

        cross_section_area: Annotated[
            float,
            symbol(
                id="A_t",
                glyph="A_{t}",
                description="Total cross-sectional area",
                unit="mm^2",
            ),
        ] = 2 * (web_area + flange_area + root_fillet_area + 2 * toe_fillet_area)

        mass_per_metre_length: Annotated[
            float,
            symbol(
                id="m_m",
                glyph="m_{m}",
                description="Mass per metre length",
                unit="kg/m",
            ),
        ] = cross_section_area * density / 10**6

        web_centroid_y: Annotated[
            float,
            symbol(
                id="y_web",
                glyph="y_{web}",
                description="Centroid distance of vertical leg from bottom toe",
                unit="mm",
            ),
        ] = (side_length - thickness) / 2

        flange_centroid_y: Annotated[
            float,
            symbol(
                id="y_flange",
                glyph="y_{flange}",
                description="Centroid distance of horizontal leg from bottom toe",
                unit="mm",
            ),
        ] = side_length - thickness / 2

        root_fillet_centroid_y: Annotated[
            float,
            symbol(
                id="y_root",
                glyph="y_{root}",
                description="Centroid distance of root fillet from bottom toe",
                unit="mm",
            ),
        ] = (side_length - thickness - root_radius) + (2 * root_radius) / (
            3 * (4 - math.pi)
        )

        flange_toe_centroid_y: Annotated[
            float,
            symbol(
                id="y_toe_f",
                glyph="y_{toe,f}",
                description="Centroid distance of horizontal-leg toe spandrel from bottom toe",
                unit="mm",
            ),
        ] = (side_length - thickness + toe_radius) - (2 * toe_radius) / (
            3 * (4 - math.pi)
        )

        web_toe_centroid_y: Annotated[
            float,
            symbol(
                id="y_toe_w",
                glyph="y_{toe,w}",
                description="Centroid distance of vertical-leg toe spandrel from bottom toe",
                unit="mm",
            ),
        ] = toe_radius - (2 * toe_radius) / (3 * (4 - math.pi))

        single_angle_centroid_y: Annotated[
            float,
            symbol(
                id="C_y",
                glyph="C_{y}",
                description="Vertical distance from bottom leg toe to centroid",
                unit="mm",
            ),
        ] = (
            2
            * (
                flange_area * flange_centroid_y
                + web_area * web_centroid_y
                + root_fillet_area * root_fillet_centroid_y
                + toe_fillet_area * flange_toe_centroid_y
                + toe_fillet_area * web_toe_centroid_y
            )
            / cross_section_area
        )

        single_angle_centroid_x: Annotated[
            float,
            symbol(
                id="C_x",
                glyph="C_{x}",
                description="Horizontal distance from outer leg toe to single-angle centroid",
                unit="mm",
                comment="Equals C_y by equal-leg symmetry.",
            ),
        ] = single_angle_centroid_y

    with document_section(
        id="inertia-and-moduli", title="Second moments of area and moduli"
    ):
        single_angle_web_second_moment: Annotated[
            float,
            symbol(
                id="I_web",
                glyph="I_{web}",
                description="Single-angle vertical leg second moment of area about x-x",
                unit="mm^4",
            ),
        ] = (
            web_area * (side_length - thickness) ** 2 / 12
            + web_area * (web_centroid_y - single_angle_centroid_y) ** 2
        )

        single_angle_flange_second_moment: Annotated[
            float,
            symbol(
                id="I_flange",
                glyph="I_{flange}",
                description="Single-angle horizontal leg second moment of area about x-x",
                unit="mm^4",
            ),
        ] = (
            flange_area * thickness**2 / 12
            + flange_area * (flange_centroid_y - single_angle_centroid_y) ** 2
        )

        spandrel_second_moment_factor: Annotated[
            float,
            symbol(
                id="gamma_yy_local",
                glyph="gamma_{sp,local}",
                description="Centroidal second-moment factor for a circular spandrel",
                unit="",
            ),
        ] = 1 / 3 - math.pi / 16 - 1 / (9 * (4 - math.pi))

        single_angle_root_second_moment: Annotated[
            float,
            symbol(
                id="I_root",
                glyph="I_{root}",
                description="Single-angle root fillet second moment of area about x-x",
                unit="mm^4",
            ),
        ] = spandrel_second_moment_factor * root_radius**4 + root_fillet_area * (
            root_fillet_centroid_y - single_angle_centroid_y
        ) ** 2

        single_angle_toes_second_moment: Annotated[
            float,
            symbol(
                id="I_toes",
                glyph="I_{toes}",
                description="Single-angle toe rounding second moment of area about x-x",
                unit="mm^4",
            ),
        ] = (
            -2 * spandrel_second_moment_factor * toe_radius**4
            + toe_fillet_area * (flange_toe_centroid_y - single_angle_centroid_y) ** 2
            + toe_fillet_area * (web_toe_centroid_y - single_angle_centroid_y) ** 2
        )

        second_moment_of_area_xx: Annotated[
            float,
            symbol(
                id="I_xx",
                glyph='I_{"xx"}',
                description="Second moment of area about horizontal axis x-x",
                unit="mm^4",
            ),
        ] = 2 * (
            single_angle_web_second_moment
            + single_angle_flange_second_moment
            + single_angle_root_second_moment
            + single_angle_toes_second_moment
        )

        centroid_horizontal_offset: Annotated[
            float,
            symbol(
                id="d_x",
                glyph="d_{x}",
                description="Horizontal distance from symmetry axis y-y to single-angle centroid",
                unit="mm",
            ),
        ] = (side_length - single_angle_centroid_x) + angle_spacing / 2

        second_moment_of_area_yy: Annotated[
            float,
            symbol(
                id="I_yy",
                glyph="I_{yy}",
                description="Second moment of area about vertical symmetry axis y-y",
                unit="mm^4",
            ),
        ] = (
            second_moment_of_area_xx
            + cross_section_area * centroid_horizontal_offset**2
        )

        radius_of_gyration_xx: Annotated[
            float,
            symbol(
                id="K_x",
                glyph="K_{x}",
                description="Radius of gyration about axis x-x",
                unit="mm",
            ),
        ] = math.sqrt(second_moment_of_area_xx / cross_section_area)

        radius_of_gyration_yy: Annotated[
            float,
            symbol(
                id="K_y",
                glyph="K_{y}",
                description="Radius of gyration about axis y-y",
                unit="mm",
            ),
        ] = math.sqrt(second_moment_of_area_yy / cross_section_area)

        elastic_section_modulus_xx: Annotated[
            float,
            symbol(
                id="S_xx",
                glyph='S_{"xx"}',
                description="Elastic section modulus about axis x-x (to bottom toe)",
                unit="mm^3",
            ),
        ] = second_moment_of_area_xx / single_angle_centroid_y

        elastic_section_modulus_yy: Annotated[
            float,
            symbol(
                id="S_yy",
                glyph="S_{yy}",
                description="Elastic section modulus about axis y-y",
                unit="mm^3",
            ),
        ] = second_moment_of_area_yy / (0.5 * overall_breadth)

    return {
        "shear_modulus": shear_modulus,
        "overall_breadth": overall_breadth,
        "web_area": web_area,
        "flange_area": flange_area,
        "root_fillet_area": root_fillet_area,
        "toe_fillet_area": toe_fillet_area,
        "cross_section_area": cross_section_area,
        "mass_per_metre_length": mass_per_metre_length,
        "web_centroid_y": web_centroid_y,
        "flange_centroid_y": flange_centroid_y,
        "root_fillet_centroid_y": root_fillet_centroid_y,
        "flange_toe_centroid_y": flange_toe_centroid_y,
        "web_toe_centroid_y": web_toe_centroid_y,
        "single_angle_centroid_x": single_angle_centroid_x,
        "single_angle_centroid_y": single_angle_centroid_y,
        "single_angle_web_second_moment": single_angle_web_second_moment,
        "single_angle_flange_second_moment": single_angle_flange_second_moment,
        "spandrel_second_moment_factor": spandrel_second_moment_factor,
        "single_angle_root_second_moment": single_angle_root_second_moment,
        "single_angle_toes_second_moment": single_angle_toes_second_moment,
        "second_moment_of_area_xx": second_moment_of_area_xx,
        "centroid_horizontal_offset": centroid_horizontal_offset,
        "second_moment_of_area_yy": second_moment_of_area_yy,
        "radius_of_gyration_xx": radius_of_gyration_xx,
        "radius_of_gyration_yy": radius_of_gyration_yy,
        "elastic_section_modulus_xx": elastic_section_modulus_xx,
        "elastic_section_modulus_yy": elastic_section_modulus_yy,
    }
