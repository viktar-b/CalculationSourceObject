"""Axial tension resistance for back-to-back unequal leg angles (EN 1993-1-1 Cl. 6.2.3 & EN 1993-1-8 Cl. 3.10.3)."""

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
from _cso_bindings.standards.en1993.gen1.cen.clauses.material.yield_strength import (
    calculate as select_yield_strength,
)
from _cso_bindings.standards.en1993.gen1.cen.clauses.national_annex import (
    calculate as national_annex_factors,
)
from _cso_bindings.standards.en1993.gen1.cen.clauses.resistance.tension import (
    calculate as tension_resistance,
)
from _cso_bindings.standards.en1993.gen1.cen.assemblies.back_to_back_unequal_angles.properties import (
    calculate as section_properties,
)
from standards.en1993.gen1.cen.clauses.annexes import NationalAnnex
from standards.en1993.gen1.cen.clauses.material.grades import En10025Part, SteelGrade

from .inputs import (
    AngleOrientation,
    AngleSpacing,
    BoltCount,
    BoltPitchP1,
    ConnectionMode,
    EdgeDistanceE2,
    HoleDiameter,
    LegThickness,
    LongLegLength,
    RootRadius,
    ShortLegLength,
    ToeRadius,
)


@calculation(
    id="en1993-back-to-back-unequal-angles-tension",
    title="EN 1993: Back-to-back unequal angles tension resistance",
    metadata={
        "standard": "EN 1993-1-1 Cl. 6.2.3 / EN 1993-1-8 Cl. 3.10.3 / Table 3.8",
        "keyOutputs": [
            "plastic_tension_resistance",
            "ultimate_tension_resistance",
            "connection_ultimate_resistance",
            "tension_resistance",
        ],
    },
)
@section(id="double-angle-tension", title="Back-to-back unequal angles tension resistance", root=True)
def calculate(
    long_leg: LongLegLength = 150.0,
    short_leg: ShortLegLength = 90.0,
    thickness: LegThickness = 12.0,
    root_radius: RootRadius = 12.0,
    toe_radius: ToeRadius = 6.0,
    angle_spacing: AngleSpacing = 10.0,
    angle_orientation: AngleOrientation = 1,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
    national_annex: NationalAnnex = 1,
    connection_mode: ConnectionMode = 1,
    bolt_count: BoltCount = 2,
    hole_diameter: HoleDiameter = 22.0,
    edge_distance_e2: EdgeDistanceE2 = 40.0,
    bolt_pitch_p1: BoltPitchP1 = 75.0,
) -> CalculationResults:
    assert long_leg >= short_leg, "Long leg must be at least the short leg (h_t >= b_t)."
    assert thickness < short_leg, "Leg thickness must be less than short leg length (t_t < b_t)."
    assert toe_radius <= thickness, "Toe radius must not exceed leg thickness (r_toe <= t_t)."
    assert (
        root_radius + toe_radius <= short_leg - thickness
    ), "Root and toe radii must fit along the inner short-leg face (r_root + r_toe <= b_t - t_t)."
    assert (
        connection_mode == 3
        or hole_diameter < (long_leg if angle_orientation == 1 else short_leg) - thickness
    ), (
        "Bolt hole diameter must fit inside each connected vertical leg outstand "
        "(d_0 < h_v - t_t)."
    )
    assert connection_mode != 2 or edge_distance_e2 > 0.5 * hole_diameter, (
        "Edge distance e_2 must exceed half the bolt hole diameter (e_2 > 0.5 d_0)."
    )
    assert (
        connection_mode != 2
        or edge_distance_e2
        <= (long_leg if angle_orientation == 1 else short_leg)
        - thickness
        - 0.5 * hole_diameter
    ), (
        "Edge distance e_2 must keep the bolt hole inside the connected vertical leg outstand "
        "(e_2 <= h_v - t_t - 0.5 d_0)."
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
            "Back-to-back unequal leg angles with vertical back-to-back legs h_v, "
            "horizontal outstand legs b_h, gap s_t, r_root = r_1, and r_toe = r_2."
        ),
        alt=(
            "Schematic pair of unequal leg angles arranged back-to-back with vertical "
            "legs h_v, horizontal legs b_h, thickness t_t, gap s_t, root radius r_root, "
            "and toe radius r_toe."
        ),
    )

    text(
        id="scope",
        content=(
            "- Concentric bolted pairs deduct one bolt line per vertical leg (A_{net} = A_{sec} - 2 d_{0} t_{t}); welded no-hole pairs govern by gross N_{pl,Rd} (Cl. 6.2.3(2)(a)).\n"
            "- Eccentric single-side pairs apply Cl. 3.10.3(2) with γ_{M2,conn} = 1.25 and Table 3.8 β_{2}/β_{3}, reducing short-leg pairs to equivalent equal-leg A_{net,eff}.\n"
            "- Axial tension capacity is independent of gusset gap s_{t}, excludes weld capacity, and reduces to back-to-back equal angles when h_{t} = b_{t}."
        ),
    )

    na_factors = national_annex_factors(national_annex=national_annex)
    profile = section_properties(
        long_leg=long_leg,
        short_leg=short_leg,
        thickness=thickness,
        root_radius=root_radius,
        toe_radius=toe_radius,
        angle_spacing=angle_spacing,
        angle_orientation=angle_orientation,
    )
    material = select_yield_strength(
        thickness=thickness,
        steel_grade=steel_grade,
        en10025_part=en10025_part,
    )

    with document_section(
        id="net-area-and-beta",
        title="Net section area and Cl. 3.10.3 connection factors",
    ):
        net_area: Annotated[
            float,
            symbol(
                id="A_net",
                glyph="A_{net}",
                description="Combined net area of the angle pair (gross A_sec when welded, else A_sec - 2 d_0 t_t)",
                unit="mm^2",
            ),
        ] = (
            profile["area"]
            if connection_mode == 3
            else profile["area"] - 2.0 * hole_diameter * thickness
        )

        effective_net_area: Annotated[
            float,
            symbol(
                id="A_net_eff",
                glyph="A_{net,eff}",
                description="Effective net area for Cl. 3.10.3(2) (equivalent equal-leg pair when short legs connected eccentrically)",
                unit="mm^2",
            ),
        ] = (
            net_area
            if (connection_mode != 2 or angle_orientation == 1)
            else net_area - 2.0 * (long_leg - short_leg) * thickness
        )

        pitch_to_hole_ratio: Annotated[
            float,
            symbol(
                id="r_p1",
                glyph="p_{1}/d_{0}",
                description="Bolt pitch-to-hole-diameter ratio",
                unit="",
            ),
        ] = bolt_pitch_p1 / hole_diameter

        beta_2: Annotated[
            float,
            symbol(
                id="beta_2",
                glyph="β_{2}",
                description="Reduction factor for 2 bolts in one line per angle (EN 1993-1-8 Table 3.8)",
                unit="",
            ),
        ] = (
            0.4
            if pitch_to_hole_ratio <= 2.5
            else 0.7
            if pitch_to_hole_ratio >= 5.0
            else 0.4 + 0.3 * (pitch_to_hole_ratio - 2.5) / 2.5
        )

        beta_3: Annotated[
            float,
            symbol(
                id="beta_3",
                glyph="β_{3}",
                description="Reduction factor for 3 or more bolts in one line per angle (EN 1993-1-8 Table 3.8)",
                unit="",
            ),
        ] = (
            0.5
            if pitch_to_hole_ratio <= 2.5
            else 0.7
            if pitch_to_hole_ratio >= 5.0
            else 0.5 + 0.2 * (pitch_to_hole_ratio - 2.5) / 2.5
        )

        net_section_factor: Annotated[
            float,
            symbol(
                id="beta_gov",
                glyph="β_{gov}",
                description="Active Table 3.8 factor (0 when concentric or 1-bolt Eq. 3.11)",
                unit="",
            ),
        ] = (
            0.0
            if (connection_mode != 2 or bolt_count == 1)
            else beta_2
            if bolt_count == 2
            else beta_3
        )

    gross_tension = tension_resistance(
        gross_area=profile["area"],
        net_area=net_area,
        yield_strength=material["yield_strength"],
        ultimate_strength=material["ultimate_strength"],
        gamma_m0=na_factors["gamma_m0"],
        gamma_m2=na_factors["gamma_m2"],
    )

    with document_section(
        id="connection-resistance",
        title="Connection ultimate and governing tension resistance",
    ):
        connection_ultimate_resistance: Annotated[
            float,
            symbol(
                id="N_u_conn_Rd",
                glyph="N_{u,conn,Rd}",
                description="Connection net-section ultimate resistance (Cl. 6.2.3(2)(b) bolted concentric; Cl. 3.10.3 Eqs. 3.11–3.13 eccentric)",
                unit="kN",
                comment="Applies to bolted modes with holes (γ_M2,conn in eccentric mode); welded no-hole mode governs by N_pl,Rd",
            ),
        ] = (
            gross_tension["ultimate_tension_resistance"]
            if connection_mode != 2
            else 4.0
            * (edge_distance_e2 - 0.5 * hole_diameter)
            * thickness
            * material["ultimate_strength"]
            / (na_factors["gamma_m2_connections"] * 1000.0)
            if bolt_count == 1
            else beta_2
            * effective_net_area
            * material["ultimate_strength"]
            / (na_factors["gamma_m2_connections"] * 1000.0)
            if bolt_count == 2
            else beta_3
            * effective_net_area
            * material["ultimate_strength"]
            / (na_factors["gamma_m2_connections"] * 1000.0)
        )

        governing_tension_resistance: Annotated[
            float,
            symbol(
                id="N_t_pair_Rd",
                glyph="N_{t,pair,Rd}",
                description="Governing design axial tension resistance (N_pl,Rd when welded without holes; else min(N_pl,Rd, N_u,Rd, N_u,conn,Rd))",
                unit="kN",
            ),
        ] = (
            gross_tension["plastic_tension_resistance"]
            if connection_mode == 3
            else min(gross_tension["tension_resistance"], connection_ultimate_resistance)
        )

    return {
        "area": profile["area"],
        "vertical_leg": profile["vertical_leg"],
        "horizontal_leg": profile["horizontal_leg"],
        "net_area": net_area,
        "effective_net_area": effective_net_area,
        "yield_strength": material["yield_strength"],
        "ultimate_strength": material["ultimate_strength"],
        "plastic_tension_resistance": gross_tension["plastic_tension_resistance"],
        "ultimate_tension_resistance": gross_tension["ultimate_tension_resistance"],
        "gross_tension_resistance": gross_tension["tension_resistance"],
        "beta_2": beta_2,
        "beta_3": beta_3,
        "net_section_factor": net_section_factor,
        "connection_ultimate_resistance": connection_ultimate_resistance,
        "tension_resistance": governing_tension_resistance,
    }
