"""Bending and lateral-torsional buckling resistance for square hollow sections (SHS)."""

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

from _cso_bindings.shared.en1993.material.elastic_constants import (
    calculate as elastic_constants,
)
from _cso_bindings.shared.en1993.national_annex import (
    calculate as national_annex_factors,
)
from _cso_bindings.shared.en1993.resistance.bending import (
    calculate as cross_section_bending,
)
from _cso_bindings.steel.en1993.shs.effective_bending import (
    calculate as effective_bending,
)
from shared.en1993.annexes import NationalAnnex
from shared.en1993.buckling.ltb_types import ShearReductionFactor
from shared.en1993.material.grades import (
    HollowSteelDelivery,
    ManufacturingProcess,
    SteelGrade,
)

from .inputs import SectionDepth, WallThickness


@calculation(
    id="en1993-shs-bending-ltb",
    title="EN 1993: Square hollow section bending and LTB resistance",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.2.5, 6.2.8 & 6.3.2.1 / BS EN 1993-1-5",
        "keyOutputs": [
            "section_class",
            "yield_strength",
            "governing_section_modulus",
            "bending_resistance",
            "ltb_reduction_factor",
            "buckling_moment_resistance",
            "governing_bending_resistance",
        ],
    },
)
@section(
    id="bending-ltb",
    title="Bending and lateral-torsional buckling resistance",
    root=True,
)
def calculate(
    section_depth: SectionDepth = 200.0,
    wall_thickness: WallThickness = 10.0,
    manufacturing_process: ManufacturingProcess = 1,
    steel_grade: SteelGrade = 355,
    delivery_condition: HollowSteelDelivery = 1,
    national_annex: NationalAnnex = 1,
    rho_v: ShearReductionFactor = 0.0,
) -> CalculationResults:
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Square hollow section (SHS) with side h_t, wall thickness t_t, "
            "corner radii r_in and r_out, and EN 1993-1-1 centroidal axes y-y and z-z."
        ),
        alt="Schematic square hollow section of outer width and depth h_t, wall thickness t_t, inner corner radius r_in, outer corner radius r_out, and orthogonal centroidal axes y and z.",
    )
    text(
        id="scope",
        content=(
            "- Closed square hollow sections (I_{y} = I_{z}) are not susceptible to LTB (Cl. 6.3.2.1(2)), so χ_{LT} = 1.0 and M_{b,Rd} = M_{c,Rd}.\n"
            "- Applies equally to y-y and z-z bending; Cl. 6.2.8 high-shear reduction uses conservative full-section (1 - ρ_{V}).\n"
            "- Uses basic yield f_{yb} for cold-formed tubes and excludes biaxial bending and axial interaction."
        ),
    )

    constants = elastic_constants()
    annex = national_annex_factors(national_annex=national_annex)
    effective = effective_bending(
        section_depth=section_depth,
        wall_thickness=wall_thickness,
        manufacturing_process=manufacturing_process,
        steel_grade=steel_grade,
        delivery_condition=delivery_condition,
        density=constants["density"],
    )

    bending = cross_section_bending(
        section_class=effective["section_class"],
        plastic_modulus=effective["plastic_modulus_y"],
        elastic_modulus=effective["elastic_modulus_y"],
        effective_modulus=effective["effective_modulus_y"],
        yield_strength=effective["yield_strength"],
        gamma_m0=annex["gamma_m0"],
        rho_v=rho_v,
        web_section_modulus=0.0,
    )

    with document_section(
        id="ltb-insusceptibility",
        title="Lateral-torsional buckling check (Cl. 6.3.2.1(2))",
    ):
        ltb_reduction_factor: Annotated[
            float,
            symbol(
                id="chi_LT",
                glyph='χ_{"LT"}',
                description="LTB reduction factor (closed square hollow sections are not susceptible to LTB)",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.3.2.1(2)",
            ),
        ] = 1.0

        buckling_moment_resistance: Annotated[
            float,
            symbol(
                id="M_b_Rd",
                glyph='M_{"b,Rd"}',
                description="Design buckling resistance moment (equals M_c,Rd for closed SHS)",
                unit="kNm",
            ),
        ] = ltb_reduction_factor * bending["bending_resistance"]

        governing_bending_resistance: Annotated[
            float,
            symbol(
                id="M_Rd",
                glyph='M_{"Rd"}',
                description="Governing design bending resistance",
                unit="kNm",
            ),
        ] = min(bending["bending_resistance"], buckling_moment_resistance)

    return {
        "section_class": effective["section_class"],
        "yield_strength": effective["yield_strength"],
        "ultimate_strength": effective["ultimate_strength"],
        "governing_section_modulus": bending["governing_section_modulus"],
        "unreduced_bending_resistance": bending["unreduced_bending_resistance"],
        "bending_resistance": bending["bending_resistance"],
        "ltb_reduction_factor": ltb_reduction_factor,
        "buckling_moment_resistance": buckling_moment_resistance,
        "governing_bending_resistance": governing_bending_resistance,
    }
