"""Gross section properties for back-to-back unequal leg angles."""

import math
from typing import Annotated, Final

from cso_python import (
    CalculationResults,
    calculation,
    document_section,
    figure,
    section,
    symbol,
    text,
)

from standards.en1993.gen1.cen.clauses.material.constants import STEEL_DENSITY

from .inputs import (
    AngleOrientation,
    AngleSpacing,
    LegThickness,
    LongLegLength,
    RootRadius,
    ShortLegLength,
    ToeRadius,
)


@calculation(
    id="en1993-back-to-back-unequal-angles",
    title="EN 1993: Back-to-back unequal angles properties",
    metadata={
        "standard": "EN 1993-1-1 / EN 10056-1",
        "keyOutputs": [
            "area",
            "mass_per_metre",
            "second_moment_y",
            "second_moment_z",
        ],
    },
)
@section(
    id="back-to-back-unequal-angles",
    title="Back-to-back unequal angle section properties",
    root=True,
)
def calculate(
    long_leg: LongLegLength = 150.0,
    short_leg: ShortLegLength = 90.0,
    thickness: LegThickness = 12.0,
    root_radius: RootRadius = 12.0,
    toe_radius: ToeRadius = 6.0,
    angle_spacing: AngleSpacing = 10.0,
    angle_orientation: AngleOrientation = 1,
) -> CalculationResults:
    assert long_leg >= short_leg, "Long leg must be at least the short leg (h_t >= b_t)."
    assert thickness < short_leg, "Leg thickness must be less than short leg length (t_t < b_t)."
    assert toe_radius <= thickness, "Toe radius must not exceed leg thickness (r_toe <= t_t)."
    assert (
        root_radius + toe_radius <= short_leg - thickness
    ), "Root and toe radii must fit along the inner short-leg face (r_root + r_toe <= b_t - t_t)."

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Back-to-back unequal leg angles with vertical back-to-back legs h_v, "
            "horizontal outstand legs b_h, gap s_t, EN 1993-1-1 horizontal axis y-y, "
            "and vertical symmetry axis z-z (r_root = r_1, r_toe = r_2)."
        ),
        alt=(
            "Schematic pair of unequal leg angles arranged back-to-back in a T "
            "shape with vertical legs h_v separated by gap s_t and horizontal "
            "outstand legs b_h along the top, showing overall breadth b_total, "
            "thickness t_t, root radius r_root, toe radius r_toe, compound "
            "centroid C, single-angle centroid coordinates C_y and C_z, horizontal "
            "offset d_y, horizontal axis y-y, and vertical symmetry axis z-z."
        ),
    )

    text(
        id="scope",
        content=(
            "- Assumes full composite action across gap s_t >= 0; excludes interconnection spacing checks.\n"
            "- Measures C_y and C_z from outer leg toes with exact circular spandrel self-inertia γ_{sp}.\n"
            "- Shear area A_{v,z} uses both vertical back-to-back legs (2 h_v t_t); primary warping I_w is neglected as zero."
        ),
    )

    with document_section(
        id="area-and-centroid", title="Geometry, area, mass, shear area and centroid"
    ):
        vertical_leg: Annotated[
            float,
            symbol(
                id="h_v",
                glyph="h_{v}",
                description="Back-to-back vertical leg length",
                unit="mm",
            ),
        ] = long_leg if angle_orientation == 1 else short_leg

        horizontal_leg: Annotated[
            float,
            symbol(
                id="b_h",
                glyph="b_{h}",
                description="Horizontal outstand leg length of each angle",
                unit="mm",
            ),
        ] = short_leg if angle_orientation == 1 else long_leg

        overall_breadth: Annotated[
            float,
            symbol(
                id="b_total",
                glyph="b_{total}",
                description="Overall compound breadth (2 b_h + s_t)",
                unit="mm",
            ),
        ] = 2.0 * horizontal_leg + angle_spacing

        web_area: Annotated[
            float,
            symbol(
                id="A_web",
                glyph="A_{web}",
                description="Single-angle vertical leg area excluding heel overlap",
                unit="mm^2",
            ),
        ] = (vertical_leg - thickness) * thickness

        flange_area: Annotated[
            float,
            symbol(
                id="A_flange",
                glyph="A_{flange}",
                description="Single-angle horizontal leg area including heel",
                unit="mm^2",
            ),
        ] = horizontal_leg * thickness

        root_fillet_area: Annotated[
            float,
            symbol(
                id="A_root",
                glyph="A_{root}",
                description="Single-angle root fillet area (added spandrel)",
                unit="mm^2",
            ),
        ] = (1.0 - math.pi / 4.0) * root_radius**2

        toe_fillet_area: Annotated[
            float,
            symbol(
                id="A_toe",
                glyph="A_{toe}",
                description="Single toe rounding area (removed spandrel)",
                unit="mm^2",
            ),
        ] = -(1.0 - math.pi / 4.0) * toe_radius**2

        area: Annotated[
            float,
            symbol(
                id="A_sec",
                glyph="A_{sec}",
                description="Total gross cross-sectional area",
                unit="mm^2",
            ),
        ] = 2.0 * (web_area + flange_area + root_fillet_area + 2.0 * toe_fillet_area)

        mass_per_metre: Annotated[
            float,
            symbol(
                id="m_L",
                glyph="m_{L}",
                description="Mass per unit length",
                unit="kg/m",
            ),
        ] = area * STEEL_DENSITY / 1.0e6

        single_angle_perimeter: Annotated[
            float,
            symbol(
                id="P_1",
                glyph="P_{1}",
                description="Outer perimeter of one unequal leg angle",
                unit="mm",
            ),
        ] = (
            2.0 * (long_leg + short_leg)
            - (2.0 - math.pi / 2.0) * root_radius
            - (4.0 - math.pi) * toe_radius
        )

        surface_area_per_metre: Annotated[
            float,
            symbol(
                id="A_m",
                glyph="A_{m}",
                description="Exposed outer surface area per unit length (deducts touching back faces when s_t = 0)",
                unit="m^2/m",
            ),
        ] = (
            (2.0 * single_angle_perimeter - 2.0 * vertical_leg) / 1000.0
            if angle_spacing == 0.0
            else 2.0 * single_angle_perimeter / 1000.0
        )

        surface_area_per_tonne: Annotated[
            float,
            symbol(
                id="A_m_t",
                glyph="A_{m,t}",
                description="Surface area per tonne of steel",
                unit="m^2/t",
                comment="Factor 1000 converts kg/m to t/m",
            ),
        ] = 1000.0 * surface_area_per_metre / mass_per_metre

        long_leg_slenderness_ratio: Annotated[
            float,
            symbol(
                id="h_t_t_t",
                glyph="h_{t}/t_{t}",
                description="Long-leg full width-to-thickness ratio",
                unit="",
            ),
        ] = long_leg / thickness

        short_leg_slenderness_ratio: Annotated[
            float,
            symbol(
                id="b_t_t_t",
                glyph="b_{t}/t_{t}",
                description="Short-leg full width-to-thickness ratio",
                unit="",
            ),
        ] = short_leg / thickness

        mean_leg_slenderness_ratio: Annotated[
            float,
            symbol(
                id="r_mean",
                glyph="r_{mean}",
                description="Mean leg width-to-thickness ratio (h_t + b_t) / (2 t_t)",
                unit="",
            ),
        ] = (long_leg + short_leg) / (2.0 * thickness)

        shear_area_z: Annotated[
            float,
            symbol(
                id="A_v_z",
                glyph="A_{v,z}",
                description="Nominal shear area of the two vertical stem legs (2 h_v t_t)",
                unit="mm^2",
            ),
        ] = 2.0 * vertical_leg * thickness

        web_centroid_z: Annotated[
            float,
            symbol(
                id="z_web",
                glyph="z_{web}",
                description="Centroid distance of vertical leg from bottom toe",
                unit="mm",
            ),
        ] = (vertical_leg - thickness) / 2.0

        flange_centroid_z: Annotated[
            float,
            symbol(
                id="z_flange",
                glyph="z_{flange}",
                description="Centroid distance of horizontal leg from bottom toe",
                unit="mm",
            ),
        ] = vertical_leg - thickness / 2.0

        root_fillet_centroid_z: Annotated[
            float,
            symbol(
                id="z_root",
                glyph="z_{root}",
                description="Centroid distance of root fillet from bottom toe",
                unit="mm",
            ),
        ] = (vertical_leg - thickness - root_radius) + (2.0 * root_radius) / (
            3.0 * (4.0 - math.pi)
        )

        flange_toe_centroid_z: Annotated[
            float,
            symbol(
                id="z_toe_f",
                glyph="z_{toe,f}",
                description="Centroid distance of horizontal-leg toe spandrel from bottom toe",
                unit="mm",
            ),
        ] = (vertical_leg - thickness + toe_radius) - (2.0 * toe_radius) / (
            3.0 * (4.0 - math.pi)
        )

        web_toe_centroid_z: Annotated[
            float,
            symbol(
                id="z_toe_w",
                glyph="z_{toe,w}",
                description="Centroid distance of vertical-leg toe spandrel from bottom toe",
                unit="mm",
            ),
        ] = toe_radius - (2.0 * toe_radius) / (3.0 * (4.0 - math.pi))

        centroid_from_toe_z: Annotated[
            float,
            symbol(
                id="C_z",
                glyph="C_{z}",
                description="Vertical distance from bottom leg toe to compound centroidal axis y-y",
                unit="mm",
            ),
        ] = (
            2.0
            * (
                flange_area * flange_centroid_z
                + web_area * web_centroid_z
                + root_fillet_area * root_fillet_centroid_z
                + toe_fillet_area * flange_toe_centroid_z
                + toe_fillet_area * web_toe_centroid_z
            )
            / area
        )

        flange_centroid_y: Annotated[
            float,
            symbol(
                id="y_flange",
                glyph="y_{flange}",
                description="Centroid distance of horizontal leg from outer horizontal toe",
                unit="mm",
            ),
        ] = horizontal_leg / 2.0

        web_centroid_y: Annotated[
            float,
            symbol(
                id="y_web",
                glyph="y_{web}",
                description="Centroid distance of vertical leg from outer horizontal toe",
                unit="mm",
            ),
        ] = horizontal_leg - thickness / 2.0

        root_fillet_centroid_y: Annotated[
            float,
            symbol(
                id="y_root",
                glyph="y_{root}",
                description="Centroid distance of root fillet from outer horizontal toe",
                unit="mm",
            ),
        ] = (horizontal_leg - thickness - root_radius) + (2.0 * root_radius) / (
            3.0 * (4.0 - math.pi)
        )

        web_toe_centroid_y: Annotated[
            float,
            symbol(
                id="y_toe_w",
                glyph="y_{toe,w}",
                description="Centroid distance of vertical-leg toe spandrel from outer horizontal toe",
                unit="mm",
            ),
        ] = (horizontal_leg - thickness + toe_radius) - (2.0 * toe_radius) / (
            3.0 * (4.0 - math.pi)
        )

        flange_toe_centroid_y: Annotated[
            float,
            symbol(
                id="y_toe_f",
                glyph="y_{toe,f}",
                description="Centroid distance of horizontal-leg toe spandrel from outer horizontal toe",
                unit="mm",
            ),
        ] = toe_radius - (2.0 * toe_radius) / (3.0 * (4.0 - math.pi))

        single_angle_centroid_y: Annotated[
            float,
            symbol(
                id="C_y",
                glyph="C_{y}",
                description="Horizontal distance from outer horizontal toe to single-angle centroid",
                unit="mm",
            ),
        ] = (
            2.0
            * (
                flange_area * flange_centroid_y
                + web_area * web_centroid_y
                + root_fillet_area * root_fillet_centroid_y
                + toe_fillet_area * web_toe_centroid_y
                + toe_fillet_area * flange_toe_centroid_y
            )
            / area
        )

        centroid_offset_y: Annotated[
            float,
            symbol(
                id="d_y",
                glyph="d_{y}",
                description="Horizontal distance from symmetry axis z-z to single-angle centroid",
                unit="mm",
            ),
        ] = (horizontal_leg - single_angle_centroid_y) + angle_spacing / 2.0

    with document_section(
        id="inertia-and-moduli", title="Second moments of area and moduli"
    ):
        spandrel_second_moment_factor: Annotated[
            float,
            symbol(
                id="gamma_sp",
                glyph="γ_{sp}",
                description="Centroidal second-moment factor for a circular spandrel",
                unit="",
            ),
        ] = 1.0 / 3.0 - math.pi / 16.0 - 1.0 / (9.0 * (4.0 - math.pi))

        single_angle_web_second_moment_y: Annotated[
            float,
            symbol(
                id="I_y_web",
                glyph="I_{y,web}",
                description="Single-angle vertical leg second moment of area about y-y",
                unit="mm^4",
            ),
        ] = (
            web_area * (vertical_leg - thickness) ** 2 / 12.0
            + web_area * (web_centroid_z - centroid_from_toe_z) ** 2
        )

        single_angle_flange_second_moment_y: Annotated[
            float,
            symbol(
                id="I_y_fl",
                glyph="I_{y,fl}",
                description="Single-angle horizontal leg second moment of area about y-y",
                unit="mm^4",
            ),
        ] = (
            flange_area * thickness**2 / 12.0
            + flange_area * (flange_centroid_z - centroid_from_toe_z) ** 2
        )

        single_angle_root_second_moment_y: Annotated[
            float,
            symbol(
                id="I_y_root",
                glyph="I_{y,root}",
                description="Single-angle root fillet second moment of area about y-y",
                unit="mm^4",
            ),
        ] = spandrel_second_moment_factor * root_radius**4 + root_fillet_area * (
            root_fillet_centroid_z - centroid_from_toe_z
        ) ** 2

        single_angle_toes_second_moment_y: Annotated[
            float,
            symbol(
                id="I_y_toes",
                glyph="I_{y,toes}",
                description="Single-angle toe rounding second moment of area about y-y",
                unit="mm^4",
            ),
        ] = (
            -2.0 * spandrel_second_moment_factor * toe_radius**4
            + toe_fillet_area * (flange_toe_centroid_z - centroid_from_toe_z) ** 2
            + toe_fillet_area * (web_toe_centroid_z - centroid_from_toe_z) ** 2
        )

        second_moment_y: Annotated[
            float,
            symbol(
                id="I_y",
                glyph="I_{y}",
                description="Second moment of area about horizontal axis y-y",
                unit="mm^4",
            ),
        ] = 2.0 * (
            single_angle_web_second_moment_y
            + single_angle_flange_second_moment_y
            + single_angle_root_second_moment_y
            + single_angle_toes_second_moment_y
        )

        single_angle_web_second_moment_z: Annotated[
            float,
            symbol(
                id="I_z_web",
                glyph="I_{z,web}",
                description="Single-angle vertical leg second moment of area about own vertical axis",
                unit="mm^4",
            ),
        ] = (
            web_area * thickness**2 / 12.0
            + web_area * (web_centroid_y - single_angle_centroid_y) ** 2
        )

        single_angle_flange_second_moment_z: Annotated[
            float,
            symbol(
                id="I_z_fl",
                glyph="I_{z,fl}",
                description="Single-angle horizontal leg second moment of area about own vertical axis",
                unit="mm^4",
            ),
        ] = (
            flange_area * horizontal_leg**2 / 12.0
            + flange_area * (flange_centroid_y - single_angle_centroid_y) ** 2
        )

        single_angle_root_second_moment_z: Annotated[
            float,
            symbol(
                id="I_z_root",
                glyph="I_{z,root}",
                description="Single-angle root fillet second moment of area about own vertical axis",
                unit="mm^4",
            ),
        ] = spandrel_second_moment_factor * root_radius**4 + root_fillet_area * (
            root_fillet_centroid_y - single_angle_centroid_y
        ) ** 2

        single_angle_toes_second_moment_z: Annotated[
            float,
            symbol(
                id="I_z_toes",
                glyph="I_{z,toes}",
                description="Single-angle toe rounding second moment of area about own vertical axis",
                unit="mm^4",
            ),
        ] = (
            -2.0 * spandrel_second_moment_factor * toe_radius**4
            + toe_fillet_area * (web_toe_centroid_y - single_angle_centroid_y) ** 2
            + toe_fillet_area * (flange_toe_centroid_y - single_angle_centroid_y) ** 2
        )

        single_angle_second_moment_z: Annotated[
            float,
            symbol(
                id="I_z_1",
                glyph="I_{z,1}",
                description="Single-angle second moment of area about its own vertical centroidal axis",
                unit="mm^4",
            ),
        ] = (
            single_angle_web_second_moment_z
            + single_angle_flange_second_moment_z
            + single_angle_root_second_moment_z
            + single_angle_toes_second_moment_z
        )

        second_moment_z: Annotated[
            float,
            symbol(
                id="I_z",
                glyph="I_{z}",
                description="Second moment of area about vertical symmetry axis z-z",
                unit="mm^4",
            ),
        ] = 2.0 * single_angle_second_moment_z + area * centroid_offset_y**2

        radius_of_gyration_y: Annotated[
            float,
            symbol(
                id="i_y",
                glyph="i_{y}",
                description="Radius of gyration about horizontal axis y-y",
                unit="mm",
            ),
        ] = math.sqrt(second_moment_y / area)

        radius_of_gyration_z: Annotated[
            float,
            symbol(
                id="i_z",
                glyph="i_{z}",
                description="Radius of gyration about vertical symmetry axis z-z",
                unit="mm",
            ),
        ] = math.sqrt(second_moment_z / area)

        elastic_modulus_y: Annotated[
            float,
            symbol(
                id="W_el_y",
                glyph="W_{el,y}",
                description="Minimum elastic section modulus about horizontal axis y-y",
                unit="mm^3",
            ),
        ] = second_moment_y / max(centroid_from_toe_z, vertical_leg - centroid_from_toe_z)

        elastic_modulus_z: Annotated[
            float,
            symbol(
                id="W_el_z",
                glyph="W_{el,z}",
                description="Elastic section modulus about vertical symmetry axis z-z",
                unit="mm^3",
            ),
        ] = second_moment_z / (0.5 * overall_breadth)

    with document_section(id="torsion-and-shear-centre", title="Shear centre, torsion and warping"):
        shear_centre_offset_z: Annotated[
            float,
            symbol(
                id="z_0",
                glyph="z_{0}",
                description="Distance along symmetry axis z-z between centroid and shear centre",
                unit="mm",
                comment="Thin-walled shear centre at flange mid-plane t_t / 2 from outer top face",
            ),
        ] = abs((vertical_leg - centroid_from_toe_z) - thickness / 2.0)

        torsion_junction_coefficient: Annotated[
            float,
            symbol(
                id="alpha_1",
                glyph="α_{1}",
                description="Root-junction torsional coefficient",
                unit="",
                comment="El Darwish & Johnston (1965)",
            ),
        ] = 0.0768 + 0.0479 * root_radius / thickness

        torsion_inscribed_diameter: Annotated[
            float,
            symbol(
                id="D_1",
                glyph="D_{1}",
                description="Diameter of largest inscribed circle at root",
                unit="mm",
            ),
        ] = 2.0 * (
            (3.0 * root_radius + 2.0 * thickness)
            - (2.0 * root_radius + thickness) * math.sqrt(2.0)
        )

        torsional_constant: Annotated[
            float,
            symbol(
                id="I_T",
                glyph="I_{T}",
                description="Combined St Venant torsional constant of the two angles",
                unit="mm^4",
            ),
        ] = 2.0 * (
            long_leg * thickness**3 / 3.0
            + (short_leg - thickness) * thickness**3 / 3.0
            + torsion_junction_coefficient * torsion_inscribed_diameter**4
            - 0.21 * thickness**4
        )

        warping_constant: Final[Annotated[
            float,
            symbol(
                id="I_w",
                glyph="I_{w}",
                description="Warping constant (conservatively neglected as zero)",
                unit="mm^6",
            ),
        ]] = 0.0

    return {
        "area": area,
        "mass_per_metre": mass_per_metre,
        "surface_area_per_metre": surface_area_per_metre,
        "surface_area_per_tonne": surface_area_per_tonne,
        "vertical_leg": vertical_leg,
        "horizontal_leg": horizontal_leg,
        "overall_breadth": overall_breadth,
        "long_leg_slenderness_ratio": long_leg_slenderness_ratio,
        "short_leg_slenderness_ratio": short_leg_slenderness_ratio,
        "mean_leg_slenderness_ratio": mean_leg_slenderness_ratio,
        "centroid_from_toe_z": centroid_from_toe_z,
        "single_angle_centroid_y": single_angle_centroid_y,
        "centroid_offset_y": centroid_offset_y,
        "shear_centre_offset_z": shear_centre_offset_z,
        "second_moment_y": second_moment_y,
        "second_moment_z": second_moment_z,
        "radius_of_gyration_y": radius_of_gyration_y,
        "radius_of_gyration_z": radius_of_gyration_z,
        "elastic_modulus_y": elastic_modulus_y,
        "elastic_modulus_z": elastic_modulus_z,
        "torsional_constant": torsional_constant,
        "warping_constant": warping_constant,
        "shear_area_z": shear_area_z,
    }
