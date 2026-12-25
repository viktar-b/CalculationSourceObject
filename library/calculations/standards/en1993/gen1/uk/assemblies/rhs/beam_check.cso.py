"""UK NA to BS EN 1993 composed ULS beam design check for rectangular hollow sections (RHS)."""

from typing import Annotated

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

from _cso_bindings.standards.en1993.gen1.cen.assemblies.rhs.effective_bending import (
    calculate as effective_bending,
)
from _cso_bindings.standards.en1993.gen1.cen.clauses.buckling.elastic_critical_moment import (
    calculate as elastic_critical_moment,
)
from _cso_bindings.standards.en1993.gen1.cen.clauses.buckling.lateral_torsional import (
    calculate as lateral_torsional_buckling,
)
from _cso_bindings.standards.en1993.gen1.cen.clauses.resistance.bending import (
    calculate as cross_section_bending,
)
from _cso_bindings.standards.en1993.gen1.cen.clauses.resistance.shear import (
    calculate as shear_resistance,
)
from _cso_bindings.standards.en1993.gen1.uk.clauses.ltb_curves import (
    calculate as uk_ltb_curves,
)
from standards.en1993.gen1.cen.assemblies.rhs.inputs import (
    SectionDepth,
    SectionWidth,
    WallThickness,
)
from standards.en1993.gen1.cen.clauses.buckling.ltb_types import (
    LtbBucklingLength,
    LtbMethod,
    MomentFactorC1,
    MomentModificationKc,
)
from standards.en1993.gen1.cen.clauses.material.grades import (
    HollowSteelDelivery,
    ManufacturingProcess,
    SteelGrade,
)
from standards.en1993.gen1.cen.clauses.resistance.interaction_types import DesignMomentY
from standards.en1993.gen1.cen.clauses.resistance.types import DesignShearForce
from standards.en1993.gen1.uk.clauses.ndp import UK_ETA_SHEAR, UK_GAMMA_M0, UK_GAMMA_M1


