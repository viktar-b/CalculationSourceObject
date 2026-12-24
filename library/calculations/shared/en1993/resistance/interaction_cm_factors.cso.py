"""Equivalent uniform moment factor C_m per BS EN 1993-1-1 Annex B Table B.3."""

from typing import Annotated

from cso_python import (
    CalculationResults,
    calculation,
    document_section,
    section,
    symbol,
    text,
)

from .interaction_types import (
    CmDiagramType,
    CmEndMomentRatio,
    CmMomentRatio,
    CmMomentRegime,
)


@calculation(
    id="en1993-interaction-cm-factors",
    title="EN 1993-1-1 Annex B Table B.3 equivalent uniform moment factor C_m",
    metadata={
        "standard": "BS EN 1993-1-1:2005/AC:2009 Annex B Table B.3",
        "keyOutputs": ["equivalent_moment_factor"],
    },
)
@section(
    id="interaction-cm-factors",
    title="Equivalent uniform moment factor C_m (C_my, C_mz, C_mLT)",
    root=True,
)
def calculate(
    diagram_type: CmDiagramType = 1,
    moment_regime: CmMomentRegime = 1,
    moment_ratio: CmMomentRatio = 0.0,
    end_moment_ratio_psi: CmEndMomentRatio = 0.0,
) -> CalculationResults:
    text(
        id="scope",
        content=(
            "- Evaluates BS EN 1993-1-1:2005/AC:2009 Annex B Table B.3 C_{m} (C_{my}, C_{mz}, or C_{mLT}) for non-sway members between bracing points (sway modes take C_{m} = 0.9).\n"
            "- For linear end moments (type 1), r_{M} = ψ in [-1, 1]; r_{Cm} and ψ_{Cm} are unused.\n"
            "- For transverse loads (types 2–3), r_{M} = α_{h} = M_{h}/M_{s} (span governs) or α_{s} = M_{s}/M_{h} (end governs), and ψ_{Cm} selects 0 <= ψ <= 1 vs -1 <= ψ < 0 sub-rows."
        ),
    )

    with document_section(
        id="table-b3-branches",
        title="Table B.3 branch evaluations",
    ):
        linear_cm: Annotated[
            float,
            symbol(
                id="C_m_lin",
                glyph="C_{m,lin}",
                description="Linear end-moment factor max(0.4, 0.6 + 0.4 ψ) (Table B.3 row 1)",
                unit="",
            ),
        ] = max(0.4, 0.6 + 0.4 * moment_ratio)

        udl_end_governing_cm: Annotated[
            float,
            symbol(
                id="C_m_u_s",
                glyph="C_{m,u,s}",
                description="Uniform-load factor when end moment governs (Table B.3 row 2, ratio α_s = M_s / M_h and ψ)",
                unit="",
            ),
        ] = (
            max(0.4, 0.2 + 0.8 * moment_ratio)
            if moment_ratio >= 0.0
            else max(0.4, 0.1 - 0.8 * moment_ratio)
            if end_moment_ratio_psi >= 0.0
            else max(0.4, 0.1 * (1.0 - end_moment_ratio_psi) - 0.8 * moment_ratio)
        )

        udl_span_governing_cm: Annotated[
            float,
            symbol(
                id="C_m_u_h",
                glyph="C_{m,u,h}",
                description="Uniform-load factor when span moment governs (Table B.3 row 3, ratio α_h = M_h / M_s and ψ)",
                unit="",
            ),
        ] = (
            0.95 + 0.05 * moment_ratio
            if (moment_ratio >= 0.0 or end_moment_ratio_psi >= 0.0)
            else 0.95 + 0.05 * moment_ratio * (1.0 + 2.0 * end_moment_ratio_psi)
        )

        udl_cm: Annotated[
            float,
            symbol(
                id="C_m_u",
                glyph="C_{m,u}",
                description="Selected uniform-load equivalent uniform moment factor",
                unit="",
            ),
        ] = udl_span_governing_cm if moment_regime == 1 else udl_end_governing_cm

        point_end_governing_cm: Annotated[
            float,
            symbol(
                id="C_m_p_s",
                glyph="C_{m,p,s}",
                description="Concentrated-load factor when end moment governs (Table B.3 row 2, ratio α_s = M_s / M_h and ψ)",
                unit="",
            ),
        ] = (
            max(0.4, 0.2 + 0.8 * moment_ratio)
            if moment_ratio >= 0.0
            else max(0.4, -0.8 * moment_ratio)
            if end_moment_ratio_psi >= 0.0
            else max(0.4, 0.2 * (-end_moment_ratio_psi) - 0.8 * moment_ratio)
        )

        point_span_governing_cm: Annotated[
            float,
            symbol(
                id="C_m_p_h",
                glyph="C_{m,p,h}",
                description="Concentrated-load factor when span moment governs (Table B.3 row 3, ratio α_h = M_h / M_s and ψ)",
                unit="",
            ),
        ] = (
            0.90 + 0.10 * moment_ratio
            if (moment_ratio >= 0.0 or end_moment_ratio_psi >= 0.0)
            else 0.90 + 0.10 * moment_ratio * (1.0 + 2.0 * end_moment_ratio_psi)
        )

        point_load_cm: Annotated[
            float,
            symbol(
                id="C_m_p",
                glyph="C_{m,p}",
                description="Selected concentrated-load equivalent uniform moment factor",
                unit="",
            ),
        ] = (
            point_span_governing_cm
            if moment_regime == 1
            else point_end_governing_cm
        )

    with document_section(
        id="governing-cm",
        title="Governing equivalent uniform moment factor",
    ):
        equivalent_moment_factor: Annotated[
            float,
            symbol(
                id="C_m",
                glyph="C_{m}",
                description="Equivalent uniform moment factor C_m in [0.4, 1.0] (Annex B Table B.3)",
                unit="",
            ),
        ] = (
            linear_cm
            if diagram_type == 1
            else udl_cm
            if diagram_type == 2
            else point_load_cm
        )

    return {
        "equivalent_moment_factor": equivalent_moment_factor,
    }
