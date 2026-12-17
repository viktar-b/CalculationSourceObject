"""Gross section properties for a structural tee split from a rolled I- or H-section."""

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
    id="blue-book-tee-split-from-i",
    title="Blue Book: Tee split from I- or H-section properties",
    metadata={
        "ogFixture": "fixtures/og-cso/28-basic-section-properties-tees-split-from-I-section-wsw95c79ef3.json",
        "ogSourceId": "wsw95c79ef3",
        "standard": "BS EN 1993-1-1 / SCI P363",
    },
)
@section(id="properties", title="Section properties", root=True)
def calculate(
    section_breadth: Annotated[
        float, symbol(glyph="b_{t}", description="Section breadth", unit="mm")
    ] = 253.0,
    section_depth: Annotated[
        float, symbol(glyph="h_{t}", description="Section depth", unit="mm")
    ] = 338.9,
    web_thickness: Annotated[
        float, symbol(glyph="t_{w}", description="Web thickness", unit="mm")
    ] = 11.7,
    flange_thickness: Annotated[
        float, symbol(glyph="t_{f}", description="Flange thickness", unit="mm")
    ] = 16.2,
    root_radius: Annotated[
        float, symbol(glyph="r_{t}", description="Root radius", unit="mm")
    ] = 15.2,
    young_modulus: Annotated[
        float,
        symbol(
            glyph="E_{t}",
            description="Young's modulus",
            unit="N/mm^2",
            comment="Reference only; unused in geometric formulas (X_t uses fixed 0.566 factor).",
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
    assert section_breadth > 0, "Section breadth must be positive."
    assert section_depth > 0, "Section depth must be positive."
    assert web_thickness > 0, "Web thickness must be positive."
    assert flange_thickness > 0, "Flange thickness must be positive."
    assert root_radius >= 0, "Root radius must be non-negative."
    assert section_breadth > web_thickness + 2 * root_radius, (
        "Section breadth must exceed web thickness plus twice the root radius."
    )
    assert section_depth > flange_thickness + root_radius, (
        "Section depth must exceed flange thickness plus the root radius."
    )
    assert young_modulus > 0, "Young's modulus must be positive."
    assert -1 < poisson_ratio < 0.5, (
        "Poisson's ratio must lie strictly between -1 and 0.5."
    )
    assert density > 0, "Density must be positive."

    text(
        id="scope",
        content=(
            "Gross section properties for a parallel-flange structural tee split "
            "longitudinally from a rolled I- or H-section, following SCI P363 "
            "(Blue Book) and BS EN 1993-1-1. Default parameters represent "
            "T 254 × 343 × 63 (split from UKB 686 × 254 × 125). Uses EN 1993-1-1 "
            "axes: y-y parallel to the flange and z-z along the web axis of "
            "symmetry. Symbol convention relative to EN 1993-1-1 / SCI P363: "
            "C_y denotes centroid distance from the outer flange face along z-z; "
            "K denotes radius of gyration (i); S denotes elastic section modulus "
            "(W_el); and Z denotes plastic section modulus (W_pl) — note that "
            "S (elastic) and Z (plastic) are inverted relative to BS 5950, where "
            "S is plastic and Z is elastic. Root fillets use the exact concave "
            "circular-spandrel centroidal second moment of area I_r,0 in both "
            "I_yy and I_zz. The two-regime plastic modulus Z_yy assumes both root "
            "fillets lie on one side of the plastic neutral axis (using the "
            "standard 0.2234 r_t fillet-centroid factor); when the true plastic "
            "neutral axis lies inside the root-fillet zone (t_f, t_f + r_t), the "
            "unfilleted web trial branch Z_yy,web is slightly conservative. "
            "The T-junction torsion coefficient α_1 uses the El Darwish–Johnston / "
            "SCI P363 regression for rolled sections with t_w ≤ t_f. For z_0, x, "
            "and ψ_a, the sign convention takes +z from the centroid toward the "
            "flange (positive ψ_a = flange in compression; negative = stem toe in "
            "compression). When I_zz ≥ I_yy (for example, shallow tees split from "
            "UKCs/H-sections), U_t clamps to 0 (indicating LTB about y-y is "
            "inapplicable) and X_t is not used for LTB. Material properties E_t, "
            "ν_t, and G_t are included for reference only (X_t uses the fixed "
            "0.566 factor). Geometric properties only; does not establish "
            "structural capacity or code compliance."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Schematic tee split from an I- or H-section showing b_t, h_t, t_f, "
            "t_w, root fillets r_t, centroid C at distance C_y from the outer "
            "flange face, shear centre S at the flange mid-plane, and EN 1993-1-1 "
            "axes y-y and z-z."
        ),
        alt=(
            "Schematic T-section cross-section with horizontal flange of breadth "
            "b_t and thickness t_f, vertical stem of thickness t_w, total depth "
            "h_t, two concave root fillets of radius r_t, centroid C at distance "
            "C_y below the top flange face, shear centre S at the flange mid-plane "
            "and z-z intersection, horizontal axis y-y, and vertical symmetry "
            "axis z-z."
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
        id="areas-slenderness", title="Areas, mass and local buckling ratios"
    ):
        flange_area: Annotated[
            float,
            symbol(
                id="A_flange",
                glyph="A_{flange}",
                description="Flange area",
                unit="mm^2",
            ),
        ] = section_breadth * flange_thickness

        root_fillet_area: Annotated[
            float,
            symbol(
                id="A_root",
                glyph="A_{root}",
                description="Single root fillet area",
                unit="mm^2",
            ),
        ] = root_radius**2 * (1 - math.pi / 4)

        web_area: Annotated[
            float,
            symbol(
                id="A_web",
                glyph="A_{web}",
                description="Web (stem) area below flange",
                unit="mm^2",
            ),
        ] = (section_depth - flange_thickness) * web_thickness

        cross_section_area: Annotated[
            float,
            symbol(id="A_t", glyph="A_{t}", description="Section area", unit="mm^2"),
        ] = web_area + flange_area + 2 * root_fillet_area

        mass_per_metre_length: Annotated[
            float,
            symbol(
                id="m_m",
                glyph="m_{m}",
                description="Mass per metre length",
                unit="kg/m",
            ),
        ] = (cross_section_area / (10**6)) * density

        web_local_buckling_ratio: Annotated[
            float,
            symbol(
                id="c_w_div_t_w",
                glyph="h_{t}/t_{w}",
                description="Web local buckling ratio (full depth)",
                unit="",
                comment="Full-depth stem ratio (BS 5950 / conservative; EN 1993-1-1 clear outstand is (h_t − t_f − r_t) / t_w).",
            ),
        ] = section_depth / web_thickness

        flange_local_buckling_ratio: Annotated[
            float,
            symbol(
                id="c_f_div_t_f",
                glyph="c_{f}/t_{f}",
                description="Flange local buckling ratio",
                unit="",
            ),
        ] = ((section_breadth - web_thickness) / 2 - root_radius) / flange_thickness

    with document_section(
        id="centroid-inertia",
        title="Centroid, second moments of area and elastic moduli",
    ):
        flange_centroid_distance: Annotated[
            float,
            symbol(
                id="y_flange",
                glyph="y_{flange}",
                description="Distance from outer flange face to flange centroid",
                unit="mm",
            ),
        ] = flange_thickness / 2

        root_fillet_centroid_distance: Annotated[
            float,
            symbol(
                id="y_root",
                glyph="y_{root}",
                description="Distance from outer flange face to root fillet centroid",
                unit="mm",
            ),
        ] = (flange_thickness + root_radius) - (
            2 * root_radius / (3 * (4 - math.pi))
        )

        web_centroid_distance: Annotated[
            float,
            symbol(
                id="y_web",
                glyph="y_{web}",
                description="Distance from outer flange face to web centroid",
                unit="mm",
            ),
        ] = flange_thickness + (section_depth - flange_thickness) / 2

        centroid_distance_from_flange: Annotated[
            float,
            symbol(
                id="C_y",
                glyph="C_{y}",
                description="Distance from outer face of flange to centroid",
                unit="mm",
            ),
        ] = (
            flange_area * flange_centroid_distance
            + 2 * root_fillet_area * root_fillet_centroid_distance
            + web_area * web_centroid_distance
        ) / cross_section_area

        centroid_distance_from_web_toe: Annotated[
            float,
            symbol(
                id="C_y_bot",
                glyph='C_{y,"bot"}',
                description="Distance from toe of web to centroid",
                unit="mm",
            ),
        ] = section_depth - centroid_distance_from_flange

        flange_web_second_moment_about_y_axis: Annotated[
            float,
            symbol(
                id="I_flange_web",
                glyph="I_{flange,web}",
                description="Second moment of area of flange and web about axis y-y",
                unit="mm^4",
            ),
        ] = (
            flange_area * flange_thickness**2 / 12
            + flange_area
            * (flange_centroid_distance - centroid_distance_from_flange) ** 2
            + web_area * (section_depth - flange_thickness) ** 2 / 12
            + web_area * (web_centroid_distance - centroid_distance_from_flange) ** 2
        )

        root_fillet_local_second_moment: Annotated[
            float,
            symbol(
                id="I_r_0",
                glyph="I_{r,0}",
                description="Centroidal second moment of area of one root fillet spandrel",
                unit="mm^4",
            ),
        ] = (1 - 5 * math.pi / 16) * root_radius**4 - root_fillet_area * (
            root_fillet_centroid_distance - flange_thickness
        ) ** 2

        root_fillet_second_moment_about_y_axis: Annotated[
            float,
            symbol(
                id="I_root",
                glyph="I_{root}",
                description="Second moment of area of one root fillet about axis y-y",
                unit="mm^4",
            ),
        ] = (
            root_fillet_local_second_moment
            + root_fillet_area
            * (root_fillet_centroid_distance - centroid_distance_from_flange) ** 2
        )

        second_moment_of_area_about_y_axis: Annotated[
            float,
            symbol(
                id="I_yy",
                glyph="I_{yy}",
                description="Second moment of area about axis y-y",
                unit="mm^4",
            ),
        ] = (
            flange_web_second_moment_about_y_axis
            + 2 * root_fillet_second_moment_about_y_axis
        )

        second_moment_of_area_about_z_axis: Annotated[
            float,
            symbol(
                id="I_zz",
                glyph="I_{zz}",
                description="Second moment of area about axis z-z",
                unit="mm^4",
            ),
        ] = (
            flange_thickness * section_breadth**3 / 12
            + (section_depth - flange_thickness) * web_thickness**3 / 12
            + 2
            * (
                root_fillet_local_second_moment
                + root_fillet_area
                * (
                    web_thickness / 2
                    + root_fillet_centroid_distance
                    - flange_thickness
                )
                ** 2
            )
        )

        radius_of_gyration_about_y_axis: Annotated[
            float,
            symbol(
                id="K_yy",
                glyph="K_{yy}",
                description="Radius of gyration about axis y-y",
                unit="mm",
            ),
        ] = math.sqrt(second_moment_of_area_about_y_axis / cross_section_area)

        radius_of_gyration_about_z_axis: Annotated[
            float,
            symbol(
                id="K_zz",
                glyph="K_{zz}",
                description="Radius of gyration about axis z-z",
                unit="mm",
            ),
        ] = math.sqrt(second_moment_of_area_about_z_axis / cross_section_area)

        elastic_section_modulus_flange_about_y_axis: Annotated[
            float,
            symbol(
                id="S_yy_flange",
                glyph="S_{yy,flange}",
                description="Elastic section modulus of the flange about axis y-y",
                unit="mm^3",
            ),
        ] = second_moment_of_area_about_y_axis / centroid_distance_from_flange

        elastic_section_modulus_toe_about_y_axis: Annotated[
            float,
            symbol(
                id="S_yy_toe",
                glyph="S_{yy,toe}",
                description="Elastic section modulus of the toe about axis y-y",
                unit="mm^3",
            ),
        ] = second_moment_of_area_about_y_axis / centroid_distance_from_web_toe

        elastic_section_modulus_about_z_axis: Annotated[
            float,
            symbol(
                id="S_zz",
                glyph="S_{zz}",
                description="Elastic section modulus about axis z-z",
                unit="mm^3",
            ),
        ] = second_moment_of_area_about_z_axis / (section_breadth / 2)

    with document_section(
        id="plastic-moduli",
        title="Plastic neutral axis and plastic section moduli",
    ):
        plastic_neutral_axis_depth_in_web: Annotated[
            float,
            symbol(
                id="y_pna_web",
                glyph="y_{pna,web}",
                description="Trial distance from outer flange face to PNA (web regime)",
                unit="mm",
            ),
        ] = section_depth - cross_section_area / (2 * web_thickness)

        plastic_neutral_axis_depth_in_flange: Annotated[
            float,
            symbol(
                id="y_pna_flange",
                glyph="y_{pna,flange}",
                description="Trial distance from outer flange face to PNA (flange regime)",
                unit="mm",
            ),
        ] = cross_section_area / (2 * section_breadth)

        plastic_section_modulus_flange_pna_rectangles: Annotated[
            float,
            symbol(
                id="Z_yy_flange_1",
                glyph="Z_{yy,flange,1}",
                description="Trial flange and web plastic modulus about axis y-y (PNA in flange)",
                unit="mm^3",
            ),
        ] = (
            (0.5 * cross_section_area) * plastic_neutral_axis_depth_in_flange / 2
            + section_breadth
            * (flange_thickness - plastic_neutral_axis_depth_in_flange) ** 2
            / 2
            + web_area
            * (
                (flange_thickness - plastic_neutral_axis_depth_in_flange)
                + (section_depth - flange_thickness) / 2
            )
        )

        plastic_section_modulus_flange_pna_roots: Annotated[
            float,
            symbol(
                id="Z_yy_flange_2",
                glyph="Z_{yy,flange,2}",
                description="Trial root fillet plastic modulus about axis y-y (PNA in flange)",
                unit="mm^3",
            ),
        ] = (2 * root_fillet_area) * (
            (flange_thickness - plastic_neutral_axis_depth_in_flange)
            + 0.2234 * root_radius
        )

        plastic_section_modulus_flange_pna: Annotated[
            float,
            symbol(
                id="Z_yy_flange",
                glyph="Z_{yy,flange}",
                description="Trial plastic section modulus about axis y-y (PNA in flange)",
                unit="mm^3",
            ),
        ] = (
            plastic_section_modulus_flange_pna_rectangles
            + plastic_section_modulus_flange_pna_roots
        )

        plastic_section_modulus_web_pna_rectangles: Annotated[
            float,
            symbol(
                id="Z_yy_web_1",
                glyph="Z_{yy,web,1}",
                description="Trial flange and web plastic modulus about axis y-y (PNA in web)",
                unit="mm^3",
            ),
        ] = (
            cross_section_area
            * (section_depth - plastic_neutral_axis_depth_in_web)
            / 4
            + flange_area
            * (plastic_neutral_axis_depth_in_web - flange_thickness / 2)
            + (web_area - cross_section_area / 2)
            * 0.5
            * (plastic_neutral_axis_depth_in_web - flange_thickness)
        )

        plastic_section_modulus_web_pna_roots: Annotated[
            float,
            symbol(
                id="Z_yy_web_2",
                glyph="Z_{yy,web,2}",
                description="Trial root fillet plastic modulus about axis y-y (PNA in web)",
                unit="mm^3",
            ),
        ] = (2 * root_fillet_area) * (
            (plastic_neutral_axis_depth_in_web - flange_thickness)
            - 0.2234 * root_radius
        )

        plastic_section_modulus_web_pna: Annotated[
            float,
            symbol(
                id="Z_yy_web",
                glyph="Z_{yy,web}",
                description="Trial plastic section modulus about axis y-y (PNA in web)",
                unit="mm^3",
            ),
        ] = (
            plastic_section_modulus_web_pna_rectangles
            + plastic_section_modulus_web_pna_roots
        )

        plastic_section_modulus_about_y_axis: Annotated[
            float,
            symbol(
                id="Z_yy",
                glyph="Z_{yy}",
                description="Plastic section modulus about axis y-y",
                unit="mm^3",
                comment="Two-regime PNA model; if true PNA lies in root-fillet zone (t_f, t_f + r_t), Z_yy,web is slightly conservative.",
            ),
        ] = (
            plastic_section_modulus_web_pna
            if flange_thickness <= plastic_neutral_axis_depth_in_flange
            else plastic_section_modulus_flange_pna
        )

        plastic_section_modulus_about_z_axis: Annotated[
            float,
            symbol(
                id="Z_zz",
                glyph="Z_{zz}",
                description="Plastic section modulus about axis z-z",
                unit="mm^3",
            ),
        ] = 2 * (
            (flange_area / 2) * (section_breadth / 4)
            + (web_area / 2) * (web_thickness / 4)
            + root_fillet_area * (web_thickness / 2 + 0.2234 * root_radius)
        )

    with document_section(
        id="torsion-buckling",
        title="Torsion, warping and buckling parameters",
    ):
        shear_centre_to_toe_depth: Annotated[
            float,
            symbol(
                id="h_s",
                glyph="h_{s}",
                description="Distance from flange shear centre (mid-plane) to web toe",
                unit="mm",
            ),
        ] = section_depth - flange_thickness / 2

        buckling_parameter: Annotated[
            float,
            symbol(
                id="U_t",
                glyph="U_{t}",
                description="Buckling parameter",
                unit="",
                comment="Clamps to 0 when I_zz ≥ I_yy (LTB about y-y is inapplicable).",
            ),
        ] = (
            4
            * plastic_section_modulus_about_y_axis**2
            * max(
                0,
                1
                - second_moment_of_area_about_z_axis
                / second_moment_of_area_about_y_axis,
            )
            / (cross_section_area**2 * shear_centre_to_toe_depth**2)
        ) ** 0.25

        warping_constant: Annotated[
            float,
            symbol(
                id="I_w",
                glyph="I_{w}",
                description="Warping constant",
                unit="mm^6",
            ),
        ] = (
            (1 / 144) * flange_thickness**3 * section_breadth**3
            + (1 / 36) * shear_centre_to_toe_depth**3 * web_thickness**3
        )

        centroid_to_shear_centre_distance: Annotated[
            float,
            symbol(
                id="z_0",
                glyph="z_{0}",
                description="Distance from centroid to shear centre (flange mid-plane)",
                unit="mm",
                comment="Sign convention: +z from centroid toward flange.",
            ),
        ] = centroid_distance_from_flange - flange_thickness / 2

        monosymmetry_integral_parameter: Annotated[
            float,
            symbol(
                id="x_mono",
                glyph="x",
                description="Monosymmetry integral parameter",
                unit="mm^5",
                comment="Sign convention: +z from centroid toward flange.",
            ),
        ] = (
            centroid_to_shear_centre_distance
            * section_breadth**3
            * flange_thickness
            / 12
            + section_breadth
            * flange_thickness
            * centroid_to_shear_centre_distance**3
            + (web_thickness / 4)
            * (
                (centroid_distance_from_flange - flange_thickness) ** 4
                - (section_depth - centroid_distance_from_flange) ** 4
            )
        )

        monosymmetry_index: Annotated[
            float,
            symbol(
                id="psi_a",
                glyph="psi_{a}",
                description="Monosymmetry index",
                unit="",
                comment="+z toward flange; positive ψ_a = flange in compression (negative = stem toe in compression).",
            ),
        ] = (
            2 * centroid_to_shear_centre_distance
            - monosymmetry_integral_parameter / second_moment_of_area_about_y_axis
        ) / shear_centre_to_toe_depth

        torsion_junction_coefficient: Annotated[
            float,
            symbol(
                id="alpha_1",
                glyph="alpha_{1}",
                description="Torsional junction coefficient",
                unit="",
                comment="El Darwish–Johnston / SCI P363 regression for rolled sections with t_w ≤ t_f.",
            ),
        ] = (
            0.2204 * web_thickness / flange_thickness
            + 0.1355 * root_radius / flange_thickness
            - 0.0865 * web_thickness * root_radius / flange_thickness**2
            - 0.0725 * web_thickness**2 / flange_thickness**2
            - 0.042
        )

        torsion_inscribed_circle_diameter: Annotated[
            float,
            symbol(
                id="D_1",
                glyph="D_{1}",
                description="Inscribed circle diameter at web-flange junction",
                unit="mm",
            ),
        ] = (
            (flange_thickness + root_radius) ** 2
            + (root_radius + 0.25 * web_thickness) * web_thickness
        ) / (2 * root_radius + flange_thickness)

        torsional_constant: Annotated[
            float,
            symbol(
                id="I_T",
                glyph="I_{T}",
                description="Torsional constant",
                unit="mm^4",
            ),
        ] = (
            (1 / 3) * section_breadth * flange_thickness**3
            + (1 / 3) * (section_depth - flange_thickness) * web_thickness**3
            + torsion_junction_coefficient
            * torsion_inscribed_circle_diameter**4
            - 0.21 * flange_thickness**4
            - 0.105 * web_thickness**4
        )

        torsional_index: Annotated[
            float,
            symbol(
                id="X_t",
                glyph="X_{t}",
                description="Torsional index",
                unit="",
                comment="Not used for LTB about y-y when I_zz ≥ I_yy (e.g. shallow tees split from H-sections).",
            ),
        ] = (
            0.566
            * shear_centre_to_toe_depth
            * (cross_section_area / torsional_constant) ** 0.5
        )

    return {
        "shear_modulus": shear_modulus,
        "flange_area": flange_area,
        "root_fillet_area": root_fillet_area,
        "web_area": web_area,
        "cross_section_area": cross_section_area,
        "mass_per_metre_length": mass_per_metre_length,
        "web_local_buckling_ratio": web_local_buckling_ratio,
        "flange_local_buckling_ratio": flange_local_buckling_ratio,
        "flange_centroid_distance": flange_centroid_distance,
        "root_fillet_centroid_distance": root_fillet_centroid_distance,
        "web_centroid_distance": web_centroid_distance,
        "centroid_distance_from_flange": centroid_distance_from_flange,
        "centroid_distance_from_web_toe": centroid_distance_from_web_toe,
        "flange_web_second_moment_about_y_axis": flange_web_second_moment_about_y_axis,
        "root_fillet_local_second_moment": root_fillet_local_second_moment,
        "root_fillet_second_moment_about_y_axis": root_fillet_second_moment_about_y_axis,
        "second_moment_of_area_about_y_axis": second_moment_of_area_about_y_axis,
        "second_moment_of_area_about_z_axis": second_moment_of_area_about_z_axis,
        "radius_of_gyration_about_y_axis": radius_of_gyration_about_y_axis,
        "radius_of_gyration_about_z_axis": radius_of_gyration_about_z_axis,
        "elastic_section_modulus_flange_about_y_axis": elastic_section_modulus_flange_about_y_axis,
        "elastic_section_modulus_toe_about_y_axis": elastic_section_modulus_toe_about_y_axis,
        "elastic_section_modulus_about_z_axis": elastic_section_modulus_about_z_axis,
        "plastic_neutral_axis_depth_in_web": plastic_neutral_axis_depth_in_web,
        "plastic_neutral_axis_depth_in_flange": plastic_neutral_axis_depth_in_flange,
        "plastic_section_modulus_flange_pna_rectangles": plastic_section_modulus_flange_pna_rectangles,
        "plastic_section_modulus_flange_pna_roots": plastic_section_modulus_flange_pna_roots,
        "plastic_section_modulus_flange_pna": plastic_section_modulus_flange_pna,
        "plastic_section_modulus_web_pna_rectangles": plastic_section_modulus_web_pna_rectangles,
        "plastic_section_modulus_web_pna_roots": plastic_section_modulus_web_pna_roots,
        "plastic_section_modulus_web_pna": plastic_section_modulus_web_pna,
        "plastic_section_modulus_about_y_axis": plastic_section_modulus_about_y_axis,
        "plastic_section_modulus_about_z_axis": plastic_section_modulus_about_z_axis,
        "shear_centre_to_toe_depth": shear_centre_to_toe_depth,
        "buckling_parameter": buckling_parameter,
        "warping_constant": warping_constant,
        "centroid_to_shear_centre_distance": centroid_to_shear_centre_distance,
        "monosymmetry_integral_parameter": monosymmetry_integral_parameter,
        "monosymmetry_index": monosymmetry_index,
        "torsion_junction_coefficient": torsion_junction_coefficient,
        "torsion_inscribed_circle_diameter": torsion_inscribed_circle_diameter,
        "torsional_constant": torsional_constant,
        "torsional_index": torsional_index,
    }
