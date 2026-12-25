"""Cross-section axial tension resistance for a structural tee split from a rolled I- or H-section."""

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
from _cso_bindings.standards.en1993.gen1.cen.assemblies.tee_split_from_i.properties import (
    calculate as section_properties,
)
from standards.en1993.gen1.cen.clauses.annexes import NationalAnnex
from standards.en1993.gen1.cen.clauses.material.grades import En10025Part, SteelGrade
from standards.en1993.gen1.cen.clauses.resistance.types import NetAreaRatio

from .inputs import (
    FlangeThickness,
    RootRadius,
    SectionBreadth,
    SectionDepth,
    WebThickness,
)


@calculation(
    id="en1993-tee-split-from-i-tension",
    title="EN 1993: Tee split from I-section tension resistance",
    metadata={
        "standard": "EN 1993-1-1 Cl. 6.2.3 / EN 10025-2/-3/-4:2019",
        "keyOutputs": [
            "governing_yield_strength",
            "plastic_tension_resistance",
            "ultimate_tension_resistance",
            "tension_resistance",
        ],
    },
)
@section(id="tension-resistance", title="Axial tension resistance", root=True)
def calculate(
    section_breadth: SectionBreadth = 253.0,
    section_depth: SectionDepth = 338.9,
    web_thickness: WebThickness = 11.7,
    flange_thickness: FlangeThickness = 16.2,
    root_radius: RootRadius = 15.2,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
    national_annex: NationalAnnex = 1,
    net_area_ratio: NetAreaRatio = 1.0,
) -> CalculationResults:
    assert section_breadth > web_thickness + 2.0 * root_radius, (
        "Section breadth must exceed web thickness plus twice the root radius."
    )
    assert section_depth > flange_thickness + root_radius, (
        "Section depth must exceed flange thickness plus the root radius."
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
            "Structural tee split from an I- or H-section with breadth b_t, "
            "depth h_t, flange thickness t_f, web thickness t_w, and root radius r_t."
        ),
        alt=(
            "Schematic T-section cross-section with horizontal flange of breadth "
            "b_t and thickness t_f, vertical stem of thickness t_w, total depth "
            "h_t, two concave root fillets of radius r_t, centroid C, shear "
            "centre S, and EN 1993-1-1 axes y-y and z-z."
        ),
    )

    text(
        id="scope",
        content=(
            "- Steps stem (web) and flange strengths separately at t_{w} and t_{f}, governing by minimum f_{y,sec} and f_{u,sec}.\n"
            "- Net area A_{net} = r_{net} A_{sec} models fastener hole deductions (r_{net} = 1.0 for unperforated gross section).\n"
            "- Assumes concentric axial load through centroid C; excludes eccentric single-element gusset connections."
        ),
    )

    na_factors = national_annex_factors(national_annex=national_annex)
    profile = section_properties(
        section_breadth=section_breadth,
        section_depth=section_depth,
        web_thickness=web_thickness,
        flange_thickness=flange_thickness,
        root_radius=root_radius,
    )
    web_material = select_yield_strength(
        thickness=web_thickness,
        steel_grade=steel_grade,
        en10025_part=en10025_part,
    )
    flange_material = select_yield_strength(
        thickness=flange_thickness,
        steel_grade=steel_grade,
        en10025_part=en10025_part,
    )

    with document_section(
        id="governing-material-net-area",
        title="Governing material strengths and net area",
    ):
        governing_yield_strength: Annotated[
            float,
            symbol(
                id="f_ysec",
                glyph="f_{y,sec}",
                description="Governing nominal yield strength of split tee section",
                unit="N/mm^2",
            ),
        ] = min(web_material["yield_strength"], flange_material["yield_strength"])

        governing_ultimate_strength: Annotated[
            float,
            symbol(
                id="f_usec",
                glyph="f_{u,sec}",
                description="Governing nominal ultimate tensile strength of split tee section",
                unit="N/mm^2",
            ),
        ] = min(web_material["ultimate_strength"], flange_material["ultimate_strength"])

        net_area: Annotated[
            float,
            symbol(
                id="A_net",
                glyph="A_{net}",
                description="Net cross-sectional area at fastener holes or cutouts",
                unit="mm^2",
            ),
        ] = profile["area"] * net_area_ratio

    tension = tension_resistance(
        gross_area=profile["area"],
        net_area=net_area,
        yield_strength=governing_yield_strength,
        ultimate_strength=governing_ultimate_strength,
        gamma_m0=na_factors["gamma_m0"],
        gamma_m2=na_factors["gamma_m2"],
    )

    return {
        "area": profile["area"],
        "net_area": net_area,
        "web_yield_strength": web_material["yield_strength"],
        "flange_yield_strength": flange_material["yield_strength"],
        "governing_yield_strength": governing_yield_strength,
        "governing_ultimate_strength": governing_ultimate_strength,
        "plastic_tension_resistance": tension["plastic_tension_resistance"],
        "ultimate_tension_resistance": tension["ultimate_tension_resistance"],
        "tension_resistance": tension["tension_resistance"],
    }
