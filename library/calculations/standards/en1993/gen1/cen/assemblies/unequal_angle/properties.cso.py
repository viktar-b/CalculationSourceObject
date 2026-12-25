"""Gross section properties for a hot-rolled unequal leg angle."""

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
    LegThickness,
    LongLegLength,
    RootRadius,
    ShortLegLength,
    ToeRadius,
)


@calculation(
    id="en1993-unequal-leg-angle",
    title="EN 1993: Unequal leg angle properties",
    metadata={
        "standard": "EN 1993-1-1 / EN 10056-1",
        "keyOutputs": [
            "area",
            "mass_per_metre",
            "second_moment_u",
            "second_moment_v",
        ],
    },
)
@section(id="unequal-leg-angle", title="Unequal leg angle section properties", root=True)
def calculate(
    long_leg: LongLegLength = 150.0,
    short_leg: ShortLegLength = 90.0,
    thickness: LegThickness = 12.0,
    root_radius: RootRadius = 12.0,
    toe_radius: ToeRadius = 6.0,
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
            "Unequal leg angle with long leg h_t, short leg b_t, thickness t_t, "
            "r_root = r_1, r_toe = r_2, centroid C at (c_y, c_z) from outer backs, "
            "geometric axes y-y and z-z, and rotated principal axes u-u and v-v at α_{pr}."
        ),
        alt=(
            "Schematic unequal leg angle cross-section with sharp outer heel at "
            "bottom-left, vertical long leg h_t, horizontal short leg b_t, leg "
            "thickness t_t, inner root fillet r_root, rounded inner toes r_toe, "
            "centroid C at distances c_y and c_z from outer backs, horizontal "
            "axis y, vertical axis z, and rotated principal axes u and v at angle alpha_pr."
        ),
    )

    text(
        id="scope",
        content=(
            "- Hot-rolled unequal leg angle (h_t >= b_t) with sharp outer heel, inner root fillet r_root, and rounded toes r_toe.\n"
            "- Includes exact circular spandrel self-inertia for fillets and reduces continuously to equal-leg angle properties when h_t = b_t.\n"
            "- Uses El Darwish & Johnston (1965) α_{1} for I_T, neglects primary warping (I_w = 0), and takes shear area A_{v,z} = h_t · t_t."
        ),
    )

    with document_section(id="area-and-centroid", title="Area, mass, shear area and centroid"):
        web_area: Annotated[
            float,
            symbol(
                id="A_web",
                glyph="A_{web}",
                description="Vertical long-leg area excluding heel overlap",
                unit="mm^2",
            ),
        ] = (long_leg - thickness) * thickness

        flange_area: Annotated[
            float,
            symbol(
                id="A_flange",
                glyph="A_{flange}",
                description="Horizontal short-leg area including heel",
                unit="mm^2",
            ),
        ] = short_leg * thickness

        root_fillet_area: Annotated[
            float,
            symbol(
                id="A_root_r",
                glyph="A_{root,r}",
                description="Root fillet area (added spandrel)",
                unit="mm^2",
            ),
        ] = root_radius**2 * (1.0 - math.pi / 4.0)

        toe_fillet_area: Annotated[
            float,
            symbol(
                id="A_toe_r",
                glyph="A_{toe,r}",
                description="Single toe rounding area (removed spandrel)",
                unit="mm^2",
            ),
        ] = -(toe_radius**2 * (1.0 - math.pi / 4.0))

        area: Annotated[
            float,
            symbol(
                id="A_sec",
                glyph="A_{sec}",
                description="Gross cross-sectional area",
                unit="mm^2",
            ),
        ] = flange_area + web_area + root_fillet_area + 2.0 * toe_fillet_area

        mass_per_metre: Annotated[
            float,
            symbol(
                id="m_L",
                glyph="m_{L}",
                description="Mass per unit length",
                unit="kg/m",
            ),
        ] = area * STEEL_DENSITY / 1.0e6

        surface_area_per_metre: Annotated[
            float,
            symbol(
                id="A_m",
                glyph="A_{m}",
                description="Surface area per unit length",
                unit="m^2/m",
            ),
        ] = (
            2.0 * (long_leg + short_leg)
            - (2.0 - math.pi / 2.0) * root_radius
            - (4.0 - math.pi) * toe_radius
        ) / 1000.0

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
                id="m_leg_t",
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
                description="Nominal long-leg shear area parallel to z-z (h_t · t_t)",
                unit="mm^2",
                comment="EN 1993-1-1 Cl. 6.2.6(3) omits rolled angles; single-leg gross area used",
            ),
        ] = long_leg * thickness

        web_centroid_z: Annotated[
            float,
            symbol(
                id="z_web",
                glyph="z_{web}",
                description="Centroid z-coordinate of vertical long leg from bottom outer face",
                unit="mm",
            ),
        ] = thickness + (long_leg - thickness) / 2.0

        flange_centroid_z: Annotated[
            float,
            symbol(
                id="z_flange",
                glyph="z_{flange}",
                description="Centroid z-coordinate of horizontal short leg from bottom outer face",
                unit="mm",
            ),
        ] = thickness / 2.0

        root_fillet_centroid_z: Annotated[
            float,
            symbol(
                id="z_root",
                glyph="z_{root}",
                description="Centroid coordinate of root fillet from each outer face",
                unit="mm",
            ),
        ] = (thickness + root_radius) - (2.0 * root_radius) / (3.0 * (4.0 - math.pi))

        web_toe_centroid_z: Annotated[
            float,
            symbol(
                id="z_toe_w",
                glyph="z_{toe,w}",
                description="Centroid z-coordinate of long-leg toe spandrel from bottom outer face",
                unit="mm",
            ),
        ] = (long_leg - toe_radius) + (2.0 * toe_radius) / (3.0 * (4.0 - math.pi))

        flange_toe_centroid_z: Annotated[
            float,
            symbol(
                id="z_toe_f",
                glyph="z_{toe,f}",
                description="Centroid z-coordinate of short-leg toe spandrel from bottom outer face",
                unit="mm",
            ),
        ] = (thickness - toe_radius) + (2.0 * toe_radius) / (3.0 * (4.0 - math.pi))

        centroid_z: Annotated[
            float,
            symbol(
                id="c_z",
                glyph="c_{z}",
                description="Centroid distance from bottom outer face of short leg",
                unit="mm",
            ),
        ] = (
            web_area * web_centroid_z
            + flange_area * flange_centroid_z
            + root_fillet_area * root_fillet_centroid_z
            + toe_fillet_area * web_toe_centroid_z
            + toe_fillet_area * flange_toe_centroid_z
        ) / area

        web_centroid_y: Annotated[
            float,
            symbol(
                id="y_web",
                glyph="y_{web}",
                description="Centroid y-coordinate of vertical long leg from left outer face",
                unit="mm",
            ),
        ] = thickness / 2.0

        flange_centroid_y: Annotated[
            float,
            symbol(
                id="y_flange",
                glyph="y_{flange}",
                description="Centroid y-coordinate of horizontal short leg from left outer face",
                unit="mm",
            ),
        ] = short_leg / 2.0

        flange_toe_centroid_y: Annotated[
            float,
            symbol(
                id="y_toe_f",
                glyph="y_{toe,f}",
                description="Centroid y-coordinate of short-leg toe spandrel from left outer face",
                unit="mm",
            ),
        ] = (short_leg - toe_radius) + (2.0 * toe_radius) / (3.0 * (4.0 - math.pi))

        web_toe_centroid_y: Annotated[
            float,
            symbol(
                id="y_toe_w",
                glyph="y_{toe,w}",
                description="Centroid y-coordinate of long-leg toe spandrel from left outer face",
                unit="mm",
            ),
        ] = (thickness - toe_radius) + (2.0 * toe_radius) / (3.0 * (4.0 - math.pi))

        centroid_y: Annotated[
            float,
            symbol(
                id="c_y",
                glyph="c_{y}",
                description="Centroid distance from left outer face of long leg",
                unit="mm",
            ),
        ] = (
            web_area * web_centroid_y
            + flange_area * flange_centroid_y
            + root_fillet_area * root_fillet_centroid_z
            + toe_fillet_area * web_toe_centroid_y
            + toe_fillet_area * flange_toe_centroid_y
        ) / area

    with document_section(
        id="geometric-inertia", title="Geometric second moments and product of area"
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

        spandrel_product_of_area_factor: Annotated[
            float,
            symbol(
                id="delta_sp",
                glyph="δ_{sp}",
                description="Centroidal product-of-area factor for a circular spandrel",
                unit="",
                comment="Sign convention: integral y' z' dA (+y right, +z up from centroid)",
            ),
        ] = 1.0 / 8.0 - 1.0 / (9.0 * (4.0 - math.pi))

        second_moment_y_rectangular: Annotated[
            float,
            symbol(
                id="I_y_wf",
                glyph="I_{y,w,f}",
                description="Rectangular leg contribution to second moment of area about y-y",
                unit="mm^4",
            ),
        ] = (
            web_area * (long_leg - thickness) ** 2 / 12.0
            + web_area * (web_centroid_z - centroid_z) ** 2
            + flange_area * thickness**2 / 12.0
            + flange_area * (flange_centroid_z - centroid_z) ** 2
        )

        second_moment_y_root: Annotated[
            float,
            symbol(
                id="I_y_root",
                glyph="I_{y,root}",
                description="Root fillet contribution to second moment of area about y-y",
                unit="mm^4",
            ),
        ] = spandrel_second_moment_factor * root_radius**4 + root_fillet_area * (
            root_fillet_centroid_z - centroid_z
        ) ** 2

        second_moment_y_toes: Annotated[
            float,
            symbol(
                id="I_y_toes",
                glyph="I_{y,toes}",
                description="Toe rounding contribution to second moment of area about y-y",
                unit="mm^4",
            ),
        ] = (
            -2.0 * spandrel_second_moment_factor * toe_radius**4
            + toe_fillet_area * (flange_toe_centroid_z - centroid_z) ** 2
            + toe_fillet_area * (web_toe_centroid_z - centroid_z) ** 2
        )

        second_moment_y: Annotated[
            float,
            symbol(
                id="I_y",
                glyph="I_{y}",
                description="Second moment of area about geometric axis y-y (parallel to short leg)",
                unit="mm^4",
            ),
        ] = second_moment_y_rectangular + second_moment_y_root + second_moment_y_toes

        second_moment_z_rectangular: Annotated[
            float,
            symbol(
                id="I_z_wf",
                glyph="I_{z,w,f}",
                description="Rectangular leg contribution to second moment of area about z-z",
                unit="mm^4",
            ),
        ] = (
            web_area * thickness**2 / 12.0
            + web_area * (web_centroid_y - centroid_y) ** 2
            + flange_area * short_leg**2 / 12.0
            + flange_area * (flange_centroid_y - centroid_y) ** 2
        )

        second_moment_z_root: Annotated[
            float,
            symbol(
                id="I_z_root",
                glyph="I_{z,root}",
                description="Root fillet contribution to second moment of area about z-z",
                unit="mm^4",
            ),
        ] = spandrel_second_moment_factor * root_radius**4 + root_fillet_area * (
            root_fillet_centroid_z - centroid_y
        ) ** 2

        second_moment_z_toes: Annotated[
            float,
            symbol(
                id="I_z_toes",
                glyph="I_{z,toes}",
                description="Toe rounding contribution to second moment of area about z-z",
                unit="mm^4",
            ),
        ] = (
            -2.0 * spandrel_second_moment_factor * toe_radius**4
            + toe_fillet_area * (flange_toe_centroid_y - centroid_y) ** 2
            + toe_fillet_area * (web_toe_centroid_y - centroid_y) ** 2
        )

        second_moment_z: Annotated[
            float,
            symbol(
                id="I_z",
                glyph="I_{z}",
                description="Second moment of area about geometric axis z-z (parallel to long leg)",
                unit="mm^4",
            ),
        ] = second_moment_z_rectangular + second_moment_z_root + second_moment_z_toes

        product_of_area_flange: Annotated[
            float,
            symbol(
                id="I_yz_flange",
                glyph="I_{yz,fl}",
                description="Horizontal short-leg contribution to product of area",
                unit="mm^4",
            ),
        ] = flange_area * (flange_centroid_y - centroid_y) * (flange_centroid_z - centroid_z)

        product_of_area_web: Annotated[
            float,
            symbol(
                id="I_yz_web",
                glyph="I_{yz,w}",
                description="Vertical long-leg contribution to product of area",
                unit="mm^4",
            ),
        ] = web_area * (web_centroid_y - centroid_y) * (web_centroid_z - centroid_z)

        product_of_area_root: Annotated[
            float,
            symbol(
                id="I_yz_root",
                glyph="I_{yz,r}",
                description="Root fillet contribution to product of area",
                unit="mm^4",
            ),
        ] = (
            root_fillet_area
            * (root_fillet_centroid_z - centroid_y)
            * (root_fillet_centroid_z - centroid_z)
            + spandrel_product_of_area_factor * root_radius**4
        )

        product_of_area_flange_toe: Annotated[
            float,
            symbol(
                id="I_yz_toe_f",
                glyph="I_{yz,tf}",
                description="Short-leg toe rounding contribution to product of area",
                unit="mm^4",
            ),
        ] = (
            toe_fillet_area
            * (flange_toe_centroid_y - centroid_y)
            * (flange_toe_centroid_z - centroid_z)
            - spandrel_product_of_area_factor * toe_radius**4
        )

        product_of_area_web_toe: Annotated[
            float,
            symbol(
                id="I_yz_toe_w",
                glyph="I_{yz,tw}",
                description="Long-leg toe rounding contribution to product of area",
                unit="mm^4",
            ),
        ] = (
            toe_fillet_area
            * (web_toe_centroid_y - centroid_y)
            * (web_toe_centroid_z - centroid_z)
            - spandrel_product_of_area_factor * toe_radius**4
        )

        product_of_area_yz: Annotated[
            float,
            symbol(
                id="I_yz",
                glyph="I_{yz}",
                description="Product of area about geometric centroidal axes y-y and z-z",
                unit="mm^4",
            ),
        ] = (
            product_of_area_flange
            + product_of_area_web
            + product_of_area_root
            + product_of_area_flange_toe
            + product_of_area_web_toe
        )

    with document_section(
        id="principal-axes", title="Principal axes, radii of gyration and elastic moduli"
    ):
        principal_axis_angle: Annotated[
            float,
            symbol(
                id="alpha_pr",
                glyph="α_{pr}",
                description="Principal axis inclination angle from +y to major axis +u",
                unit="rad",
                comment="atan2(-2 I_yz, I_y - I_z) / 2; equals pi/4 when h_t = b_t",
            ),
        ] = 0.5 * math.atan2(-2.0 * product_of_area_yz, second_moment_y - second_moment_z)

        principal_axis_angle_deg: Annotated[
            float,
            symbol(
                id="alpha_pr_deg",
                glyph="α_{pr,deg}",
                description="Principal axis inclination angle in degrees",
                unit="deg",
            ),
        ] = math.degrees(principal_axis_angle)

        tan_principal_angle: Annotated[
            float,
            symbol(
                id="tan_alpha",
                glyph="t_{α}",
                description="Tangent of principal axis inclination angle (tan α_pr)",
                unit="",
            ),
        ] = math.tan(principal_axis_angle)

        mohr_radius: Annotated[
            float,
            symbol(
                id="R_I",
                glyph="R_{I}",
                description="Mohr circle radius for second moments of area",
                unit="mm^4",
            ),
        ] = math.hypot(0.5 * (second_moment_y - second_moment_z), product_of_area_yz)

        second_moment_u: Annotated[
            float,
            symbol(
                id="I_u",
                glyph="I_{u}",
                description="Second moment of area about major principal axis u-u",
                unit="mm^4",
            ),
        ] = 0.5 * (second_moment_y + second_moment_z) + mohr_radius

        second_moment_v: Annotated[
            float,
            symbol(
                id="I_v",
                glyph="I_{v}",
                description="Second moment of area about minor principal axis v-v",
                unit="mm^4",
            ),
        ] = 0.5 * (second_moment_y + second_moment_z) - mohr_radius

        radius_of_gyration_y: Annotated[
            float,
            symbol(
                id="i_y",
                glyph="i_{y}",
                description="Radius of gyration about geometric axis y-y",
                unit="mm",
            ),
        ] = math.sqrt(second_moment_y / area)

        radius_of_gyration_z: Annotated[
            float,
            symbol(
                id="i_z",
                glyph="i_{z}",
                description="Radius of gyration about geometric axis z-z",
                unit="mm",
            ),
        ] = math.sqrt(second_moment_z / area)

        radius_of_gyration_u: Annotated[
            float,
            symbol(
                id="i_u",
                glyph="i_{u}",
                description="Radius of gyration about major principal axis u-u",
                unit="mm",
            ),
        ] = math.sqrt(second_moment_u / area)

        radius_of_gyration_v: Annotated[
            float,
            symbol(
                id="i_v",
                glyph="i_{v}",
                description="Radius of gyration about minor principal axis v-v",
                unit="mm",
            ),
        ] = math.sqrt(second_moment_v / area)

        elastic_modulus_y: Annotated[
            float,
            symbol(
                id="W_el_y",
                glyph="W_{el,y}",
                description="Minimum elastic section modulus about geometric axis y-y",
                unit="mm^3",
            ),
        ] = second_moment_y / max(centroid_z, long_leg - centroid_z)

        elastic_modulus_z: Annotated[
            float,
            symbol(
                id="W_el_z",
                glyph="W_{el,z}",
                description="Minimum elastic section modulus about geometric axis z-z",
                unit="mm^3",
            ),
        ] = second_moment_z / max(centroid_y, short_leg - centroid_y)

        cos_alpha: Annotated[
            float,
            symbol(
                id="c_alpha",
                glyph="c_{α}",
                description="Cosine of principal axis angle cos(α_pr)",
                unit="",
            ),
        ] = math.cos(principal_axis_angle)

        sin_alpha: Annotated[
            float,
            symbol(
                id="s_alpha",
                glyph="s_{α}",
                description="Sine of principal axis angle sin(α_pr)",
                unit="",
            ),
        ] = math.sin(principal_axis_angle)

        extreme_fibre_v_heel: Annotated[
            float,
            symbol(
                id="v_heel",
                glyph="v_{heel}",
                description="Distance from major axis u-u to sharp outer heel (0, 0)",
                unit="mm",
            ),
        ] = abs(centroid_y * sin_alpha - centroid_z * cos_alpha)

        extreme_fibre_v_long_tip: Annotated[
            float,
            symbol(
                id="v_top",
                glyph="v_{top}",
                description="Distance from major axis u-u to outer tip of long leg (0, h_t)",
                unit="mm",
            ),
        ] = abs(centroid_y * sin_alpha + (long_leg - centroid_z) * cos_alpha)

        extreme_fibre_v_short_tip: Annotated[
            float,
            symbol(
                id="v_right",
                glyph="v_{right}",
                description="Distance from major axis u-u to outer tip of short leg (b_t, 0)",
                unit="mm",
            ),
        ] = abs(-(short_leg - centroid_y) * sin_alpha - centroid_z * cos_alpha)

        extreme_fibre_distance_u: Annotated[
            float,
            symbol(
                id="v_max_u",
                glyph="v_{max,u}",
                description="Maximum extreme-fibre distance from major principal axis u-u",
                unit="mm",
            ),
        ] = max(extreme_fibre_v_heel, extreme_fibre_v_long_tip, extreme_fibre_v_short_tip)

        elastic_modulus_u: Annotated[
            float,
            symbol(
                id="W_el_u",
                glyph="W_{el,u}",
                description="Minimum elastic section modulus about major principal axis u-u",
                unit="mm^3",
            ),
        ] = second_moment_u / extreme_fibre_distance_u

        extreme_fibre_u_heel: Annotated[
            float,
            symbol(
                id="u_heel",
                glyph="u_{heel}",
                description="Distance from minor axis v-v to sharp outer heel (0, 0)",
                unit="mm",
            ),
        ] = abs(-centroid_y * cos_alpha - centroid_z * sin_alpha)

        extreme_fibre_u_long_toe: Annotated[
            float,
            symbol(
                id="u_toe_w",
                glyph="u_{toe,w}",
                description="Distance from minor axis v-v to rounded inner toe of long leg",
                unit="mm",
            ),
        ] = abs(
            (thickness - toe_radius - centroid_y) * cos_alpha
            + (long_leg - toe_radius - centroid_z) * sin_alpha
            + toe_radius
        )

        extreme_fibre_u_short_toe: Annotated[
            float,
            symbol(
                id="u_toe_f",
                glyph="u_{toe,f}",
                description="Distance from minor axis v-v to rounded inner toe of short leg",
                unit="mm",
            ),
        ] = abs(
            (short_leg - toe_radius - centroid_y) * cos_alpha
            + (thickness - toe_radius - centroid_z) * sin_alpha
            + toe_radius
        )

        extreme_fibre_distance_v: Annotated[
            float,
            symbol(
                id="u_max_v",
                glyph="u_{max,v}",
                description="Maximum extreme-fibre distance from minor principal axis v-v",
                unit="mm",
            ),
        ] = max(extreme_fibre_u_heel, extreme_fibre_u_long_toe, extreme_fibre_u_short_toe)

        elastic_modulus_v: Annotated[
            float,
            symbol(
                id="W_el_v",
                glyph="W_{el,v}",
                description="Minimum elastic section modulus about minor principal axis v-v",
                unit="mm^3",
            ),
        ] = second_moment_v / extreme_fibre_distance_v

    with document_section(id="torsion-and-shear-centre", title="Shear centre, torsion and warping"):
        shear_centre_u: Annotated[
            float,
            symbol(
                id="u_0",
                glyph="u_{0}",
                description="Signed shear-centre coordinate along major principal axis u-u from centroid",
                unit="mm",
                comment="Thin-walled shear centre at leg-centreline intersection (t_t/2, t_t/2)",
            ),
        ] = (thickness / 2.0 - centroid_y) * cos_alpha + (
            thickness / 2.0 - centroid_z
        ) * sin_alpha

        shear_centre_v: Annotated[
            float,
            symbol(
                id="v_0",
                glyph="v_{0}",
                description="Signed shear-centre coordinate along minor principal axis v-v from centroid",
                unit="mm",
                comment="Equals 0 when h_t = b_t (u-u symmetry)",
            ),
        ] = -(thickness / 2.0 - centroid_y) * sin_alpha + (
            thickness / 2.0 - centroid_z
        ) * cos_alpha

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
                description="St Venant torsional constant",
                unit="mm^4",
            ),
        ] = (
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
                description="Warping constant (primary warping neglected as zero for angle section)",
                unit="mm^6",
            ),
        ]] = 0.0

    return {
        "area": area,
        "mass_per_metre": mass_per_metre,
        "surface_area_per_metre": surface_area_per_metre,
        "surface_area_per_tonne": surface_area_per_tonne,
        "centroid_y": centroid_y,
        "centroid_z": centroid_z,
        "long_leg_slenderness_ratio": long_leg_slenderness_ratio,
        "short_leg_slenderness_ratio": short_leg_slenderness_ratio,
        "mean_leg_slenderness_ratio": mean_leg_slenderness_ratio,
        "second_moment_y": second_moment_y,
        "second_moment_z": second_moment_z,
        "product_of_area_yz": product_of_area_yz,
        "principal_axis_angle": principal_axis_angle,
        "principal_axis_angle_deg": principal_axis_angle_deg,
        "tan_principal_angle": tan_principal_angle,
        "second_moment_u": second_moment_u,
        "second_moment_v": second_moment_v,
        "radius_of_gyration_y": radius_of_gyration_y,
        "radius_of_gyration_z": radius_of_gyration_z,
        "radius_of_gyration_u": radius_of_gyration_u,
        "radius_of_gyration_v": radius_of_gyration_v,
        "elastic_modulus_y": elastic_modulus_y,
        "elastic_modulus_z": elastic_modulus_z,
        "elastic_modulus_u": elastic_modulus_u,
        "elastic_modulus_v": elastic_modulus_v,
        "shear_centre_u": shear_centre_u,
        "shear_centre_v": shear_centre_v,
        "torsional_constant": torsional_constant,
        "warping_constant": warping_constant,
        "shear_area_z": shear_area_z,
    }
