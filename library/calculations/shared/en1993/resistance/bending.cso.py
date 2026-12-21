"""Profile-agnostic cross-section bending resistance per BS EN 1993-1-1 Cl. 6.2.5 and Cl. 6.2.8."""

from typing import Annotated, Literal

from cso_python import CalculationResults, bounds, calculation, section, symbol, text

from shared.en1993.buckling.ltb_types import ShearReductionFactor


@calculation(
    id="en1993-bending-resistance",
    title="EN 1993-1-1 cross-section bending resistance",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.2.5 & Cl. 6.2.8",
        "keyOutputs": [
            "governing_section_modulus",
            "unreduced_bending_resistance",
            "reduced_section_modulus",
            "bending_resistance",
        ],
    },
)
@section(
    id="bending-resistance",
    title="Cross-section bending resistance",
    root=True,
)
def calculate(
    section_class: Annotated[
        Literal[1, 2, 3, 4],
        symbol(
            glyph='C_{"sec"}',
            description="Cross-section class in bending (Table 5.2)",
            unit="",
            labels={
                1: "Class 1 (plastic)",
                2: "Class 2 (compact)",
                3: "Class 3 (elastic)",
                4: "Class 4 (slender / effective)",
            },
        ),
    ] = 1,
    plastic_modulus: Annotated[
        float,
        symbol(
            glyph="W_{pl}",
            description="Plastic section modulus about the bending axis",
            unit="mm^3",
        ),
        bounds(gt=0),
    ] = 1600000.0,
    elastic_modulus: Annotated[
        float,
        symbol(
            glyph="W_{el}",
            description="Elastic section modulus about the bending axis",
            unit="mm^3",
        ),
        bounds(gt=0),
    ] = 1400000.0,
    effective_modulus: Annotated[
        float,
        symbol(
            glyph="W_{eff}",
            description="Effective section modulus for Class 4 (equals W_el for Class 1–3)",
            unit="mm^3",
        ),
        bounds(gt=0),
    ] = 1400000.0,
    yield_strength: Annotated[
        float,
        symbol(glyph="f_{y}", description="Nominal yield strength", unit="N/mm^2"),
        bounds(gt=0),
    ] = 355.0,
    gamma_m0: Annotated[
        float,
        symbol(
            glyph='γ_{"M0"}',
            description="Partial factor for cross-section resistance (use γ_M1,sh for Class 4 CHS)",
            unit="",
        ),
        bounds(gt=0),
    ] = 1.0,
    rho_v: ShearReductionFactor = 0.0,
    web_section_modulus: Annotated[
        float,
        symbol(
            glyph="W_{w}",
            description="Shear-resisting web modulus for Cl. 6.2.8 web-only reduction (0.0 reduces full section)",
            unit="mm^3",
        ),
        bounds(ge=0.0),
    ] = 0.0,
) -> CalculationResults:
    assert plastic_modulus >= elastic_modulus, (
        "Plastic section modulus W_pl must be at least elastic section modulus W_el"
    )
    assert effective_modulus <= elastic_modulus, (
        "Effective section modulus W_eff must not exceed elastic section modulus W_el"
    )
    assert (
        (section_class <= 2 and web_section_modulus <= plastic_modulus)
        or (section_class == 3 and web_section_modulus <= elastic_modulus)
        or (section_class == 4 and web_section_modulus <= effective_modulus)
    ), "Web section modulus W_w must not exceed the governing section modulus for the selected class"

    text(
        id="scope",
        content=(
            "- Uniaxial bending in the absence of axial force; fastener hole deductions per Cl. 6.2.5(4) are excluded.\n"
            "- High-shear reduction (ρ_{V} > 0, Cl. 6.2.8) reduces only W_{w} when supplied (e.g. A_{w}^2 / (4 t_{w}) "
            "for equal-flange Class 1–2 I-section webs per Eq. 6.30), or applies (1 - ρ_{V}) conservatively to the full "
            "section when W_{w} = 0."
        ),
    )

    governing_section_modulus: Annotated[
        float,
        symbol(
            id="W_gov",
            glyph="W_{gov}",
            description="Governing section modulus for cross-section bending (Cl. 6.2.5, eqs. 6.13–6.15)",
            unit="mm^3",
            conditional="table",
        ),
    ] = (
        plastic_modulus
        if section_class <= 2
        else elastic_modulus
        if section_class == 3
        else effective_modulus
    )

    unreduced_bending_resistance: Annotated[
        float,
        symbol(
            id="M_c_0_Rd",
            glyph='M_{"c,0,Rd"}',
            description="Unreduced design bending resistance without shear interaction",
            unit="kNm",
            comment="Factor 10^6 converts Nmm to kNm",
        ),
    ] = governing_section_modulus * yield_strength / (gamma_m0 * 1.0e6)

    reduced_section_modulus: Annotated[
        float,
        symbol(
            id="W_V",
            glyph="W_{V}",
            description="Shear-reduced effective bending modulus (Cl. 6.2.8)",
            unit="mm^3",
            conditional="table",
        ),
    ] = (
        governing_section_modulus
        if rho_v == 0.0
        else governing_section_modulus - rho_v * web_section_modulus
        if web_section_modulus > 0.0
        else (1.0 - rho_v) * governing_section_modulus
    )

    bending_resistance: Annotated[
        float,
        symbol(
            id="M_c_Rd",
            glyph='M_{"c,Rd"}',
            description="Design cross-section bending resistance (Cl. 6.2.5 / Cl. 6.2.8)",
            unit="kNm",
        ),
    ] = reduced_section_modulus * yield_strength / (gamma_m0 * 1.0e6)

    return {
        "governing_section_modulus": governing_section_modulus,
        "unreduced_bending_resistance": unreduced_bending_resistance,
        "reduced_section_modulus": reduced_section_modulus,
        "bending_resistance": bending_resistance,
    }