@calculation(
    id="uk-en1993-rhs-beam-check",
    title="UK NA to BS EN 1993: Rectangular hollow section ULS beam design check",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.2.5, 6.2.6, 6.2.8 & 6.3.2 / BS EN 1993-1-5 Cl. 5.1 / UK NA.2.15 & NA.2.17",
        "keyOutputs": [
            "section_class",
            "plastic_shear_resistance",
            "governing_bending_resistance",
            "governing_utilization",
        ],
    },
)
@section(
    id="uk-rhs-beam-check",
    title="Rectangular hollow section ULS beam design check (UK NA)",
    root=True,
)
def calculate(
    section_depth: SectionDepth = 200.0,
    section_width: SectionWidth = 100.0,
    wall_thickness: WallThickness = 10.0,
    manufacturing_process: ManufacturingProcess = 1,
    steel_grade: SteelGrade = 355,
    delivery_condition: HollowSteelDelivery = 1,
    buckling_length_lt: LtbBucklingLength = 6000.0,
    moment_factor_c1: MomentFactorC1 = 1.0,
    ltb_method: LtbMethod = 1,
    moment_modification_kc: MomentModificationKc = 1.0,
    applied_moment_y: DesignMomentY = 85.0,
    applied_shear: DesignShearForce = 180.0,
) -> CalculationResults:
    assert manufacturing_process != 2 or wall_thickness <= 40.0, (
        "Cold-formed hollow sections (EN 10219-1/-2) cover nominal wall thickness t_t <= 40 mm"
    )
    assert (
        manufacturing_process == 1 and section_depth > 4.0 * wall_thickness
    ) or (
        manufacturing_process == 2
        and (
            (wall_thickness <= 6.0 and section_depth > 4.0 * wall_thickness)
            or (
                wall_thickness > 6.0
                and wall_thickness <= 10.0
                and section_depth > 5.0 * wall_thickness
            )
            or (wall_thickness > 10.0 and section_depth > 6.0 * wall_thickness)
        )
    ), "Section depth h_t must leave positive flat webs clear of inner and outer corner radii"
    assert (
        manufacturing_process == 1 and section_width > 4.0 * wall_thickness
    ) or (
        manufacturing_process == 2
        and (
            (wall_thickness <= 6.0 and section_width > 4.0 * wall_thickness)
            or (
                wall_thickness > 6.0
                and wall_thickness <= 10.0
                and section_width > 5.0 * wall_thickness
            )
            or (wall_thickness > 10.0 and section_width > 6.0 * wall_thickness)
        )
    ), "Section width b_t must leave positive flat flanges clear of inner and outer corner radii"
    assert manufacturing_process != 1 or delivery_condition != 3, (
        "Hot-finished hollow sections (EN 10210-1:2006) do not include thermomechanical (MH/MLH) grades"
    )
    assert delivery_condition != 1 or steel_grade <= 355, (
        "Non-alloy hollow sections (JRH/J0H/J2H/K2H) cover S235, S275, and S355 only"
    )
    assert delivery_condition == 1 or steel_grade != 235, (
        "S235 is only covered as non-alloy steel (S235JRH)"
    )
    assert manufacturing_process != 2 or delivery_condition != 2 or steel_grade != 420, (
        "EN 10219-1:2006 covers S420 only in thermomechanical condition (S420MH/MLH)"
    )

    figure(
        id="diagram",
        path="../../../cen/assemblies/rhs/diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Rectangular hollow section (RHS) with depth h_t, width b_t, "
            "wall thickness t_t, corner radii r_in and r_out, and EN 1993-1-1 "
            "principal axes y-y (major) and z-z (minor)."
        ),
        alt="Schematic rectangular hollow section of depth h_t, width b_t, wall thickness t_t, inner corner radius r_in, outer corner radius r_out, and principal axes y and z.",
    )
    text(
        id="scope",
        content=(
            "- Evaluates ULS major-axis RHS beam checks per NA to BS EN 1993-1-1 under non-negative M_{y,Ed} and V_{Ed}; when h_{t} <= b_{t}, LTB is not governing (M_{b,Rd} = M_{c,Rd}, Cl. 6.3.2.1(2)).\n"
            "- Forwards ρ_{V} from Cl. 6.2.6 shear resistance (with UK NA η_{v,UK} = 1.0) into Cl. 6.2.8 bending so high-shear moment reduction applies whenever V_{Ed} > 0.5 V_{pl,Rd}.\n"
            "- Applies UK NA.2.17 hot-finished (b/c/d) or cold-formed (c/d) RHS LTB curves for Cl. 6.3.2.3 or Table 6.4 curve d for Cl. 6.3.2.2; warping I_{w} = 0."
        ),
    )

    effective = effective_bending(
        section_depth=section_depth,
        section_width=section_width,
        wall_thickness=wall_thickness,
        manufacturing_process=manufacturing_process,
        steel_grade=steel_grade,
        delivery_condition=delivery_condition,
    )

    with document_section(
        id="beam-section-parameters",
        title="Shear area, aspect ratio, and UK NA.2.17 profile family",
    ):
        clear_web_depth: Annotated[
            float,
            symbol(
                id="h_wc",
                glyph="h_{w,c}",
                description="Clear web height between flange walls (h_t - 2 t_t)",
                unit="mm",
            ),
        ] = section_depth - 2.0 * wall_thickness

        shear_area_z: Annotated[
            float,
            symbol(
                id="A_v_z_chk",
                glyph="A_{v,z,chk}",
                description="Shear area parallel to depth h_t (BS EN 1993-1-1 Cl. 6.2.6(3)(f))",
                unit="mm^2",
            ),
        ] = effective["area"] * section_depth / (section_width + section_depth)

        depth_to_width_ratio: Annotated[
            float,
            symbol(
                id="r_hb",
                glyph="r_{hb}",
                description="Section depth-to-width ratio h_t / b_t",
                unit="",
            ),
        ] = section_depth / section_width

        uk_ltb_profile: Annotated[
            int,
            symbol(
                id="p_LT_rhs",
                glyph='p_{"LT,RHS"}',
                description="UK NA.2.17 hollow-section LTB profile code (4 = hot-finished RHS, 5 = cold-formed RHS)",
                unit="",
            ),
        ] = 4 if manufacturing_process == 1 else 5

    shear_cap = shear_resistance(
        shear_area=shear_area_z,
        yield_strength=effective["yield_strength"],
        web_depth=clear_web_depth,
        web_thickness=wall_thickness,
        applied_shear=applied_shear,
        eta=UK_ETA_SHEAR,
        gamma_m0=UK_GAMMA_M0,
    )

    bending_cap = cross_section_bending(
        section_class=effective["section_class"],
        plastic_modulus=effective["plastic_modulus_y"],
        elastic_modulus=effective["elastic_modulus_y"],
        effective_modulus=effective["effective_modulus_y"],
        yield_strength=effective["yield_strength"],
        gamma_m0=UK_GAMMA_M0,
        rho_v=shear_cap["high_shear_reduction_factor"],
        web_section_modulus=0.0,
    )

    critical_cap = elastic_critical_moment(
        second_moment_z=effective["second_moment_z"],
        torsional_constant=effective["torsional_constant"],
        warping_constant=0.0,
        buckling_length_lt=buckling_length_lt,
        moment_factor_c1=moment_factor_c1,
    )

    uk_ltb = uk_ltb_curves(
        uk_ltb_profile=uk_ltb_profile,
        depth_to_width_ratio=depth_to_width_ratio,
        ltb_method=ltb_method,
    )

    ltb_cap = lateral_torsional_buckling(
        elastic_critical_moment=critical_cap["elastic_critical_moment"],
        section_modulus_y=bending_cap["governing_section_modulus"],
        yield_strength=effective["yield_strength"],
        imperfection_factor_lt=uk_ltb["imperfection_factor_lt"],
        ltb_method=uk_ltb["active_ltb_method"],
        lambda_lt_0=uk_ltb["lambda_lt_0"],
        beta_lt=uk_ltb["beta_lt"],
        gamma_m1=UK_GAMMA_M1,
        moment_modification_kc=moment_modification_kc,
    )

    with document_section(
        id="uls-design-checks",
        title="Ultimate limit state utilization checks",
    ):
        buckling_moment_resistance: Annotated[
            float,
            symbol(
                id="M_b_Rd_gov",
                glyph='M_{"b,Rd,gov"}',
                description="Design buckling resistance moment (equals M_c,Rd when h_t <= b_t)",
                unit="kNm",
            ),
        ] = (
            bending_cap["bending_resistance"]
            if section_depth <= section_width
            else ltb_cap["buckling_moment_resistance"]
        )

        governing_bending_resistance: Annotated[
            float,
            symbol(
                id="M_Rd",
                glyph='M_{"Rd"}',
                description="Governing major-axis bending resistance min(M_c,Rd, M_b,Rd,gov)",
                unit="kNm",
            ),
        ] = min(bending_cap["bending_resistance"], buckling_moment_resistance)

        shear_utilization: Annotated[
            float,
            symbol(
                id="u_V_chk",
                glyph="u_{V,chk}",
                description="Design plastic shear utilization ratio V_Ed / V_pl,Rd (Cl. 6.2.6)",
                unit="",
            ),
        ] = applied_shear / shear_cap["plastic_shear_resistance"]
        applicable(
            id="shear-buckling-exemption",
            targets=("shear_utilization",),
            explanation=(
                "Unstiffened web slenderness h_w / t_t does not exceed 72 ε / η "
                "(BS EN 1993-1-1 Cl. 6.2.6(6) / NA to BS EN 1993-1-5 Cl. NA.2.4)"
            ),
            predicate=(
                shear_cap["web_slenderness_ratio"]
                <= shear_cap["shear_buckling_slenderness_limit"]
            ),
        )
        check(
            id="shear-utilization",
            targets=("shear_utilization",),
            explanation="Plastic shear utilization does not exceed 1.0 (BS EN 1993-1-1 Cl. 6.2.6)",
            predicate=shear_utilization <= 1.0,
        )

        bending_utilization: Annotated[
            float,
            symbol(
                id="u_My",
                glyph="u_{My}",
                description="Cross-section major-axis bending utilization M_y,Ed / M_c,Rd (Cl. 6.2.5 / 6.2.8)",
                unit="",
            ),
        ] = (
            applied_moment_y / bending_cap["bending_resistance"]
            if bending_cap["bending_resistance"] > 0.0
            else 0.0
            if applied_moment_y == 0.0
            else shear_utilization
            + applied_moment_y / bending_cap["unreduced_bending_resistance"]
        )
        check(
            id="bending-utilization",
            targets=("bending_utilization",),
            explanation="Cross-section major-axis bending utilization does not exceed 1.0 (BS EN 1993-1-1 Cl. 6.2.5 / 6.2.8)",
            predicate=bending_utilization <= 1.0,
        )

        ltb_utilization: Annotated[
            float,
            symbol(
                id="u_LT",
                glyph="u_{LT}",
                description="Lateral-torsional buckling utilization M_y,Ed / M_b,Rd (equals u_My when h_t <= b_t)",
                unit="",
            ),
        ] = (
            applied_moment_y / buckling_moment_resistance
            if buckling_moment_resistance > 0.0
            else 0.0
            if applied_moment_y == 0.0
            else shear_utilization
            + applied_moment_y / bending_cap["unreduced_bending_resistance"]
        )
        check(
            id="ltb-utilization",
            targets=("ltb_utilization",),
            explanation="Lateral-torsional buckling utilization does not exceed 1.0 (BS EN 1993-1-1 Cl. 6.3.2 / UK NA.2.17)",
            predicate=ltb_utilization <= 1.0,
        )

        governing_utilization: Annotated[
            float,
            symbol(
                id="u_gov",
                glyph='u_{"gov"}',
                description="Governing ULS beam utilization across shear, bending, and LTB",
                unit="",
            ),
        ] = max(shear_utilization, bending_utilization, ltb_utilization)
        check(
            id="governing-utilization",
            targets=("governing_utilization",),
            explanation="Governing ULS beam utilization does not exceed 1.0",
            predicate=governing_utilization <= 1.0,
        )

    return {
        "section_class": effective["section_class"],
        "high_shear_reduction_factor": shear_cap["high_shear_reduction_factor"],
        "web_slenderness_ratio": shear_cap["web_slenderness_ratio"],
        "shear_buckling_slenderness_limit": shear_cap[
            "shear_buckling_slenderness_limit"
        ],
        "plastic_shear_resistance": shear_cap["plastic_shear_resistance"],
        "bending_resistance": bending_cap["bending_resistance"],
        "buckling_moment_resistance": buckling_moment_resistance,
        "governing_bending_resistance": governing_bending_resistance,
        "shear_utilization": shear_utilization,
        "bending_utilization": bending_utilization,
        "ltb_utilization": ltb_utilization,
        "governing_utilization": governing_utilization,
    }
