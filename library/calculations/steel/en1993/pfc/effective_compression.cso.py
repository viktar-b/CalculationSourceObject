"""Effective section properties in pure compression for a hot-rolled parallel flange channel (PFC)."""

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
from _cso_bindings.steel.en1993.pfc.properties import (
    calculate as section_properties,
)
from shared.en1993.material.grades import En10025Part, SteelGrade

from .inputs import (
    FlangeThickness,
    RootRadius,
    SectionDepth,
    SectionWidth,
    WebThickness,
)


@calculation(
    id="en1993-pfc-effective-compression",
    title="EN 1993: Parallel flange channel effective properties (pure compression)",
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
            "centroid_shift_y",
        ],
    },
)
@section(
    id="effective-compression",
    title="Effective section properties in pure compression",
    root=True,
)
def calculate(
    section_depth: SectionDepth = 430.0,
    section_width: SectionWidth = 100.0,
    web_thickness: WebThickness = 11.0,
    flange_thickness: FlangeThickness = 19.0,
    root_radius: RootRadius = 15.0,
    steel_grade: SteelGrade = 275,
    en10025_part: En10025Part = 2,
) -> CalculationResults:
    assert section_depth > 2.0 * flange_thickness + 2.0 * root_radius, (
        "Section depth must exceed twice the sum of flange thickness and root radius"
    )
    assert section_width > web_thickness + root_radius, (
        "Section width must exceed the sum of web thickness and root radius"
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
            "Parallel flange channel (PFC) with EN 1993-1-1 axes y-y (major) "
            "and z-z (minor). Point C marks the centroid and S marks the shear centre."
        ),
        alt=(
            "Schematic parallel flange channel cross-section with depth h_t, width "
            "b_t, web thickness t_w, flange thickness t_f, root radius r_t, depth "
            "between fillets d_t, centroid C at C_y from the outer web face, shear "
            "centre S outside the web on axis y-y, and principal axes y and z."
        ),
    )

    text(
        id="scope",
        content=(
            "- Uniform concentric compression only; excludes axial-bending interaction and member buckling.\n"
            "- Uses each element's own f_y for ε and exports minimum f_y,sec.\n"
            "- Keeps root fillets and corner zones fully effective.\n"
            "- Takes e_N,z positive toward flange tips along y for ΔM_Ed,z = N_Ed · e_N,z (Cl. 6.2.2.5(4))."
        ),
    )

    profile = section_properties(
        section_depth=section_depth,
        section_width=section_width,
        web_thickness=web_thickness,
        flange_thickness=flange_thickness,
        root_radius=root_radius,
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

    with document_section(id="governing-material", title="Governing yield strength"):
        governing_yield_strength: Annotated[
            float,
            symbol(
                id="f_ysec",
                glyph="f_{y,sec}",
                description="Governing nominal yield strength of section (minimum of web and flange)",
                unit="N/mm^2",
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
        id="effective-properties", title="Effective area and centroid shift"
    ):
        flange_outstand_width: Annotated[
            float,
            symbol(
                id="c_f",
                glyph="c_{f}",
                description="Flat outstand width of one flange",
                unit="mm",
            ),
        ] = section_width - web_thickness - root_radius

        web_ineffective_area: Annotated[
            float,
            symbol(
                id="A_loss_w",
                glyph="A_{loss,w}",
                description="Ineffective area removed from the single internal web (0 for Class 1 to 3)",
                unit="mm^2",
            ),
        ] = (
            profile["depth_between_fillets"]
            * web_thickness
            * (1.0 - web_plate["reduction_factor"])
            if section_class == 4
            else 0.0
        )

        flange_ineffective_width: Annotated[
            float,
            symbol(
                id="b_loss_f",
                glyph="b_{loss,f}",
                description="Ineffective strip width at each flange free tip (0 for Class 1 to 3)",
                unit="mm",
            ),
        ] = (
            flange_outstand_width * (1.0 - flange_plate["reduction_factor"])
            if section_class == 4
            else 0.0
        )

        flange_ineffective_area: Annotated[
            float,
            symbol(
                id="A_loss_f",
                glyph="A_{loss,f}",
                description="Total ineffective area removed from the two outstand flanges (0 for Class 1 to 3)",
                unit="mm^2",
            ),
        ] = 2.0 * flange_ineffective_width * flange_thickness

        effective_area: Annotated[
            float,
            symbol(
                id="A_eff",
                glyph="A_{eff}",
                description="Effective cross-sectional area in pure compression",
                unit="mm^2",
            ),
        ] = profile["area"] - flange_ineffective_area - web_ineffective_area

        area_reduction_factor: Annotated[
            float,
            symbol(
                id="eta_A",
                glyph="η_{A}",
                description="Effective-to-gross area retention ratio A_eff / A_sec",
                unit="",
            ),
        ] = effective_area / profile["area"]

        centroid_shift_y: Annotated[
            float,
            symbol(
                id="e_N_z",
                glyph="e_{N,z}",
                description="Shift of the z-z centroidal axis along y, C_y,eff - C_y (positive toward flange tips)",
                unit="mm",
                comment="Cl. 6.2.2.5(4); induces ΔM_Ed,z = N_Ed · e_N,z",
            ),
        ] = (
            (
                web_ineffective_area * (profile["centroid_y"] - web_thickness / 2.0)
                - flange_ineffective_area
                * (
                    section_width
                    - flange_ineffective_width / 2.0
                    - profile["centroid_y"]
                )
            )
            / effective_area
            if section_class == 4
            else 0.0
        )

        effective_centroid_y: Annotated[
            float,
            symbol(
                id="C_y_eff",
                glyph="C_{y,eff}",
                description="Effective centroid distance along y-axis from outer back of web",
                unit="mm",
            ),
        ] = profile["centroid_y"] + centroid_shift_y

    return {
        "area": profile["area"],
        "mass_per_metre": profile["mass_per_metre"],
        "depth_between_fillets": profile["depth_between_fillets"],
        "centroid_y": profile["centroid_y"],
        "shear_centre_offset_y": profile["shear_centre_offset_y"],
        "second_moment_y": profile["second_moment_y"],
        "second_moment_z": profile["second_moment_z"],
        "radius_of_gyration_y": profile["radius_of_gyration_y"],
        "radius_of_gyration_z": profile["radius_of_gyration_z"],
        "elastic_modulus_z": profile["elastic_modulus_z"],
        "plastic_modulus_z": profile["plastic_modulus_z"],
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
        "effective_centroid_y": effective_centroid_y,
        "centroid_shift_y": centroid_shift_y,
    }
