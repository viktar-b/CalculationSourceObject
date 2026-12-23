"""EN 1993 National Annex partial safety factors and lateral-torsional buckling parameters."""

from typing import Annotated, Final

from cso_python import CalculationResults, calculation, section, symbol, text

from .annexes import NationalAnnex


@calculation(
    id="en1993-national-annex",
    title="EN 1993 National Annex parameters",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.1 & 6.3.2.3 / BS EN 1993-1-6 Cl. 8.5.2 / BS EN 1993-1-8 Table 2.1 / UK NA",
        "keyOutputs": ["gamma_m2"],
    },
)
@section(id="national-annex", title="National Annex parameters", root=True)
def calculate(
    national_annex: NationalAnnex = 1,
) -> CalculationResults:
    text(
        id="scope",
        content=(
            "Nationally Determined Parameters for structural steel buildings.\n\n"
            "- γ_{M2} governs EN 1993-1-1 cross-section tension fracture (1.1 UK NA, 1.25 CEN); "
            "γ_{M2,conn} governs EN 1993-1-8 bolts, welds, and bearing (1.25 in both).\n"
            "- λ̄_{LT,0} = 0.4 and β_{LT} = 0.75 apply to rolled and hollow sections under UK NA.2.17(a) "
            "(rolled/equivalent welded under CEN Cl. 6.3.2.3); UK NA.2.17(b) uses λ̄_{LT,0} = 0.2 and "
            "β_{LT} = 1.0 for welded sections (including equivalent welded sections, falling back to "
            "Cl. 6.3.2.2 for h_{t}/b_{t} > 3.1)."
        ),
    )

    gamma_m0: Final[Annotated[
        float,
        symbol(
            id="gamma_M0",
            glyph='γ_{"M0"}',
            description="Partial factor for resistance of cross-sections",
            unit="",
            comment="EN 1993-1-1 Cl. 6.1(1) / UK NA.2.15",
        ),
    ]] = 1.0

    gamma_m1: Final[Annotated[
        float,
        symbol(
            id="gamma_M1",
            glyph='γ_{"M1"}',
            description="Partial factor for resistance of members to instability",
            unit="",
            comment="EN 1993-1-1 Cl. 6.1(1) / UK NA.2.15",
        ),
    ]] = 1.0

    gamma_m2: Annotated[
        float,
        symbol(
            id="gamma_M2",
            glyph='γ_{"M2"}',
            description="Partial factor for resistance of cross-sections in tension to fracture",
            unit="",
            comment="EN 1993-1-1 Cl. 6.1(1) / UK NA.2.15",
        ),
    ] = 1.1 if national_annex == 1 else 1.25

    lambda_lt_0: Final[Annotated[
        float,
        symbol(
            id="lambda_LT_0",
            glyph='bar(lambda)_{"LT,0"}',
            description="Plateau length for lateral-torsional buckling of rolled or equivalent welded sections",
            unit="",
            comment="EN 1993-1-1 Cl. 6.3.2.3(1) / UK NA.2.17",
        ),
    ]] = 0.4

    beta_lt: Final[Annotated[
        float,
        symbol(
            id="beta_LT",
            glyph='β_{"LT"}',
            description="Correction factor for lateral-torsional buckling of rolled or equivalent welded sections",
            unit="",
            comment="EN 1993-1-1 Cl. 6.3.2.3(1) / UK NA.2.17",
        ),
    ]] = 0.75

    gamma_m1_shell: Final[Annotated[
        float,
        symbol(
            id="gamma_M1_sh",
            glyph='γ_{"M1,sh"}',
            description="Partial factor for resistance of shells to buckling (Class 4 CHS)",
            unit="",
            comment="EN 1993-1-6 Cl. 8.5.2(2) minimum recommended",
        ),
    ]] = 1.1

    gamma_m2_connections: Final[Annotated[
        float,
        symbol(
            id="gamma_M2_conn",
            glyph='γ_{"M2,conn"}',
            description="Partial factor for resistance of bolts, welds, and plates in bearing",
            unit="",
            comment="EN 1993-1-8 Table 2.1 / UK NA Table NA.1",
        ),
    ]] = 1.25

    gamma_m3: Final[Annotated[
        float,
        symbol(
            id="gamma_M3",
            glyph='γ_{"M3"}',
            description="Partial factor for slip resistance of preloaded bolts at ULS (Category C)",
            unit="",
            comment="EN 1993-1-8 Table 2.1 / UK NA Table NA.1",
        ),
    ]] = 1.25

    gamma_m3_ser: Final[Annotated[
        float,
        symbol(
            id="gamma_M3_ser",
            glyph='γ_{"M3,ser"}',
            description="Partial factor for slip resistance of preloaded bolts at SLS (Category B)",
            unit="",
            comment="EN 1993-1-8 Table 2.1 / UK NA Table NA.1",
        ),
    ]] = 1.1

    return {
        "gamma_m0": gamma_m0,
        "gamma_m1": gamma_m1,
        "gamma_m2": gamma_m2,
        "lambda_lt_0": lambda_lt_0,
        "beta_lt": beta_lt,
        "gamma_m1_shell": gamma_m1_shell,
        "gamma_m2_connections": gamma_m2_connections,
        "gamma_m3": gamma_m3,
        "gamma_m3_ser": gamma_m3_ser,
    }
