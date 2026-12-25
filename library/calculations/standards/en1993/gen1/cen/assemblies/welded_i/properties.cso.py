"""Gross section properties for a doubly symmetric three-plate welded I-section."""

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

from standards.en1993.gen1.cen.clauses.material.constants import STEEL_DENSITY

from .inputs import (
    FlangeThickness,
    SectionDepth,
    SectionWidth,
    WebThickness,
    WeldThroat,
)


@calculation(
    id="en1993-welded-i-properties",
    title="EN 1993: Welded I-section properties",
    metadata={
        "standard": "EN 1993-1-1 Table 5.2 & Cl. 6.2.6(3)(d)",
        "keyOutputs": [
            "area",
            "mass_per_metre",
            "second_moment_y",
            "second_moment_z",
        ],
    },
)
@section(id="properties", title="Section properties", root=True)
def calculate(
    section_depth: SectionDepth = 600.0,
    section_width: SectionWidth = 250.0,
    web_thickness: WebThickness = 10.0,
    flange_thickness: FlangeThickness = 20.0,
    weld_throat: WeldThroat = 6.0,
) -> CalculationResults:
    assert section_depth > 2.0 * flange_thickness, (
        "Section depth must exceed twice the flange thickness."
    )
    assert (section_depth - 2.0 * flange_thickness) ** 2 > 8.0 * weld_throat**2, (
        "Clear web depth h_t - 2 t_f must exceed 2 sqrt(2) a_w so flat web depth c_w is positive."
    )
    assert section_width > web_thickness, (
        "Section width must exceed web thickness."
    )
    assert (section_width - web_thickness) ** 2 > 8.0 * weld_throat**2, (
        "Flange projection (b_t - t_w) / 2 must exceed sqrt(2) a_w so flat flange outstand c_f is positive."
    )

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Doubly symmetric welded I-section with 45° fillet welds and EN 1993-1-1 "
            "axes y-y (major) and z-z (minor)."
        ),
        alt=(
            "Schematic welded I-section with depth h_t, width b_t, web thickness "
            "t_w, flange thickness t_f, fillet weld throat a_w, flat web depth c_w, "
            "flat flange outstand c_f, and principal axes y and z."
        ),
    )

    text(
        id="scope",
        content=(
            "- Doubly symmetric three-plate welded I-sections and plate girders only (excludes unequal flanges).\n"
            "- Conservatively neglects fillet weld metal area and inertia while deducting 45° weld legs sqrt(2) a_{w} from Table 5.2 flat widths c_{w} and c_{f}.\n"
            "- Uses thin-walled St Venant I_{T} = (2 b_{t} t_{f}^3 + h_{w} t_{w}^3) / 3 and Vlasov I_{w} = t_{f} b_{t}^3 (h_{t} - t_{f})^2 / 24.\n"
            "- Gross web shear area A_{v,z} = h_{w} t_{w} applies Cl. 6.2.6(3)(d) at base η_{v} = 1.0."
        ),
    )

    with document_section(id="geometry", title="Geometry, flat widths, area and shear area"):
        clear_web_depth: Annotated[
            float,
            symbol(
                id="h_w",
                glyph="h_{w}",
                description="Clear web depth between inner flange faces",
                unit="mm",
            ),
        ] = section_depth - 2.0 * flange_thickness

        web_clear_depth: Annotated[
            float,
            symbol(
                id="c_w",
                glyph="c_{w}",
                description="Flat web clear depth between 45° fillet weld toes (Table 5.2)",
                unit="mm",
            ),
        ] = clear_web_depth - 2.0 * math.sqrt(2.0) * weld_throat

        flange_outstand_width: Annotated[
            float,
            symbol(
                id="c_f",
                glyph="c_{f}",
                description="Flat flange outstand width beyond 45° fillet weld toe (Table 5.2)",
                unit="mm",
            ),
        ] = 0.5 * (section_width - web_thickness) - math.sqrt(2.0) * weld_throat

        flange_centroid_half_spacing: Annotated[
            float,
            symbol(
                id="h_f",
                glyph="h_{f}",
                description="Half-distance between flange centroids (from y-y axis)",
                unit="mm",
            ),
        ] = (section_depth - flange_thickness) / 2.0

        flange_area: Annotated[
            float,
            symbol(
                id="A_fl",
                glyph="A_{fl}",
                description="Single flange plate area",
                unit="mm^2",
            ),
        ] = section_width * flange_thickness

        web_area: Annotated[
            float,
            symbol(
                id="A_w",
                glyph="A_{w}",
                description="Clear web plate area",
                unit="mm^2",
            ),
        ] = clear_web_depth * web_thickness

        area: Annotated[
            float,
            symbol(
                id="A_sec",
                glyph="A_{sec}",
                description="Gross cross-sectional area (three rectangular plates)",
                unit="mm^2",
            ),
        ] = 2.0 * flange_area + web_area

        mass_per_metre: Annotated[
            float,
            symbol(
                id="m_L",
                glyph="m_{L}",
                description="Mass per unit length",
                unit="kg/m",
            ),
        ] = area * STEEL_DENSITY / 1.0e6

        web_slenderness_ratio: Annotated[
            float,
            symbol(
                id="c_w_t_w",
                glyph="c_{w}/t_{w}",
                description="Flat web width-to-thickness ratio clear of fillet welds",
                unit="",
            ),
        ] = web_clear_depth / web_thickness

        flange_slenderness_ratio: Annotated[
            float,
            symbol(
                id="c_f_t_f",
                glyph="c_{f}/t_{f}",
                description="Flat flange outstand width-to-thickness ratio clear of fillet welds",
                unit="",
            ),
        ] = flange_outstand_width / flange_thickness

        shear_area_z: Annotated[
            float,
            symbol(
                id="A_v_z",
                glyph="A_{v,z}",
                description="Gross web shear area parallel to web (EN 1993-1-1 Cl. 6.2.6(3)(d), base η = 1.0)",
                unit="mm^2",
            ),
        ] = clear_web_depth * web_thickness

        surface_area_per_metre: Annotated[
            float,
            symbol(
                id="A_m",
                glyph="A_{m}",
                description="Exposed surface area per unit length (three-plate perimeter)",
                unit="m^2/m",
            ),
        ] = (2.0 * section_depth + 4.0 * section_width - 2.0 * web_thickness) / 1000.0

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

    with document_section(id="bending", title="Second moments of area and moduli"):
        second_moment_y: Annotated[
            float,
            symbol(
                id="I_y",
                glyph="I_{y}",
                description="Second moment of area about major axis (y-y)",
                unit="mm^4",
            ),
        ] = (
            2.0 * flange_area * flange_thickness**2 / 12.0
            + 2.0 * flange_area * flange_centroid_half_spacing**2
            + web_area * clear_web_depth**2 / 12.0
        )

        second_moment_z: Annotated[
            float,
            symbol(
                id="I_z",
                glyph="I_{z}",
                description="Second moment of area about minor axis (z-z)",
                unit="mm^4",
            ),
        ] = (
            2.0 * flange_area * section_width**2 / 12.0
            + web_area * web_thickness**2 / 12.0
        )

        radius_of_gyration_y: Annotated[
            float,
            symbol(
                id="i_y",
                glyph="i_{y}",
                description="Radius of gyration about major axis (y-y)",
                unit="mm",
            ),
        ] = math.sqrt(second_moment_y / area)

        radius_of_gyration_z: Annotated[
            float,
            symbol(
                id="i_z",
                glyph="i_{z}",
                description="Radius of gyration about minor axis (z-z)",
                unit="mm",
            ),
        ] = math.sqrt(second_moment_z / area)

        elastic_modulus_y: Annotated[
            float,
            symbol(
                id="W_el_y",
                glyph="W_{el,y}",
                description="Elastic section modulus about major axis (y-y)",
                unit="mm^3",
            ),
        ] = second_moment_y / (section_depth / 2.0)

        elastic_modulus_z: Annotated[
            float,
            symbol(
                id="W_el_z",
                glyph="W_{el,z}",
                description="Elastic section modulus about minor axis (z-z)",
                unit="mm^3",
            ),
        ] = second_moment_z / (section_width / 2.0)

        plastic_modulus_y: Annotated[
            float,
            symbol(
                id="W_pl_y",
                glyph="W_{pl,y}",
                description="Plastic section modulus about major axis (y-y)",
                unit="mm^3",
            ),
        ] = (
            2.0 * flange_area * flange_centroid_half_spacing
            + web_area * clear_web_depth / 4.0
        )

        plastic_modulus_z: Annotated[
            float,
            symbol(
                id="W_pl_z",
                glyph="W_{pl,z}",
                description="Plastic section modulus about minor axis (z-z)",
                unit="mm^3",
            ),
        ] = (
            2.0 * flange_area * (section_width / 4.0)
            + web_area * (web_thickness / 4.0)
        )

    with document_section(id="torsion", title="Torsional and warping constants"):
        warping_constant: Annotated[
            float,
            symbol(
                id="I_w",
                glyph="I_{w}",
                description="Warping constant (thin-walled Vlasov flange formula)",
                unit="mm^6",
            ),
        ] = (
            flange_thickness
            * section_width**3
            * (section_depth - flange_thickness) ** 2
            / 24.0
        )

        torsional_constant: Annotated[
            float,
            symbol(
                id="I_T",
                glyph="I_{T}",
                description="St Venant torsional constant (thin-walled three-plate sum)",
                unit="mm^4",
            ),
        ] = (
            2.0 * section_width * flange_thickness**3
            + clear_web_depth * web_thickness**3
        ) / 3.0

    return {
        "area": area,
        "mass_per_metre": mass_per_metre,
        "clear_web_depth": clear_web_depth,
        "web_clear_depth": web_clear_depth,
        "flange_outstand_width": flange_outstand_width,
        "flange_centroid_half_spacing": flange_centroid_half_spacing,
        "surface_area_per_metre": surface_area_per_metre,
        "surface_area_per_tonne": surface_area_per_tonne,
        "web_slenderness_ratio": web_slenderness_ratio,
        "flange_slenderness_ratio": flange_slenderness_ratio,
        "second_moment_y": second_moment_y,
        "second_moment_z": second_moment_z,
        "radius_of_gyration_y": radius_of_gyration_y,
        "radius_of_gyration_z": radius_of_gyration_z,
        "elastic_modulus_y": elastic_modulus_y,
        "elastic_modulus_z": elastic_modulus_z,
        "plastic_modulus_y": plastic_modulus_y,
        "plastic_modulus_z": plastic_modulus_z,
        "torsional_constant": torsional_constant,
        "warping_constant": warping_constant,
        "shear_area_z": shear_area_z,
    }
