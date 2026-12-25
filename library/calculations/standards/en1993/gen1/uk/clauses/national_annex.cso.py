"""UK National Annex to BS EN 1993 partial safety factors and LTB parameters."""

from cso_python import CalculationResults, calculation, section, text

from .ndp import (
    UK_BETA_LT_ROLLED,
    UK_BETA_LT_WELDED,
    UK_ETA_SHEAR,
    UK_GAMMA_M0,
    UK_GAMMA_M1,
    UK_GAMMA_M1_SHELL,
    UK_GAMMA_M2,
    UK_GAMMA_M2_CONN,
    UK_GAMMA_M3,
    UK_GAMMA_M3_SER,
    UK_LAMBDA_LT_0_ROLLED,
    UK_LAMBDA_LT_0_WELDED,
)


@calculation(
    id="uk-en1993-national-annex",
    title="UK NA to BS EN 1993: National Annex parameters",
    metadata={
        "standard": "NA to BS EN 1993-1-1 Cl. NA.2.15 & NA.2.17 / BS EN 1993-1-5 NA.2.4 / BS EN 1993-1-6 / BS EN 1993-1-8 Table NA.1",
        "keyOutputs": ["gamma_m0", "gamma_m1", "gamma_m2", "eta_shear"],
    },
)
@section(id="uk-national-annex", title="UK National Annex parameters", root=True)
def calculate() -> CalculationResults:
    text(
        id="scope",
        content=(
            "Nationally Determined Parameters from the UK National Annexes to BS EN 1993 for buildings.\n\n"
            "- Cross-section tension fracture uses γ_{M2,UK} = 1.1 (NA.2.15), distinct from EN 1993-1-8 connections γ_{M2,conn,UK} = 1.25 (Table NA.1).\n"
            "- NA to BS EN 1993-1-5 Cl. NA.2.4 fixes η_{v,UK} = 1.0 for all structural steel grades.\n"
            "- NA.2.17(a) assigns λ̄_{LT,0,r,UK} = 0.4 and β_{LT,r,UK} = 0.75 to rolled and hollow sections; NA.2.17(b) assigns λ̄_{LT,0,w,UK} = 0.2 and β_{LT,w,UK} = 1.0 to welded sections (falling back to Cl. 6.3.2.2 for h_{t}/b_{t} > 3.1)."
        ),
    )

    return {
        "gamma_m0": UK_GAMMA_M0,
        "gamma_m1": UK_GAMMA_M1,
        "gamma_m2": UK_GAMMA_M2,
        "eta_shear": UK_ETA_SHEAR,
        "lambda_lt_0_rolled": UK_LAMBDA_LT_0_ROLLED,
        "beta_lt_rolled": UK_BETA_LT_ROLLED,
        "lambda_lt_0_welded": UK_LAMBDA_LT_0_WELDED,
        "beta_lt_welded": UK_BETA_LT_WELDED,
        "gamma_m1_shell": UK_GAMMA_M1_SHELL,
        "gamma_m2_connections": UK_GAMMA_M2_CONN,
        "gamma_m3": UK_GAMMA_M3,
        "gamma_m3_ser": UK_GAMMA_M3_SER,
    }
