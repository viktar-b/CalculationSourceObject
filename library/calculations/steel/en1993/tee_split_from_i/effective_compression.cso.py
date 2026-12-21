"""Effective section properties for a structural tee split from a rolled I-section in pure compression."""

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
from _cso_bindings.shared.en1993.plates.outstand_element import (
    calculate as outstand_plate_reduction,
)
from _cso_bindings.steel.en1993.tee_split_from_i.properties import (
    calculate as section_properties,
)
from shared.en1993.material.grades import En10025Part, SteelGrade

from .inputs import (
    FlangeThickness,
    RootRadius,
    SectionBreadth,
    SectionDepth,
    SteelDensity,
    WebThickness,
)


@calculation(
    id="en1993-tee-split-from-i-effective-compression",
    title="EN 1993: Tee split from I-section effective properties (pure compression)",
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
            "centroid_shift_z",
        ],
    },
)
@section(
    id="effective-compression",
    title="Effective section properties in pure compression",
    root=True,
)
def calculate(
    section_breadth: SectionBreadth = 253.0,
    section_depth: SectionDepth = 338.9,
    web_thickness: WebThickness = 11.7,
    flange_thickness: FlangeThickness = 16.2,
    root_radius: RootRadius = 15.2,
    density: SteelDensity = 7850.0,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
) -> CalculationResults:
    assert section_breadth > web_thickness + 2.0 * root_radius, (
        "Section breadth must exceed web thickness plus twice the root radius."
    )
    assert section_depth > flange_thickness + root_radius, (
        "Section depth must exceed flange thickness plus the root radius."
    )
    assert en10025_part != 2 or steel_grade != 420, (
        "S420 is not in EN 10025-2; select EN 10025-3 (N/NL) or EN 10025-4 (M/ML)."
    )
    assert en10025_part == 2 or steel_grade != 235, (
        "S235 is only covered under EN 10025-2."
    )

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Structural tee split from an I- or H-section with EN 1993-1-1 axes "
            "y-y (flange) and z-z (symmetry). Point C marks the centroid and S "
            "marks the shear centre."
        ),
        alt=(
            "Schematic T-section cross-section with horizontal flange of breadth "
            "b_t and thickness t_f, vertical stem of thickness t_w, total depth "
            "h_t, two concave root fillets of radius r_t, centroid C at distance "
            "C_y below the top flange face, horizontal axis y-y, and vertical "
            "symmetry axis z-z."
        ),
    )

    text(
        id="scope",
        content=(
            "- Uniform concentric compression of rolled split tees; excludes welded tees and buckling.\n"
            "- Uses clear flat stem outstand c_w = h_t - t_f - r_t so the removed Class 4 strip clears root fillets and flange.\n"
            "- Uses each element's own f_y for ε and exports minimum f_y,sec.\n"
            "- Takes e_N,y positive toward outer flange face for ΔM_Ed,y = N_Ed · e_N,y (Cl. 6.2.9.3(2) Eq. (6.44))."
        ),
    )

    profile = section_properties(
        section_breadth=section_breadth,
        section_depth=section_depth,
        web_thickness=web_thickness,
        flange_thickness=flange_thickness,
        root_radius=root_radius,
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

    with document_section(id="governing-material", title="Governing yield strength"):
        governing_yield_strength: Annotated[
            float,
            symbol(
                id="f_ysec",
                glyph="f_{y,sec}",
                description="Governing nominal yield strength of section",
                unit="N/mm^2",
            ),
        ] = min(web_material["yield_strength"], flange_material["yield_strength"])

    web_plate = outstand_plate_reduction(
        slenderness_ratio=profile["web_clear_slenderness_ratio"],
        yield_strength=web_material["yield_strength"],
        stress_ratio=1.0,
        stress_mode=1,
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
                description="Stem outstand class in uniform compression (1 to 4)",
                unit="",
                comment="EN 1993-1-1 Table 5.2 (sheet 2 of 3) on clear stem c_w / t_w",
            ),
        ] = (
            1
            if profile["web_clear_slenderness_ratio"] <= 9.0 * web_plate["epsilon"]
            else 2
            if profile["web_clear_slenderness_ratio"] <= 10.0 * web_plate["epsilon"]
            else 3
            if profile["web_clear_slenderness_ratio"] <= 14.0 * web_plate["epsilon"]
            else 4
        )

        flange_class: Annotated[
            int,
            symbol(
                id="C_fl",
                glyph="C_{fl}",
                description="Flange outstand class in uniform compression (1 to 4)",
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
            ),
        ] = max(web_class, flange_class)

    with document_section(
        id="effective-properties", title="Effective area and centroid shift"
    ):
        web_outstand_width: Annotated[
            float,
            symbol(
                id="c_w",
                glyph="c_{w}",
                description="Clear flat stem outstand width below flange and root fillets",
                unit="mm",
            ),
        ] = section_depth - flange_thickness - root_radius

        flange_outstand_width: Annotated[
            float,
            symbol(
                id="c_f",
                glyph="c_{f}",
                description="Single flange outstand width clear of web and root fillet",
                unit="mm",
            ),
        ] = (section_breadth - web_thickness) / 2.0 - root_radius

        web_ineffective_width: Annotated[
            float,
            symbol(
                id="c_w_ineff",
                glyph="c_{w,ineff}",
                description="Ineffective stem width removed at free toe when Class 4",
                unit="mm",
            ),
        ] = (
            web_outstand_width * (1.0 - web_plate["reduction_factor"])
            if section_class == 4
            else 0.0
        )

        flange_ineffective_width: Annotated[
            float,
            symbol(
                id="c_f_ineff",
                glyph="c_{f,ineff}",
                description="Ineffective width removed at each free flange tip when Class 4",
                unit="mm",
            ),
        ] = (
            flange_outstand_width * (1.0 - flange_plate["reduction_factor"])
            if section_class == 4
            else 0.0
        )

        web_ineffective_area: Annotated[
            float,
            symbol(
                id="A_loss_w",
                glyph="A_{loss,w}",
                description="Ineffective stem area deducted when Class 4",
                unit="mm^2",
            ),
        ] = web_ineffective_width * web_thickness

        flange_ineffective_area: Annotated[
            float,
            symbol(
                id="A_loss_f",
                glyph="A_{loss,f}",
                description="Combined ineffective area deducted from both flange outstands when Class 4",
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
        ] = profile["area"] - web_ineffective_area - flange_ineffective_area

        area_reduction_factor: Annotated[
            float,
            symbol(
                id="eta_A",
                glyph="η_{A}",
                description="Effective-to-gross area retention ratio A_eff / A_sec",
                unit="",
            ),
        ] = effective_area / profile["area"]

        web_ineffective_centroid_distance: Annotated[
            float,
            symbol(
                id="z_loss_w",
                glyph="z_{loss,w}",
                description="Distance from outer flange face to centroid of removed stem strip",
                unit="mm",
            ),
        ] = section_depth - web_ineffective_width / 2.0

        effective_centroid_from_flange: Annotated[
            float,
            symbol(
                id="C_y_eff",
                glyph="C_{y,eff}",
                description="Distance from outer flange face to effective centroid along z-z",
                unit="mm",
            ),
        ] = (
            (
                profile["area"] * profile["centroid_from_flange"]
                - web_ineffective_area * web_ineffective_centroid_distance
                - flange_ineffective_area * (flange_thickness / 2.0)
            )
            / effective_area
            if section_class == 4
            else profile["centroid_from_flange"]
        )

        centroid_shift_z: Annotated[
            float,
            symbol(
                id="e_N_y",
                glyph="e_{N,y}",
                description="Shift of y-y centroidal axis along z-z, C_y - C_y,eff (positive toward outer flange)",
                unit="mm",
                comment="Cl. 6.2.9.3(2) Eq. (6.44); induces ΔM_Ed,y = N_Ed · e_N,y",
            ),
        ] = profile["centroid_from_flange"] - effective_centroid_from_flange

    return {
        "area": profile["area"],
        "mass_per_metre": profile["mass_per_metre"],
        "centroid_from_flange": profile["centroid_from_flange"],
        "shear_centre_offset_z": profile["shear_centre_offset_z"],
        "second_moment_y": profile["second_moment_y"],
        "second_moment_z": profile["second_moment_z"],
        "radius_of_gyration_y": profile["radius_of_gyration_y"],
        "radius_of_gyration_z": profile["radius_of_gyration_z"],
        "torsional_constant": profile["torsional_constant"],
        "warping_constant": profile["warping_constant"],
        "web_slenderness_ratio": profile["web_slenderness_ratio"],
        "web_clear_slenderness_ratio": profile["web_clear_slenderness_ratio"],
        "flange_slenderness_ratio": profile["flange_slenderness_ratio"],
        "web_yield_strength": web_material["yield_strength"],
        "flange_yield_strength": flange_material["yield_strength"],
        "governing_yield_strength": governing_yield_strength,
        "web_reduction_factor": web_plate["reduction_factor"],
        "flange_reduction_factor": flange_plate["reduction_factor"],
        "section_class": section_class,
        "effective_area": effective_area,
        "area_reduction_factor": area_reduction_factor,
        "effective_centroid_from_flange": effective_centroid_from_flange,
        "centroid_shift_z": centroid_shift_z,
    }
