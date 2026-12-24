"""Shared EN 1993-1-1 Cl. 6.2.9 and Cl. 6.3.3 Annex B interaction input aliases."""

from typing import Annotated, Literal, TypeAlias

from cso_python import bounds, symbol

InteractionSectionClass: TypeAlias = Annotated[
    Literal[1, 2, 3, 4],
    symbol(
        glyph='C_{"sec"}',
        description="Cross-section class (EN 1993-1-1 Table 5.2, Classes 1–4)",
        unit="",
        labels={
            1: "Class 1 (plastic)",
            2: "Class 2 (compact)",
            3: "Class 3 (elastic)",
            4: "Class 4 (slender / effective)",
        },
    ),
]

InteractionProfileFamily: TypeAlias = Annotated[
    Literal[1, 2, 3, 4],
    symbol(
        glyph='p_{"int"}',
        description="Cross-section family for EN 1993-1-1 Cl. 6.2.9.1 plastic interaction formulas",
        unit="",
        labels={
            1: "Doubly symmetric I- or H-section (Cl. 6.2.9.1(5)–(6))",
            2: "Circular hollow section — CHS (Cl. 6.2.9.1(6))",
            3: "Rectangular or square hollow section — RHS / SHS (Cl. 6.2.9.1(5)–(6))",
            4: "General / monosymmetric open section — linear (Cl. 6.2.1(7))",
        },
    ),
]

AnnexBSectionType: TypeAlias = Annotated[
    Literal[1, 2],
    symbol(
        glyph='s_{"AB"}',
        description="Section group for Annex B Table B.1 minor-axis factor k_zz (Class 1–2)",
        unit="",
        labels={
            1: "I-, H-, or open section (Table B.1 I-section k_zz)",
            2: "Hollow section — RHS, SHS, or CHS (Table B.1 RHS k_zz)",
        },
    ),
]

TorsionalSusceptibility: TypeAlias = Annotated[
    Literal[1, 2],
    symbol(
        glyph='m_{"tor"}',
        description="Member susceptibility to torsional deformations (Annex B Table B.1 vs. B.2)",
        unit="",
        labels={
            1: "Not susceptible to torsional deformations (Annex B Table B.1)",
            2: "Susceptible to torsional deformations (Annex B Table B.2)",
        },
    ),
]

DesignAxialForce: TypeAlias = Annotated[
    float,
    symbol(
        glyph="N_{Ed}",
        description="Applied design axial compression force magnitude",
        unit="kN",
    ),
    bounds(ge=0.0),
]

DesignMomentY: TypeAlias = Annotated[
    float,
    symbol(
        glyph="M_{y,Ed}",
        description="Applied design bending moment magnitude about major axis (y-y)",
        unit="kNm",
    ),
    bounds(ge=0.0),
]

DesignMomentZ: TypeAlias = Annotated[
    float,
    symbol(
        glyph="M_{z,Ed}",
        description="Applied design bending moment magnitude about minor axis (z-z)",
        unit="kNm",
    ),
    bounds(ge=0.0),
]

EquivalentMomentFactorY: TypeAlias = Annotated[
    float,
    symbol(
        glyph="C_{my}",
        description="Equivalent uniform moment factor for major-axis bending (Table B.3)",
        unit="",
    ),
    bounds(ge=0.4, le=1.0, reason="EN 1993-1-1 Annex B Table B.3"),
]

EquivalentMomentFactorZ: TypeAlias = Annotated[
    float,
    symbol(
        glyph="C_{mz}",
        description="Equivalent uniform moment factor for minor-axis bending (Table B.3)",
        unit="",
    ),
    bounds(ge=0.4, le=1.0, reason="EN 1993-1-1 Annex B Table B.3"),
]

EquivalentMomentFactorLT: TypeAlias = Annotated[
    float,
    symbol(
        glyph='C_{"mLT"}',
        description="Equivalent uniform moment factor for lateral-torsional buckling (Table B.3)",
        unit="",
    ),
    bounds(ge=0.4, le=1.0, reason="EN 1993-1-1 Annex B Table B.3"),
]

InteractionBucklingLengthY: TypeAlias = Annotated[
    float,
    symbol(
        glyph="L_{cr,y}",
        description="Flexural buckling length about major axis (y-y)",
        unit="mm",
    ),
    bounds(gt=0.0),
]

InteractionBucklingLengthZ: TypeAlias = Annotated[
    float,
    symbol(
        glyph="L_{cr,z}",
        description="Flexural buckling length about minor axis (z-z)",
        unit="mm",
    ),
    bounds(gt=0.0),
]

DeltaMomentY: TypeAlias = Annotated[
    float,
    symbol(
        glyph="Δ_{My,Ed}",
        description="Class 4 additional major-axis moment magnitude N_Ed |e_N,y| (Cl. 6.2.9.3 / Cl. 6.3.3)",
        unit="kNm",
    ),
    bounds(ge=0.0),
]

DeltaMomentZ: TypeAlias = Annotated[
    float,
    symbol(
        glyph="Δ_{Mz,Ed}",
        description="Class 4 additional minor-axis moment magnitude N_Ed |e_N,z| (Cl. 6.2.9.3 / Cl. 6.3.3)",
        unit="kNm",
    ),
    bounds(ge=0.0),
]

CmDiagramType: TypeAlias = Annotated[
    Literal[1, 2, 3],
    symbol(
        glyph='d_{"Cm"}',
        description="Bending moment diagram type between bracing points (Annex B Table B.3)",
        unit="",
        labels={
            1: "Linear end moments (ratio ψ)",
            2: "Uniformly distributed load with end moments",
            3: "Concentrated load with end moments",
        },
    ),
]

CmMomentRegime: TypeAlias = Annotated[
    Literal[1, 2],
    symbol(
        glyph='r_{"Cm"}',
        description="Governing moment regime for transverse loading (Table B.3 rows 2–3; unused for linear diagram)",
        unit="",
        labels={
            1: "Span moment governs (|M_s| >= |M_h|, ratio α_h = M_h / M_s)",
            2: "End moment governs (|M_h| >= |M_s|, ratio α_s = M_s / M_h)",
        },
    ),
]

CmMomentRatio: TypeAlias = Annotated[
    float,
    symbol(
        glyph="r_{M}",
        description="Bending moment ratio in [-1, 1] (ψ for linear; α_h = M_h/M_s or α_s = M_s/M_h for transverse load)",
        unit="",
    ),
    bounds(ge=-1.0, le=1.0, reason="EN 1993-1-1 Annex B Table B.3"),
]

CmEndMomentRatio: TypeAlias = Annotated[
    float,
    symbol(
        glyph="ψ_{Cm}",
        description="End-moment ratio ψ = M_2 / M_1 in [-1, 1] for transverse-load diagrams (Table B.3)",
        unit="",
    ),
    bounds(ge=-1.0, le=1.0, reason="EN 1993-1-1 Annex B Table B.3"),
]
