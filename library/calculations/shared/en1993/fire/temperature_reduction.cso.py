"""EN 1993-1-2 elevated-temperature mechanical reduction factors for carbon steel."""

from typing import Annotated

from cso_python import CalculationResults, bounds, calculation, section, symbol, text


@calculation(
    id="en1993-fire-temperature-reduction",
    title="EN 1993-1-2 elevated-temperature carbon steel reduction factors",
    metadata={
        "standard": "BS EN 1993-1-2:2005 Table 3.1 & Annex E Table E.1",
        "keyOutputs": [
            "yield_reduction_factor",
            "proof_reduction_factor",
            "proportional_reduction_factor",
            "modulus_reduction_factor",
        ],
    },
)
@section(
    id="fire-temperature-reduction",
    title="Elevated-temperature steel reduction factors",
    root=True,
)
def calculate(
    steel_temperature: Annotated[
        float,
        symbol(
            glyph="θ_{a}",
            description="Uniform steel temperature",
            unit="°C",
        ),
        bounds(ge=20.0, le=1200.0, reason="EN 1993-1-2 Table 3.1"),
    ] = 550.0,
) -> CalculationResults:
    text(
        id="scope",
        content=(
            "- Applies to structural carbon steel: Class 1 to 3 sections use effective yield factor k_{y,θ}; "
            "Class 4 sections use 0.2% proof-stress factor k_{p0.2,θ} from Annex E.\n"
            "- Intermediate temperatures are linearly interpolated between tabulated 100 °C breakpoints per Cl. 3.2.1(4).\n"
            "- Excludes stainless steels (Annex C) and strain-hardening allowances below 400 °C (Annex A)."
        ),
    )

    yield_reduction_factor: Annotated[
        float,
        symbol(
            id="k_y_theta",
            glyph="k_{y,θ}",
            description="Effective yield strength reduction factor f_{y,θ} / f_y",
            unit="",
            comment="EN 1993-1-2 Table 3.1",
        ),
    ] = (
        1.0
        if steel_temperature <= 400.0
        else 1.0 - 0.22 * (steel_temperature - 400.0) / 100.0
        if steel_temperature <= 500.0
        else 0.78 - 0.31 * (steel_temperature - 500.0) / 100.0
        if steel_temperature <= 600.0
        else 0.47 - 0.24 * (steel_temperature - 600.0) / 100.0
        if steel_temperature <= 700.0
        else 0.23 - 0.12 * (steel_temperature - 700.0) / 100.0
        if steel_temperature <= 800.0
        else 0.11 - 0.05 * (steel_temperature - 800.0) / 100.0
        if steel_temperature <= 900.0
        else 0.06 - 0.02 * (steel_temperature - 900.0) / 100.0
        if steel_temperature <= 1000.0
        else 0.04 - 0.02 * (steel_temperature - 1000.0) / 100.0
        if steel_temperature <= 1100.0
        else 0.02 - 0.02 * (steel_temperature - 1100.0) / 100.0
    )

    proof_reduction_factor: Annotated[
        float,
        symbol(
            id="k_p02_theta",
            glyph='k_{"p0.2",θ}',
            description="Design 0.2% proof-stress reduction factor f_{p0.2,θ} / f_y for Class 4 sections",
            unit="",
            comment="EN 1993-1-2 Annex E Table E.1",
        ),
    ] = (
        1.0
        if steel_temperature <= 100.0
        else 1.0 - 0.11 * (steel_temperature - 100.0) / 100.0
        if steel_temperature <= 200.0
        else 0.89 - 0.11 * (steel_temperature - 200.0) / 100.0
        if steel_temperature <= 300.0
        else 0.78 - 0.13 * (steel_temperature - 300.0) / 100.0
        if steel_temperature <= 400.0
        else 0.65 - 0.12 * (steel_temperature - 400.0) / 100.0
        if steel_temperature <= 500.0
        else 0.53 - 0.23 * (steel_temperature - 500.0) / 100.0
        if steel_temperature <= 600.0
        else 0.3 - 0.17 * (steel_temperature - 600.0) / 100.0
        if steel_temperature <= 700.0
        else 0.13 - 0.06 * (steel_temperature - 700.0) / 100.0
        if steel_temperature <= 800.0
        else 0.07 - 0.02 * (steel_temperature - 800.0) / 100.0
        if steel_temperature <= 900.0
        else 0.05 - 0.02 * (steel_temperature - 900.0) / 100.0
        if steel_temperature <= 1000.0
        else 0.03 - 0.01 * (steel_temperature - 1000.0) / 100.0
        if steel_temperature <= 1100.0
        else 0.02 - 0.02 * (steel_temperature - 1100.0) / 100.0
    )

    proportional_reduction_factor: Annotated[
        float,
        symbol(
            id="k_p_theta",
            glyph="k_{p,θ}",
            description="Proportional limit reduction factor f_{p,θ} / f_y",
            unit="",
            comment="EN 1993-1-2 Table 3.1",
        ),
    ] = (
        1.0
        if steel_temperature <= 100.0
        else 1.0 - 0.193 * (steel_temperature - 100.0) / 100.0
        if steel_temperature <= 200.0
        else 0.807 - 0.194 * (steel_temperature - 200.0) / 100.0
        if steel_temperature <= 300.0
        else 0.613 - 0.193 * (steel_temperature - 300.0) / 100.0
        if steel_temperature <= 400.0
        else 0.42 - 0.06 * (steel_temperature - 400.0) / 100.0
        if steel_temperature <= 500.0
        else 0.36 - 0.18 * (steel_temperature - 500.0) / 100.0
        if steel_temperature <= 600.0
        else 0.18 - 0.105 * (steel_temperature - 600.0) / 100.0
        if steel_temperature <= 700.0
        else 0.075 - 0.025 * (steel_temperature - 700.0) / 100.0
        if steel_temperature <= 800.0
        else 0.05 - 0.0125 * (steel_temperature - 800.0) / 100.0
        if steel_temperature <= 900.0
        else 0.0375 - 0.0125 * (steel_temperature - 900.0) / 100.0
        if steel_temperature <= 1000.0
        else 0.025 - 0.0125 * (steel_temperature - 1000.0) / 100.0
        if steel_temperature <= 1100.0
        else 0.0125 - 0.0125 * (steel_temperature - 1100.0) / 100.0
    )

    modulus_reduction_factor: Annotated[
        float,
        symbol(
            id="k_E_theta",
            glyph="k_{E,θ}",
            description="Linear elastic modulus reduction factor E_{a,θ} / E_a",
            unit="",
            comment="EN 1993-1-2 Table 3.1",
        ),
    ] = (
        1.0
        if steel_temperature <= 100.0
        else 1.0 - 0.1 * (steel_temperature - 100.0) / 100.0
        if steel_temperature <= 200.0
        else 0.9 - 0.1 * (steel_temperature - 200.0) / 100.0
        if steel_temperature <= 300.0
        else 0.8 - 0.1 * (steel_temperature - 300.0) / 100.0
        if steel_temperature <= 400.0
        else 0.7 - 0.1 * (steel_temperature - 400.0) / 100.0
        if steel_temperature <= 500.0
        else 0.6 - 0.29 * (steel_temperature - 500.0) / 100.0
        if steel_temperature <= 600.0
        else 0.31 - 0.18 * (steel_temperature - 600.0) / 100.0
        if steel_temperature <= 700.0
        else 0.13 - 0.04 * (steel_temperature - 700.0) / 100.0
        if steel_temperature <= 800.0
        else 0.09 - 0.0225 * (steel_temperature - 800.0) / 100.0
        if steel_temperature <= 900.0
        else 0.0675 - 0.0225 * (steel_temperature - 900.0) / 100.0
        if steel_temperature <= 1000.0
        else 0.045 - 0.0225 * (steel_temperature - 1000.0) / 100.0
        if steel_temperature <= 1100.0
        else 0.0225 - 0.0225 * (steel_temperature - 1100.0) / 100.0
    )

    return {
        "yield_reduction_factor": yield_reduction_factor,
        "proof_reduction_factor": proof_reduction_factor,
        "proportional_reduction_factor": proportional_reduction_factor,
        "modulus_reduction_factor": modulus_reduction_factor,
    }
