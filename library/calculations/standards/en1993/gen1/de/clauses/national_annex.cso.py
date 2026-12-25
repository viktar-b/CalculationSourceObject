"""DIN EN 1993/NA (Germany) Nationally Determined Parameters for structural steel."""

from typing import Annotated, Final

from cso_python import CalculationResults, calculation, section, symbol, text


@calculation(
    id="de-en1993-national-annex",
    title="DIN EN 1993/NA (Germany): National Annex parameters",
    metadata={
        "standard": "DIN EN 1993-1-1/NA NDP zu 6.1(1) & 6.3.2.3(1) / DIN EN 1993-1-5/NA / DIN EN 1993-1-6/NA / DIN EN 1993-1-8/NA",
        "keyOutputs": ["gamma_m0", "gamma_m1", "gamma_m2", "eta_shear"],
    },
)
@section(id="de-national-annex", title="DIN EN 1993/NA parameters", root=True)
def calculate() -> CalculationResults:
    text(
        id="scope",
        content=(
            "Nationally Determined Parameters from the German National Annexes (DIN EN 1993/NA) for buildings.\n\n"
            "- DIN EN 1993-1-1/NA sets γ_{M1,DE} = 1.1 for member stability checks (buckling and LTB), contrasting with the CEN recommended 1.0.\n"
            "- Pass these scalar NDPs directly into pure CEN EN 1993 assemblies without duplicating German profile sheets (ADR-0019 Class 1)."
        ),
    )

    gamma_m0: Final[
        Annotated[
            float,
            symbol(
                id="gamma_M0_de",
                glyph='γ_{"M0,DE"}',
                description="DIN NA partial factor for resistance of cross-sections",
                unit="",
                comment="DIN EN 1993-1-1/NA NDP zu 6.1(1)",
            ),
        ]
    ] = 1.0

    gamma_m1: Final[
        Annotated[
            float,
            symbol(
                id="gamma_M1_de",
                glyph='γ_{"M1,DE"}',
                description="DIN NA partial factor for resistance of members to instability",
                unit="",
                comment="DIN EN 1993-1-1/NA NDP zu 6.1(1)",
            ),
        ]
    ] = 1.1

    gamma_m2: Final[
        Annotated[
            float,
            symbol(
                id="gamma_M2_de",
                glyph='γ_{"M2,DE"}',
                description="DIN NA partial factor for resistance of cross-sections in tension to fracture",
                unit="",
                comment="DIN EN 1993-1-1/NA NDP zu 6.1(1)",
            ),
        ]
    ] = 1.25

    eta_shear: Final[
        Annotated[
            float,
            symbol(
                id="eta_v_de",
                glyph='η_{v,"DE"}',
                description="DIN NA shear-buckling factor η for steel grades up to S460",
                unit="",
                comment="DIN EN 1993-1-5/NA NDP zu 5.1(2)",
            ),
        ]
    ] = 1.2

    lambda_lt_0: Final[
        Annotated[
            float,
            symbol(
                id="lambda_LT_0_de",
                glyph='bar(lambda)_{"LT,0,DE"}',
                description="DIN NA plateau slenderness for LTB of rolled or equivalent welded sections",
                unit="",
                comment="DIN EN 1993-1-1/NA NDP zu 6.3.2.3(1)",
            ),
        ]
    ] = 0.4

    beta_lt: Final[
        Annotated[
            float,
            symbol(
                id="beta_LT_de",
                glyph='β_{"LT,DE"}',
                description="DIN NA correction factor for LTB of rolled or equivalent welded sections",
                unit="",
                comment="DIN EN 1993-1-1/NA NDP zu 6.3.2.3(1)",
            ),
        ]
    ] = 0.75

    gamma_m1_shell: Final[
        Annotated[
            float,
            symbol(
                id="gamma_M1_sh_de",
                glyph='γ_{"M1,sh,DE"}',
                description="DIN NA partial factor for resistance of shells to buckling (Class 4 CHS/EHS)",
                unit="",
                comment="DIN EN 1993-1-6/NA NDP zu 8.5.2(2)",
            ),
        ]
    ] = 1.1

    gamma_m2_connections: Final[
        Annotated[
            float,
            symbol(
                id="gamma_M2_conn_de",
                glyph='γ_{"M2,conn,DE"}',
                description="DIN NA partial factor for resistance of bolts, welds, and plates in bearing",
                unit="",
                comment="DIN EN 1993-1-8/NA Tabelle 2.1",
            ),
        ]
    ] = 1.25

    gamma_m3: Final[
        Annotated[
            float,
            symbol(
                id="gamma_M3_de",
                glyph='γ_{"M3,DE"}',
                description="DIN NA partial factor for slip resistance of preloaded bolts at ULS (Category C)",
                unit="",
                comment="DIN EN 1993-1-8/NA Tabelle 2.1",
            ),
        ]
    ] = 1.25

    gamma_m3_ser: Final[
        Annotated[
            float,
            symbol(
                id="gamma_M3_ser_de",
                glyph='γ_{"M3,ser,DE"}',
                description="DIN NA partial factor for slip resistance of preloaded bolts at SLS (Category B)",
                unit="",
                comment="DIN EN 1993-1-8/NA Tabelle 2.1",
            ),
        ]
    ] = 1.1

    return {
        "gamma_m0": gamma_m0,
        "gamma_m1": gamma_m1,
        "gamma_m2": gamma_m2,
        "eta_shear": eta_shear,
        "lambda_lt_0": lambda_lt_0,
        "beta_lt": beta_lt,
        "gamma_m1_shell": gamma_m1_shell,
        "gamma_m2_connections": gamma_m2_connections,
        "gamma_m3": gamma_m3,
        "gamma_m3_ser": gamma_m3_ser,
    }
