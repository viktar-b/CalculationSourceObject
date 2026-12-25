"""Stem plastic shear resistance, high-shear reduction, and single-flange local stem bearing yielding resistance for rolled tees split from I- or H-sections."""

from typing import Annotated, Final

from cso_python import (
    CalculationResults,
    applicable,
    calculation,
    check,
    document_section,
    figure,
    section,
    symbol,
    text,
)
from _cso_bindings.shared.en1993.material.yield_strength import (
    calculate as select_yield_strength,
)
from _cso_bindings.shared.en1993.national_annex import (
    calculate as national_annex_factors,
)
from _cso_bindings.shared.en1993.resistance.shear import (
    calculate as shear_resistance,
)
from _cso_bindings.steel.en1993.tee_split_from_i.properties import (
    calculate as section_properties,
)
from shared.en1993.annexes import NationalAnnex
from shared.en1993.material.grades import En10025Part, SteelGrade
from shared.en1993.resistance.types import (
    DesignShearForce,
    DesignTransverseForce,
    EndClearDistance,
    SingleFlangeBearingPosition,
    StiffBearingLength,
)

from .inputs import (
    FlangeThickness,
    RootRadius,
    SectionBreadth,
    SectionDepth,
    WebThickness,
)


@calculation(
    id="en1993-tee-split-from-i-shear-web",
    title="EN 1993: Tee split from I-section shear and local stem bearing resistance",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.2.6, 6.2.8 & Table 5.2",
        "keyOutputs": [
            "plastic_shear_resistance",
            "shear_utilization",
            "stem_bearing_yielding_resistance",
            "stem_bearing_utilization",
        ],
    },
)
@section(
    id="tee-shear-web-resistance",
    title="Split tee stem shear and single-flange local bearing resistance",
    root=True,
)
def calculate(
    section_breadth: SectionBreadth = 258.8,
    section_depth: SectionDepth = 133.4,
    web_thickness: WebThickness = 12.8,
    flange_thickness: FlangeThickness = 20.5,
    root_radius: RootRadius = 12.7,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
    national_annex: NationalAnnex = 1,
    applied_shear: DesignShearForce = 150.0,
    bearing_position: SingleFlangeBearingPosition = 1,
    stiff_bearing_length: StiffBearingLength = 100.0,
    end_distance: EndClearDistance = 50.0,
    applied_transverse_force: DesignTransverseForce = 200.0,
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
            "y-y (flange) and z-z (symmetry). Point C marks the centroid (C_y "
            "from outer flange face) and S marks the shear centre."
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

    text(
        id="scope",
        content=(
            "- Uses Cl. 6.2.6(3)(c) rolled tee shear area A_{v,z} = 0.9 (A_{sec} - b_{t} t_{f}) and Cl. 6.2.8 ρ_{V}; "
            "omits two-flange EN 1993-1-5 Cl. 5/6 rules, which require two supported web edges.\n"
            "- Checks single-flange local stem bearing yielding (1:1 spread through t_{f} + r_{t}; c_{end} used only for p_{F,t} = 2), "
            "qualified by outstand Class 3 limit c_{w} / t_{w} <= 14 ε_{v} (Table 5.2).\n"
            "- Excludes Class 4 outstand stem buckling/crippling (c_{w} / t_{w} > 14 ε_{v}), stem shear buckling, and torsion."
        ),
    )

    na_factors = national_annex_factors(national_annex=national_annex)
    profile = section_properties(
        section_breadth=section_breadth,
        section_depth=section_depth,
        web_thickness=web_thickness,
        flange_thickness=flange_thickness,
        root_radius=root_radius,
    )
    web_material = select_yield_strength(
        thickness=web_thickness,
        steel_grade=steel_grade,
        en10025_part=en10025_part,
    )

    with document_section(id="stem-basis", title="Single-flange web-slenderness basis"):
        two_flange_web_depth: Final[
            Annotated[
                float,
                symbol(
                    id="h_w_tee",
                    glyph="h_{w,t}",
                    description="Two-flange web depth (zero because single-flange tee stem has a free toe)",
                    unit="mm",
                ),
            ]
        ] = 0.0

    shear = shear_resistance(
        shear_area=profile["shear_area_z"],
        yield_strength=web_material["yield_strength"],
        web_depth=two_flange_web_depth,
        web_thickness=web_thickness,
        applied_shear=applied_shear,
        gamma_m0=na_factors["gamma_m0"],
    )

    with document_section(id="stem-shear-check", title="Stem plastic shear check"):
        stem_shear_utilization: Annotated[
            float,
            symbol(
                id="u_V_chk",
                glyph="u_{V,chk}",
                description="Stem plastic shear utilization ratio V_Ed / V_pl,Rd (Cl. 6.2.6)",
                unit="",
            ),
        ] = applied_shear / shear["plastic_shear_resistance"]

        check(
            id="shear-utilization",
            targets=("stem_shear_utilization",),
            explanation="Stem plastic shear utilization does not exceed 1.0 (EN 1993-1-1 Cl. 6.2.6)",
            predicate=stem_shear_utilization <= 1.0,
        )

    with document_section(
        id="stem-local-bearing",
        title="Single-flange local stem bearing yielding and outstand slenderness",
    ):
        stem_outstand_slenderness: Annotated[
            float,
            symbol(
                id="lambda_cw",
                glyph="λ_{cw}",
                description="Clear flat stem outstand width-to-thickness ratio c_w / t_w",
                unit="",
            ),
        ] = profile["web_clear_slenderness_ratio"]

        stem_outstand_class3_limit: Annotated[
            float,
            symbol(
                id="lambda_cw_lim",
                glyph="λ_{cw,lim}",
                description="Class 3 outstand compression limit 14 ε_v (EN 1993-1-1 Table 5.2 sheet 2)",
                unit="",
            ),
        ] = 14.0 * shear["epsilon"]

        effective_bearing_length: Annotated[
            float,
            symbol(
                id="b_eff",
                glyph="b_{eff}",
                description="Effective stem bearing length at 1:1 dispersion through flange and root fillet",
                unit="mm",
            ),
        ] = (
            stiff_bearing_length + 2.0 * (flange_thickness + root_radius)
            if bearing_position == 1
            else stiff_bearing_length
            + (flange_thickness + root_radius)
            + min(end_distance, flange_thickness + root_radius)
        )

        stem_bearing_yielding_resistance: Annotated[
            float,
            symbol(
                id="F_y_Rd",
                glyph="F_{y,Rd}",
                description="Single-flange local stem bearing yielding resistance at stem root",
                unit="kN",
                comment="Factor 1000 converts N to kN",
            ),
        ] = (
            effective_bearing_length
            * web_thickness
            * web_material["yield_strength"]
            / (na_factors["gamma_m0"] * 1000.0)
        )

        applicable(
            id="stem-outstand-compression-slenderness",
            targets=("stem_bearing_yielding_resistance",),
            explanation=(
                "Clear stem outstand slenderness c_w / t_w does not exceed Class 3 limit 14 ε_v "
                "(EN 1993-1-1 Table 5.2 sheet 2); slender free-toe stems require outstand buckling verification"
            ),
            predicate=stem_outstand_slenderness <= stem_outstand_class3_limit,
        )

        stem_bearing_utilization: Annotated[
            float,
            symbol(
                id="u_F",
                glyph="u_{F}",
                description="Local stem bearing yielding utilization ratio F_Ed / F_y,Rd",
                unit="",
            ),
        ] = applied_transverse_force / stem_bearing_yielding_resistance

        check(
            id="stem-bearing-utilization",
            targets=("stem_bearing_utilization",),
            explanation="Single-flange local stem bearing yielding utilization does not exceed 1.0",
            predicate=stem_bearing_utilization <= 1.0,
        )

    return {
        "area": profile["area"],
        "shear_area_z": profile["shear_area_z"],
        "web_yield_strength": web_material["yield_strength"],
        "plastic_shear_resistance": shear["plastic_shear_resistance"],
        "shear_utilization": stem_shear_utilization,
        "high_shear_reduction_factor": shear["high_shear_reduction_factor"],
        "stem_outstand_slenderness": stem_outstand_slenderness,
        "stem_outstand_class3_limit": stem_outstand_class3_limit,
        "effective_bearing_length": effective_bearing_length,
        "stem_bearing_yielding_resistance": stem_bearing_yielding_resistance,
        "stem_bearing_utilization": stem_bearing_utilization,
    }
