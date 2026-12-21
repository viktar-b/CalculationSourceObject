"""Single-leg bolted tension resistance for a hot-rolled unequal leg angle (EN 1993-1-1 Cl. 6.2.3 & EN 1993-1-8 Cl. 3.10.3)."""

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
from _cso_bindings.shared.en1993.national_annex import (
    calculate as national_annex_factors,
)
from _cso_bindings.shared.en1993.resistance.tension import (
    calculate as tension_resistance,
)
from _cso_bindings.steel.en1993.unequal_angle.properties import (
    calculate as section_properties,
)
from shared.en1993.annexes import NationalAnnex
from shared.en1993.material.grades import En10025Part, SteelGrade

from .inputs import (
    BoltCount,
    BoltPitchP1,
    ConnectedLeg,
    EdgeDistanceE2,
    HoleDiameter,
    LegThickness,
    LongLegLength,
    RootRadius,
    ShortLegLength,
    ToeRadius,
)


@calculation(
    id="en1993-unequal-leg-angle-tension",
    title="EN 1993: Unequal leg angle single-leg tension resistance",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.2.3 / BS EN 1993-1-8 Cl. 3.10.3 / Table 3.8",
        "keyOutputs": [
            "area",
            "effective_net_area",
            "yield_strength",
            "ultimate_strength",
            "plastic_tension_resistance",
            "net_section_factor",
            "single_leg_ultimate_resistance",
            "tension_resistance",
        ],
    },
)
@section(id="single-leg-tension", title="Single-leg bolted tension resistance", root=True)
def calculate(
    long_leg: LongLegLength = 150.0,
    short_leg: ShortLegLength = 90.0,
    thickness: LegThickness = 12.0,
    root_radius: RootRadius = 12.0,
    toe_radius: ToeRadius = 6.0,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
    national_annex: NationalAnnex = 1,
    connected_leg: ConnectedLeg = 1,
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
        hole_diameter < (long_leg if connected_leg == 1 else short_leg) - thickness
    ), (
        "Bolt hole diameter must fit inside the connected leg outstand "
        "(d_0 < h_t - t_t for long leg, or d_0 < b_t - t_t for short leg)."
    )
    assert edge_distance_e2 > 0.5 * hole_diameter, (
        "Edge distance e_2 must exceed half the bolt hole diameter (e_2 > 0.5 d_0)."
    )
    assert (
        edge_distance_e2
        <= (long_leg if connected_leg == 1 else short_leg)
        - thickness
        - 0.5 * hole_diameter
    ), (
        "Edge distance e_2 must keep the bolt hole inside the connected leg outstand "
        "(e_2 <= h_t - t_t - 0.5 d_0 for long leg, or e_2 <= b_t - t_t - 0.5 d_0 for short leg)."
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
            "Unequal leg angle with long leg h_t, short leg b_t, thickness t_t, "
            "r_root = r_1, and r_toe = r_2."
        ),
        alt=(
            "Schematic unequal leg angle cross-section with vertical long leg h_t, "
            "horizontal short leg b_t, thickness t_t, root radius r_root, and toe radius r_toe."
        ),
    )

    text(
        id="scope",
        content=(
            "- Single row of bolts in one connected leg per EN 1993-1-8 Cl. 3.10.3(2) using γ_{M2,conn} = 1.25 (Table 2.1).\n"
            "- When connected by the short leg, A_{net,eff} uses the equivalent equal-leg angle of leg size b_t per Cl. 3.10.3(2).\n"
            "- Reduction factors β_{2} (0.4 to 0.7) and β_{3} (0.5 to 0.7) interpolate linearly between p_{1} = 2.5 d_{0} and 5.0 d_{0} (Table 3.8).\n"
            "- Excludes bolt shear, plate bearing, block tearing (Cl. 3.10.2), and staggered double-line bolt groups."
        ),
    )

    na_factors = national_annex_factors(national_annex=national_annex)
    profile = section_properties(
        long_leg=long_leg,
        short_leg=short_leg,
        thickness=thickness,
        root_radius=root_radius,
        toe_radius=toe_radius,
    )
    material = select_yield_strength(
        thickness=thickness,
        steel_grade=steel_grade,
        en10025_part=en10025_part,
    )

    with document_section(
        id="net-area-and-beta",
        title="Net section area and single-leg reduction factors (Cl. 3.10.3)",
    ):
        net_area: Annotated[
            float,
            symbol(
                id="A_net",
                glyph="A_{net}",
                description="Gross area minus one bolt hole in a single line (A_sec - d_0 t_t)",
                unit="mm^2",
            ),
        ] = profile["area"] - hole_diameter * thickness

        effective_net_area: Annotated[
            float,
            symbol(
                id="A_net_eff",
                glyph="A_{net,eff}",
                description="Effective net area for Cl. 3.10.3(2) (equivalent equal-leg angle when short leg connected)",
                unit="mm^2",
                conditional="table",
            ),
        ] = (
            net_area
            if connected_leg == 1
            else profile["area"]
            - (long_leg - short_leg) * thickness
            - hole_diameter * thickness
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
                description="Reduction factor for 2 bolts in one line (EN 1993-1-8 Table 3.8)",
                unit="",
                conditional="table",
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
                description="Reduction factor for 3 or more bolts in one line (EN 1993-1-8 Table 3.8)",
                unit="",
                conditional="table",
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
                description="Active Table 3.8 net-section factor (0 for 1-bolt Eq. 3.11)",
                unit="",
                conditional="table",
            ),
        ] = 0.0 if bolt_count == 1 else beta_2 if bolt_count == 2 else beta_3

    gross_tension = tension_resistance(
        gross_area=profile["area"],
        net_area=net_area,
        yield_strength=material["yield_strength"],
        ultimate_strength=material["ultimate_strength"],
        gamma_m0=na_factors["gamma_m0"],
        gamma_m2=na_factors["gamma_m2"],
    )

    with document_section(
        id="single-leg-resistance",
        title="Single-leg ultimate and governing tension resistance",
    ):
        single_leg_ultimate_resistance: Annotated[
            float,
            symbol(
                id="N_u_1leg_Rd",
                glyph="N_{u,1leg,Rd}",
                description="Design single-leg eccentric net-section ultimate resistance (EN 1993-1-8 Eqs. 3.11–3.13)",
                unit="kN",
                comment="Uses γ_M2,conn from EN 1993-1-8 Table 2.1",
                conditional="table",
            ),
        ] = (
            2.0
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
                id="N_t_1leg_Rd",
                glyph="N_{t,1leg,Rd}",
                description="Governing single-leg design tension resistance min(N_pl,Rd, N_u,Rd, N_u,1leg,Rd)",
                unit="kN",
                comment="Governed by EN 1993-1-1 Cl. 6.2.3 N_t,Rd = min(N_pl,Rd, N_u,Rd) and EN 1993-1-8 Cl. 3.10.3 N_u,1leg,Rd",
            ),
        ] = min(gross_tension["tension_resistance"], single_leg_ultimate_resistance)

    return {
        "area": profile["area"],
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
        "single_leg_ultimate_resistance": single_leg_ultimate_resistance,
        "tension_resistance": governing_tension_resistance,
    }
