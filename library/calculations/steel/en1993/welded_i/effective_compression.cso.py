"""Cross-section classification and effective properties for a welded I-section in pure compression."""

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
from _cso_bindings.shared.en1993.plates.outstand_element import (
    calculate as outstand_plate_reduction,
)
from _cso_bindings.steel.en1993.welded_i.properties import (
    calculate as section_properties,
)
from shared.en1993.material.grades import En10025Part, SteelGrade

from .inputs import (
    FlangeThickness,
    SectionDepth,
    SectionWidth,
    SteelDensity,
    WebThickness,
    WeldThroat,
)


@calculation(
    id="en1993-welded-i-effective-compression",
    title="EN 1993: Welded I-section effective properties (pure compression)",
    metadata={
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-5",
        "keyOutputs": [
            "area",
            "governing_yield_strength",
            "web_slenderness_ratio",
            "flange_slenderness_ratio",
            "section_class",
            "effective_area",
            "area_reduction_factor",
        ],
    },
)
@section(
    id="effective-compression",
    title="Effective section properties in pure compression",
    root=True,
)
def calculate(
    section_depth: SectionDepth = 600.0,
    section_width: SectionWidth = 250.0,
    web_thickness: WebThickness = 10.0,
    flange_thickness: FlangeThickness = 20.0,
    weld_throat: WeldThroat = 6.0,
    density: SteelDensity = 7850.0,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
) -> CalculationResults:
    assert section_depth > 2.0 * flange_thickness, (
        "Section depth must exceed twice the flange thickness"
    )
    assert (section_depth - 2.0 * flange_thickness) ** 2 > 8.0 * weld_throat**2, (
        "Clear web depth h_t - 2 t_f must exceed 2 sqrt(2) a_w so flat web depth c_w is positive"
    )
    assert section_width > web_thickness, (
        "Section width must exceed web thickness"
    )
    assert (section_width - web_thickness) ** 2 > 8.0 * weld_throat**2, (
        "Flange projection (b_t - t_w) / 2 must exceed sqrt(2) a_w so flat flange outstand c_f is positive"
    )
    assert en10025_part != 2 or steel_grade != 420, (
        "S420 is not in EN 10025-2; select EN 10025-3 (N/NL) or EN 10025-4 (M/ML)"
    )
    assert en10025_part == 2 or steel_grade != 235, (
        "S235 is only covered under EN 10025-2"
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
            "- Uniform concentric compression only; excludes bending, shear, and member buckling.\n"
            "- Steps web and flange yield strengths separately at t_{w} and t_{f} with element-specific ε.\n"
            "- Keeps web-flange weld zones fully effective with zero centroid shift by double symmetry.\n"
            "- Pair A_{eff} with governing minimum f_{y,sec} in downstream Cl. 6.2.4 resistance checks."
        ),
    )

    profile = section_properties(
        section_depth=section_depth,
        section_width=section_width,
        web_thickness=web_thickness,
        flange_thickness=flange_thickness,
        weld_throat=weld_throat,
        density=density,
    )
    web_material = select_yield_strength(
        thickness=web_thickness,
        steel_grade=steel_grade,
        en10025_part=en10025_part,
    )
    flange_material = select_yield_strength(
        thickness=flange_thickness,
        steel_grade=steel_grade,
        en10025_part=en10025_part,
    )

    with document_section(id="gross-and-material", title="Governing material strength"):
        governing_yield_strength: Annotated[
            float,
            symbol(
                id="f_ysec",
                glyph="f_{y,sec}",
                description="Governing nominal yield strength of section",
                unit="N/mm^2",
                comment="Minimum of web and flange yield strengths; pair with A_eff for N_c,Rd",
            ),
        ] = min(web_material["yield_strength"], flange_material["yield_strength"])

    web_plate = internal_plate_reduction(
        slenderness_ratio=profile["web_slenderness_ratio"],
        yield_strength=web_material["yield_strength"],
        stress_ratio=1.0,
    )
    flange_plate = outstand_plate_reduction(
        slenderness_ratio=profile["flange_slenderness_ratio"],
        yield_strength=flange_material["yield_strength"],
        stress_ratio=1.0,
        stress_mode=1,
    )

    with document_section(id="classification", title="Cross-section classification"):
        web_class: Annotated[
            int,
            symbol(
                id="C_w",
                glyph="C_{w}",
                description="Internal web class in uniform compression (1 to 4)",
                unit="",
                comment="EN 1993-1-1 Table 5.2 (sheet 1 of 3)",
                conditional="table",
            ),
        ] = (
            1
            if profile["web_slenderness_ratio"] <= 33.0 * web_plate["epsilon"]
            else 2
            if profile["web_slenderness_ratio"] <= 38.0 * web_plate["epsilon"]
            else 3
            if profile["web_slenderness_ratio"] <= 42.0 * web_plate["epsilon"]
            else 4
        )

        flange_class: Annotated[
            int,
            symbol(
                id="C_fl",
                glyph="C_{fl}",
                description="Outstand flange class in uniform compression (1 to 4)",
                unit="",
                comment="EN 1993-1-1 Table 5.2 (sheet 2 of 3)",
                conditional="table",
            ),
        ] = (
            1
            if profile["flange_slenderness_ratio"] <= 9.0 * flange_plate["epsilon"]
            else 2
            if profile["flange_slenderness_ratio"] <= 10.0 * flange_plate["epsilon"]
            else 3
            if profile["flange_slenderness_ratio"] <= 14.0 * flange_plate["epsilon"]
            else 4
        )

        section_class: Annotated[
            int,
            symbol(
                id="C_sec",
                glyph="C_{sec}",
                description="Governing cross-section class in pure compression (1 to 4)",
                unit="",
                comment="EN 1993-1-1 Cl. 5.5.2(6) / Table 5.2",
            ),
        ] = max(web_class, flange_class)

    with document_section(
        id="effective-properties", title="Effective section properties"
    ):
        reduced_area: Annotated[
            float,
            symbol(
                id="A_red",
                glyph="A_{red}",
                description="Reduced area deducting ineffective flat web and flange strips (applied when Class 4)",
                unit="mm^2",
                comment="EN 1993-1-5 Cl. 4.4(2)",
            ),
        ] = (
            profile["area"]
            - 4.0
            * flange_thickness**2
            * profile["flange_slenderness_ratio"]
            * (1.0 - flange_plate["reduction_factor"])
            - web_thickness**2
            * profile["web_slenderness_ratio"]
            * (1.0 - web_plate["reduction_factor"])
        )

        effective_area: Annotated[
            float,
            symbol(
                id="A_eff",
                glyph="A_{eff}",
                description="Effective cross-sectional area in pure compression",
                unit="mm^2",
                comment="EN 1993-1-5 Cl. 4.4(2)",
            ),
        ] = reduced_area if section_class == 4 else profile["area"]

        area_reduction_factor: Annotated[
            float,
            symbol(
                id="eta_A",
                glyph="η_{A}",
                description="Effective-to-gross area retention ratio A_eff / A_sec",
                unit="",
            ),
        ] = effective_area / profile["area"]

    return {
        "area": profile["area"],
        "mass_per_metre": profile["mass_per_metre"],
        "second_moment_y": profile["second_moment_y"],
        "second_moment_z": profile["second_moment_z"],
        "radius_of_gyration_y": profile["radius_of_gyration_y"],
        "radius_of_gyration_z": profile["radius_of_gyration_z"],
        "torsional_constant": profile["torsional_constant"],
        "warping_constant": profile["warping_constant"],
        "web_slenderness_ratio": profile["web_slenderness_ratio"],
        "flange_slenderness_ratio": profile["flange_slenderness_ratio"],
        "web_yield_strength": web_material["yield_strength"],
        "flange_yield_strength": flange_material["yield_strength"],
        "governing_yield_strength": governing_yield_strength,
        "web_reduction_factor": web_plate["reduction_factor"],
        "flange_reduction_factor": flange_plate["reduction_factor"],
        "section_class": section_class,
        "effective_area": effective_area,
        "area_reduction_factor": area_reduction_factor,
    }
