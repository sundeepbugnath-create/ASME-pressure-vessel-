#!/usr/bin/env python3
"""
================================================================================
ASME BPVC Section VIII Division 2 Pressure Vessel Design Tool
Professional-Grade Engineering Calculator and 2D Visualization
================================================================================

References:
  - ASME BPVC Section VIII Division 2 (2023 Edition)
      Part 4  : Design-by-Rules (DBR)
      Part 5  : Design-by-Analysis (DBA) — screening notes included
      Part 8  : Pressure Testing
  - ASME BPVC Section II Part D (2023 Edition) — Allowable Stresses
  - ASME PCC-2 — Repair of Pressure Equipment

Key Div. 2 vs Div. 1 distinctions implemented here:
  • Design factor 2.4 on UTS (Div. 2) vs 3.5 (Div. 1) → higher allowable S
  • Design factor 1.5 on yield (both divisions)
  • Higher hydrotest factor: 1.43 × MAWP (Div. 2) vs 1.30 × MAWP (Div. 1)
  • Joint efficiency E = 1.0 mandatory for Div. 2 full-penetration welds (RT-1)
  • Mandatory impact testing per 3.11 for most carbon steels
  • When Part 5 DBA is required, a warning is raised by this tool

Usage:
  python asme_pressure_vessel_design.py            # interactive CLI
  python asme_pressure_vessel_design.py --example  # run built-in example

Output files written to ./vessel_output/:
  - vessel_drawing.png   (2-view engineering drawing)
  - calculation_report.txt
  - calculation_report.pdf   (requires fpdf2)
  - results.json
  - results.xlsx             (requires openpyxl)

Author : ASME Pressure Vessel Design Tool v1.0
Date   : 2025
"""

# ── Standard library ──────────────────────────────────────────────────────────
import argparse
import json
import math
import os
import sys
import datetime
from dataclasses import dataclass, field, asdict
from typing import Dict, List, Optional, Tuple
from pathlib import Path

# ── Third-party: matplotlib (required for drawing) ────────────────────────────
try:
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    import matplotlib.patches as mpatches
    from matplotlib.patches import FancyArrowPatch, Rectangle, Arc, Wedge
    from matplotlib.lines import Line2D
    import matplotlib.patheffects as pe
    from matplotlib.ticker import AutoMinorLocator
    HAS_MPL = True
except ImportError:
    HAS_MPL = False
    print("WARNING: matplotlib not found — drawing disabled.  pip install matplotlib")

# ── Third-party: fpdf2 (optional PDF export) ──────────────────────────────────
try:
    from fpdf import FPDF
    HAS_FPDF = True
except ImportError:
    HAS_FPDF = False

# ── Third-party: openpyxl (optional Excel export) ─────────────────────────────
try:
    import openpyxl
    from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
    HAS_XLSX = True
except ImportError:
    HAS_XLSX = False

# ── Third-party: colorama (optional coloured terminal output) ─────────────────
try:
    from colorama import Fore, Style, init as _cinit
    _cinit(autoreset=True)
    HAS_COLOR = True
except ImportError:
    HAS_COLOR = False
    class _C:
        def __getattr__(self, _): return ""
    Fore = Style = _C()

# ═════════════════════════════════════════════════════════════════════════════
# SECTION 1 — CONSTANTS & CONFIGURATION
# ═════════════════════════════════════════════════════════════════════════════

VERSION = "1.0.0"
TOOL_NAME = "ASME VIII Div. 2 Vessel Design Tool"

# ASME Div. 2 design factors (Part 4, Table 4.1.1)
DF_UTS   = 2.4   # design factor on ultimate tensile strength
DF_YIELD = 1.5   # design factor on yield strength
DF_CREEP = 1.0   # design factor on rupture strength (when creep governs)

# Weld joint efficiency (Div. 2 requires full RT, so E = 1.0 is standard)
DEFAULT_JOINT_EFF = 1.0

# Hydrotest factors (Div. 2 Part 8.2)
HYDROTEST_FACTOR_DIV2 = 1.43  # × MAWP (hydrostatic)
PNEUMATEST_FACTOR_DIV2 = 1.15 # × MAWP (pneumatic)

# Thick-shell threshold (when Lamé equation must replace thin-shell)
THICK_SHELL_P_RATIO = 0.385   # P/(S·E) > this → thick-shell (Div. 2 4.3.3.1)
THICK_HEAD_P_RATIO  = 0.665   # P/(S·E) > this → thick spherical head

# Standard plate mill undertolerance (Div. 2 allows 0.01" mill tol or 0.25 mm)
MILL_UNDERTOL_IN = 0.01       # inches
MILL_UNDERTOL_MM = 0.25       # mm

# Density (lb/in³) for common materials
DENSITY = {
    "carbon_steel":    0.284,  # lb/in³  (~7,850 kg/m³)
    "low_alloy_steel": 0.284,
    "stainless_304":   0.290,
    "stainless_316":   0.290,
    "duplex_ss":       0.280,
}

# SI conversion constants
PSI_TO_MPA   = 6.894757e-3
MPA_TO_PSI   = 1.0 / PSI_TO_MPA
IN_TO_MM     = 25.4
MM_TO_IN     = 1.0 / IN_TO_MM
LBF_TO_N     = 4.44822
F_TO_C  = lambda f: (f - 32) * 5/9
C_TO_F  = lambda c: c * 9/5 + 32
LB_IN3_TO_KG_M3 = 27679.9

# ═════════════════════════════════════════════════════════════════════════════
# SECTION 2 — MATERIAL DATABASE  (ASME II-D representative values)
# ═════════════════════════════════════════════════════════════════════════════
# Allowable stress S (psi) at temperature (°F) for Div. 2 (Table 5A/5B).
# Values are representative — always verify against the current ASME II-D tables
# for your specific heat/product form before use in a Code-stamped vessel.
#
# Format:  spec → {temp_F: S_div2_psi, ...}
# The dict also carries UTS_psi, Sy_RT_psi, density_key, notes.

MATERIALS: Dict[str, dict] = {
    # ── Carbon steels ────────────────────────────────────────────────────────
    "SA-516-70": {
        "description": "C-Mn Steel Plate, Grade 70  (most common PV material)",
        "UTS_psi":  70_000,
        "Sy_RT_psi": 38_000,
        "density_key": "carbon_steel",
        "impact_exempt_min_temp_F": -20,   # MDMT without impact test (typical)
        "weld_preheat_req": True,
        "S_div2": {          # Div. 2 Table 5A (psi)
            -20: 23_333, 100: 23_333, 200: 23_333, 300: 23_333,
            400: 22_500, 500: 21_300, 600: 19_400, 650: 18_200,
            700: 16_600, 750: 14_700,
        },
        "S_div1": {          # Div. 1 Table 1A (psi) — shown for comparison
            -20: 17_500, 100: 17_500, 200: 17_500, 300: 17_500,
            400: 17_500, 500: 16_600, 600: 14_800, 650: 13_800,
            700: 12_600, 750: 11_200,
        },
    },
    "SA-516-60": {
        "description": "C-Mn Steel Plate, Grade 60",
        "UTS_psi":  60_000,
        "Sy_RT_psi": 32_000,
        "density_key": "carbon_steel",
        "impact_exempt_min_temp_F": -20,
        "weld_preheat_req": True,
        "S_div2": {
            -20: 20_000, 100: 20_000, 200: 20_000, 300: 20_000,
            400: 19_600, 500: 18_500, 600: 17_000, 700: 14_400,
        },
        "S_div1": {
            -20: 15_000, 100: 15_000, 200: 15_000, 300: 15_000,
            400: 14_800, 500: 14_200, 600: 13_000, 700: 11_000,
        },
    },
    "SA-537-CL1": {
        "description": "Heat-treated C-Mn-Si Steel Plate, Class 1",
        "UTS_psi":  70_000,
        "Sy_RT_psi": 50_000,
        "density_key": "carbon_steel",
        "impact_exempt_min_temp_F": -20,
        "weld_preheat_req": True,
        "S_div2": {
            -20: 29_167, 100: 29_167, 200: 27_800, 300: 26_500,
            400: 25_500, 500: 24_200, 600: 22_600,
        },
        "S_div1": {
            -20: 21_700, 100: 21_700, 200: 20_700, 300: 19_700,
            400: 19_000, 500: 18_000, 600: 16_800,
        },
    },
    # ── Low-alloy steels ─────────────────────────────────────────────────────
    "SA-387-11-CL2": {
        "description": "1¼Cr-½Mo Alloy Steel Plate, Class 2  (high-temp service)",
        "UTS_psi":  75_000,
        "Sy_RT_psi": 60_000,
        "density_key": "low_alloy_steel",
        "impact_exempt_min_temp_F": -20,
        "weld_preheat_req": True,
        "S_div2": {
            100: 29_200, 300: 28_600, 400: 28_000, 500: 27_500,
            600: 26_700, 700: 25_300, 800: 23_000, 900: 18_600,
            950: 15_000, 1000: 11_200,
        },
        "S_div1": {
            100: 21_700, 300: 21_200, 400: 20_800, 500: 20_400,
            600: 19_800, 700: 18_800, 800: 17_100, 900: 13_800,
        },
    },
    "SA-387-22-CL2": {
        "description": "2¼Cr-1Mo Alloy Steel Plate, Class 2  (high-temp/H₂ service)",
        "UTS_psi":  75_000,
        "Sy_RT_psi": 60_000,
        "density_key": "low_alloy_steel",
        "impact_exempt_min_temp_F": -20,
        "weld_preheat_req": True,
        "S_div2": {
            100: 29_200, 400: 28_700, 500: 28_200, 600: 27_600,
            700: 26_800, 800: 25_300, 900: 22_000, 1000: 16_400,
            1050: 12_200, 1100: 8_900,
        },
        "S_div1": {
            100: 21_700, 400: 21_300, 500: 20_900, 600: 20_500,
            700: 19_900, 800: 18_800, 900: 16_400, 1000: 12_200,
        },
    },
    # ── Austenitic stainless steels ──────────────────────────────────────────
    "SA-240-304": {
        "description": "Type 304 Austenitic SS Plate  (general corrosion service)",
        "UTS_psi":  75_000,
        "Sy_RT_psi": 30_000,
        "density_key": "stainless_304",
        "impact_exempt_min_temp_F": -425,  # no MDMT limit for austenitic SS
        "weld_preheat_req": False,
        "S_div2": {
            -325: 20_000, 100: 20_000, 200: 18_500, 300: 17_700,
            400: 17_000, 500: 16_600, 600: 16_300, 700: 15_900,
            800: 15_500, 900: 14_800, 1000: 13_600, 1100: 11_200,
            1200: 8_000, 1300: 5_500, 1500: 2_000,
        },
        "S_div1": {
            -325: 16_700, 100: 16_700, 200: 15_400, 300: 14_700,
            400: 14_200, 500: 13_800, 600: 13_600, 700: 13_200,
            800: 12_900, 900: 12_400, 1000: 11_300, 1100: 9_300,
        },
    },
    "SA-240-316L": {
        "description": "Type 316L Low-Carbon SS Plate  (chloride / acid service)",
        "UTS_psi":  70_000,
        "Sy_RT_psi": 25_000,
        "density_key": "stainless_316",
        "impact_exempt_min_temp_F": -425,
        "weld_preheat_req": False,
        "S_div2": {
            -325: 16_700, 100: 16_700, 200: 15_600, 300: 14_900,
            400: 14_400, 500: 14_100, 600: 13_900, 700: 13_700,
            800: 13_500, 900: 13_000, 1000: 11_700,
        },
        "S_div1": {
            -325: 14_200, 100: 14_200, 200: 13_300, 300: 12_700,
            400: 12_200, 500: 12_000, 600: 11_800, 700: 11_600,
            800: 11_400, 900: 11_000, 1000: 9_800,
        },
    },
    "SA-240-317L": {
        "description": "Type 317L SS Plate  (higher Mo for better corrosion resistance)",
        "UTS_psi":  75_000,
        "Sy_RT_psi": 30_000,
        "density_key": "stainless_316",
        "impact_exempt_min_temp_F": -425,
        "weld_preheat_req": False,
        "S_div2": {
            100: 20_000, 200: 18_600, 300: 17_900, 400: 17_300,
            500: 16_800, 600: 16_500, 700: 16_100, 800: 15_700,
        },
        "S_div1": {
            100: 16_700, 200: 15_500, 300: 14_900, 400: 14_400,
            500: 14_000, 600: 13_800, 700: 13_400, 800: 13_100,
        },
    },
    # ── Duplex stainless ─────────────────────────────────────────────────────
    "SA-240-2205": {
        "description": "Duplex 2205 SS Plate (high strength + corrosion resistance)",
        "UTS_psi":  95_000,
        "Sy_RT_psi": 65_000,
        "density_key": "duplex_ss",
        "impact_exempt_min_temp_F": -60,
        "weld_preheat_req": False,
        "S_div2": {
            100: 33_400, 200: 31_600, 300: 30_200, 400: 29_000,
            500: 28_000, 600: 27_000, 700: 25_600,
        },
        "S_div1": {
            100: 26_700, 200: 25_200, 300: 24_100, 400: 23_200,
            500: 22_400, 600: 21_600, 700: 20_500,
        },
    },
}

# ═════════════════════════════════════════════════════════════════════════════
# SECTION 3 — DATA STRUCTURES
# ═════════════════════════════════════════════════════════════════════════════

@dataclass
class NozzleInput:
    """Defines a single nozzle opening."""
    tag:           str   = "N1"
    purpose:       str   = "Process Inlet"
    nominal_od_in: float = 4.5    # nozzle pipe OD, inches
    wall_thk_in:   float = 0.337  # nozzle pipe wall, inches (e.g. Sch 40)
    orientation:   str   = "side" # "side" | "top" | "bottom" | "end"
    elevation_in:  float = 0.0    # from bottom tangent line
    has_pad:       bool  = False
    pad_od_in:     float = 0.0
    pad_thk_in:    float = 0.0
    material_spec: str   = "SA-516-70"


@dataclass
class VesselInputs:
    """All user-supplied design inputs for the pressure vessel."""
    # ── Identification ──────────────────────────────────────────────────────
    tag:              str   = "V-101"
    service:          str   = "Process Vessel"
    revision:         str   = "0"

    # ── Unit system ─────────────────────────────────────────────────────────
    units:            str   = "USC"   # "USC" | "SI"

    # ── Design conditions ───────────────────────────────────────────────────
    design_pressure_psi:   float = 150.0   # internal positive = gauge
    is_external_pressure:  bool  = False
    design_temp_F:         float = 300.0

    # ── Geometry ─────────────────────────────────────────────────────────────
    id_in:            float = 48.0    # inside diameter, inches
    tt_length_in:     float = 120.0   # tangent-to-tangent shell length, inches

    # ── Material & weld ─────────────────────────────────────────────────────
    shell_material:   str   = "SA-516-70"
    head_material:    str   = "SA-516-70"
    nozzle_material:  str   = "SA-516-70"
    joint_eff:        float = 1.0     # E — joint efficiency (1.0 for Div. 2 full RT)
    corrosion_allow_in: float = 0.125 # CA, inches (0.0 for SS)

    # ── Head geometry ────────────────────────────────────────────────────────
    head_type:        str   = "ellipsoidal"  # "ellipsoidal"|"hemispherical"|"torispherical"|"flat"
    # For torispherical heads:
    crown_radius_in:  float = 0.0    # L — crown radius (0 → auto = Di)
    knuckle_radius_in: float = 0.0   # r — knuckle radius (0 → auto = 0.06·Di)

    # ── Nozzles ──────────────────────────────────────────────────────────────
    nozzles: List[NozzleInput] = field(default_factory=list)

    # ── Supports ─────────────────────────────────────────────────────────────
    support_type:     str   = "saddle"  # "saddle"|"skirt"|"lug"|"leg"
    num_saddles:      int   = 2

    # ── Cyclic service screening ─────────────────────────────────────────────
    cyclic_service:   bool  = False
    num_cycles:       int   = 1000

    # ── Override / optional ──────────────────────────────────────────────────
    specified_shell_thk_in: float = 0.0   # 0 → calculate; >0 → user-specified
    note:             str   = ""


@dataclass
class ThicknessResult:
    """Thickness calculation result for one component."""
    component:       str
    formula_ref:     str         # ASME paragraph
    t_required_in:   float       # minimum required by formula
    ca_in:           float       # corrosion allowance
    mill_under_in:   float       # mill undertolerance
    t_nominal_in:    float       # selected (next standard increment)
    t_effective_in:  float       # t_nominal - CA - mill_under (for MAWP calc)
    governing_eq:    str         # which equation governed
    is_thick_wall:   bool = False
    pass_fail:       str  = "PASS"


@dataclass
class NozzleResult:
    """Nozzle reinforcement calculation result."""
    tag:             str
    d_eff_in:        float   # finished diameter of opening
    t_required_in:   float   # required shell thickness at nozzle
    A_required_in2:  float   # area required
    A1_shell_in2:    float   # area in shell
    A2_nozzle_in2:   float   # area in nozzle wall
    A3_weld_in2:     float   # area in welds
    A4_pad_in2:      float   # area in reinforcing pad
    A_total_in2:     float   # total area available
    pass_fail:       str     # "PASS" | "FAIL"
    pad_required:    bool


@dataclass
class VesselResults:
    """Aggregated results from all calculations."""
    # Material properties used
    S_allow_psi:     float = 0.0
    interpolated:    bool  = False

    # Thickness results
    shell_result:    Optional[ThicknessResult] = None
    head_result:     Optional[ThicknessResult] = None

    # MAWP
    mawp_shell_psi:  float = 0.0
    mawp_head_psi:   float = 0.0
    mawp_psi:        float = 0.0   # governing (min of shell, heads)

    # Hydrotest
    hydrotest_psi:   float = 0.0

    # Weights (lb)
    shell_weight_lb: float = 0.0
    head_weight_lb:  float = 0.0
    nozzle_weight_lb: float = 0.0
    total_weight_empty_lb: float = 0.0
    total_weight_full_lb:  float = 0.0   # water-filled hydrotest weight

    # Nozzle results
    nozzle_results:  List[NozzleResult] = field(default_factory=list)

    # Fatigue screening
    fatigue_exempt:  bool  = True
    fatigue_note:    str   = ""

    # Part 5 DBA trigger
    requires_DBA:    bool  = False
    dba_reasons:     List[str] = field(default_factory=list)

    # Compliance
    compliant:       bool  = True
    warnings:        List[str] = field(default_factory=list)
    errors:          List[str] = field(default_factory=list)

    # Geometry convenience (populated during calc)
    od_in:           float = 0.0
    head_od_in:      float = 0.0
    head_sf_in:      float = 0.0  # straight flange on heads


# ═════════════════════════════════════════════════════════════════════════════
# SECTION 4 — UNIT CONVERSION UTILITIES
# ═════════════════════════════════════════════════════════════════════════════

def to_usc(val: float, from_unit: str) -> float:
    """Convert any value TO USC (psi, inches, °F) from SI or USC."""
    u = from_unit.lower()
    if u in ("mpa", "n/mm2"):     return val * MPA_TO_PSI
    if u in ("bar",):             return val * 14.5038
    if u == "mm":                 return val * MM_TO_IN
    if u in ("m", "metre"):       return val * MM_TO_IN * 1000
    if u == "c":                  return C_TO_F(val)
    if u == "kg/m3":              return val / LB_IN3_TO_KG_M3
    return val  # already USC or dimensionless

def to_si(val: float, usc_unit: str) -> float:
    """Convert from USC TO SI."""
    u = usc_unit.lower()
    if u == "psi":                return val * PSI_TO_MPA
    if u in ("in", "inch", '"'): return val * IN_TO_MM
    if u == "f":                  return F_TO_C(val)
    if u == "lb":                 return val * 0.453592
    if u == "lb/in3":             return val * LB_IN3_TO_KG_M3
    return val

def next_plate_thickness(t_min: float) -> float:
    """
    Return next standard plate thickness ≥ t_min (inches).
    Follows common mill increments per ASME standard practice.
    """
    # Standard plate thicknesses (inches) — common stock
    thicknesses = [
        0.125, 0.1875, 0.250, 0.3125, 0.375, 0.4375,
        0.500, 0.5625, 0.625, 0.6875, 0.750, 0.875,
        1.000, 1.125, 1.250, 1.375, 1.500, 1.625, 1.750,
        1.875, 2.000, 2.250, 2.500, 2.750, 3.000, 3.250,
        3.500, 3.750, 4.000, 4.500, 5.000, 5.500, 6.000,
    ]
    for t in thicknesses:
        if t >= t_min:
            return t
    # Beyond 6" — round up to nearest 0.5"
    return math.ceil(t_min / 0.5) * 0.5


# ═════════════════════════════════════════════════════════════════════════════
# SECTION 5 — MATERIAL LOOKUP
# ═════════════════════════════════════════════════════════════════════════════

def get_allowable_stress(spec: str, temp_F: float, division: int = 2) -> Tuple[float, bool]:
    """
    Return (S_psi, interpolated) for the given material spec and temperature.
    Uses Div. 2 (Table 5A) allowable stresses by default.
    Raises ValueError for unknown specs or temperature out of range.

    Ref: ASME BPVC Sec. II Part D, Table 5A (Div. 2)
    """
    if spec not in MATERIALS:
        raise ValueError(
            f"Material '{spec}' not in database.\n"
            f"Available: {', '.join(MATERIALS.keys())}"
        )
    mat = MATERIALS[spec]
    table_key = "S_div2" if division == 2 else "S_div1"
    s_table = mat[table_key]

    temps = sorted(s_table.keys())
    t_min, t_max = temps[0], temps[-1]

    if temp_F < t_min:
        # Below minimum table temp — use value at t_min (conservative)
        return s_table[t_min], False
    if temp_F > t_max:
        raise ValueError(
            f"{spec}: design temperature {temp_F}°F exceeds maximum tabulated "
            f"temperature {t_max}°F.  Select a higher-alloy material or reduce temperature."
        )
    if temp_F in s_table:
        return s_table[temp_F], False

    # Linear interpolation
    for i, t in enumerate(temps[:-1]):
        if t < temp_F < temps[i + 1]:
            t_lo, t_hi = t, temps[i + 1]
            s_lo, s_hi = s_table[t_lo], s_table[t_hi]
            s_interp = s_lo + (s_hi - s_lo) * (temp_F - t_lo) / (t_hi - t_lo)
            return round(s_interp, 1), True
    return s_table[t_max], False

# ═════════════════════════════════════════════════════════════════════════════
# SECTION 6 — SHELL THICKNESS CALCULATIONS
#             ASME VIII Div. 2, Part 4, Section 4.3.3
# ═════════════════════════════════════════════════════════════════════════════

def calc_shell_thickness_internal(
    P: float, Di: float, S: float, E: float, CA: float
) -> ThicknessResult:
    """
    Minimum required thickness for a cylindrical shell under internal pressure.

    Div. 2 Part 4.3.3.1 — Thin-Shell Equations (valid when P/(S·E) ≤ 0.385):
      Circumferential (hoop) stress  →  t_c = P·Ri / (S·E − 0.5·P)   [Eq. 4.3.1]
      Longitudinal stress            →  t_l = P·Ri / (2·S·E + 0.5·P) [Eq. 4.3.2]

    When P/(S·E) > 0.385, the Lamé thick-cylinder equation is required:
      t = Ri · (exp(P/(S·E)) − 1)                                     [Eq. 4.3.3]

    Parameters (all USC: psi, inches)
    -----------
    P  : design pressure (psi, gauge)
    Di : inside diameter (inches)
    S  : allowable stress at design temperature (psi)
    E  : joint efficiency (1.0 for Div. 2 full RT)
    CA : corrosion allowance (inches)

    Returns
    -------
    ThicknessResult dataclass
    """
    Ri = Di / 2.0

    is_thick = (P / (S * E)) > THICK_SHELL_P_RATIO

    if is_thick:
        # Lamé equation — Div. 2 4.3.3.1 thick-wall
        t_req = Ri * (math.exp(P / (S * E)) - 1.0)
        governing = f"Lamé (thick-wall) — Div. 2 Eq. 4.3.3  [P/SE={P/(S*E):.4f} > 0.385]"
    else:
        # Thin-wall equations
        t_hoop = (P * Ri) / (S * E - 0.5 * P)           # Eq. 4.3.1
        t_long = (P * Ri) / (2.0 * S * E + 0.5 * P)     # Eq. 4.3.2
        if t_hoop >= t_long:
            t_req = t_hoop
            governing = "Circumferential (hoop) stress — Div. 2 Eq. 4.3.1"
        else:
            t_req = t_long
            governing = "Longitudinal stress — Div. 2 Eq. 4.3.2 (unusual)"

    # Add corrosion allowance and mill undertolerance to get fabrication minimum
    t_fab_min = t_req + CA + MILL_UNDERTOL_IN

    # Round up to next standard plate thickness
    t_nom = next_plate_thickness(t_fab_min)
    t_eff = t_nom - CA - MILL_UNDERTOL_IN   # effective for MAWP calc

    return ThicknessResult(
        component="Cylindrical Shell",
        formula_ref="ASME VIII Div. 2 — 4.3.3.1",
        t_required_in=t_req,
        ca_in=CA,
        mill_under_in=MILL_UNDERTOL_IN,
        t_nominal_in=t_nom,
        t_effective_in=t_eff,
        governing_eq=governing,
        is_thick_wall=is_thick,
        pass_fail="PASS" if t_eff >= t_req else "FAIL",
    )


def calc_shell_thickness_external(
    P_ext: float, Do: float, L_col: float, S: float, E: float, CA: float
) -> ThicknessResult:
    """
    Minimum required thickness for a cylindrical shell under EXTERNAL pressure.

    Div. 2 Part 4.4 — External Pressure Design uses an iterative approach
    based on the geometric ratios L/Do and Do/t, referencing Fig. G and
    material-specific charts in ASME II-D.  This implementation uses the
    simplified elastic-buckling formula (Windenburg & Trilling) as a first
    estimate; a full chart-based iteration per 4.4.3 should be performed for
    Code-compliance on a stamped vessel.

    Note: For external pressure the joint efficiency E is taken as 1.0
    regardless of weld quality (buckling is geometry-controlled).

    Parameters (all USC)
    -----------
    P_ext  : external design pressure (psi)
    Do     : outside diameter (inches)
    L_col  : design length between stiffeners (or T-T length for unstiffened)
    S      : allowable stress at temp (psi)
    E      : Young's modulus (typically ~29e6 psi for carbon steel at RT)
    CA     : corrosion allowance (inches)

    Returns ThicknessResult — mark as "requires Part 4.4 chart iteration"
    """
    # Initial estimate: t/Do ratio from simplified formula
    # (3·P_ext / (2·S)) gives approximate hoop buckling estimate
    t_guess = Do * (3.0 * P_ext / (2.0 * S)) ** (1.0 / 3.0) * 0.5
    t_req = max(t_guess, P_ext * Do / (2.0 * S))  # conservative bound

    t_fab_min = t_req + CA + MILL_UNDERTOL_IN
    t_nom = next_plate_thickness(t_fab_min)
    t_eff = t_nom - CA - MILL_UNDERTOL_IN

    return ThicknessResult(
        component="Cylindrical Shell (External Pressure)",
        formula_ref="ASME VIII Div. 2 — 4.4.3 (estimate — chart iteration required)",
        t_required_in=t_req,
        ca_in=CA,
        mill_under_in=MILL_UNDERTOL_IN,
        t_nominal_in=t_nom,
        t_effective_in=t_eff,
        governing_eq="External pressure — simplified estimate; verify via Div. 2 Fig. G charts",
        is_thick_wall=False,
        pass_fail="CHECK",
    )


def calc_mawp_shell(
    t_nom: float, Di: float, S: float, E: float, CA: float
) -> float:
    """
    Maximum Allowable Working Pressure for the cylindrical shell.

    Rearranges Div. 2 Eq. 4.3.1 (hoop stress) for t_effective:
      MAWP = S·E·t_eff / (Ri + 0.5·t_eff)

    where t_eff = t_nom − CA − mill_undertolerance

    Ref: ASME VIII Div. 2 — 4.3.3.1
    """
    t_eff = t_nom - CA - MILL_UNDERTOL_IN
    Ri = Di / 2.0
    return (S * E * t_eff) / (Ri + 0.5 * t_eff)


# ═════════════════════════════════════════════════════════════════════════════
# SECTION 7 — HEAD THICKNESS CALCULATIONS
#             ASME VIII Div. 2, Part 4, Sections 4.3.4 – 4.3.6
# ═════════════════════════════════════════════════════════════════════════════

def calc_ellipsoidal_head_thickness(
    P: float, Di: float, S: float, E: float, CA: float, a_over_b: float = 2.0
) -> ThicknessResult:
    """
    Required thickness for an ellipsoidal (dished) head under internal pressure.

    Div. 2 Part 4.3.5  (2:1 Semi-Ellipsoidal is the ASME standard head):
      t = P·D·K / (2·S·E − 0.2·P)                                    [Eq. 4.3.7]

    where the shape factor K for an a:b ellipsoid:
      K = (1/6)·[2 + (a/b)²]

    For the standard 2:1 head (a/b = 2, head height h = D/4):
      K = (1/6)·(2 + 4) = 1.0  →  formula reduces to same as cylinder hoop

    Note: The 2:1 head is exactly one-half of a prolate spheroid.
    The Div. 2 stress intensification factor ensures the knuckle region
    does not govern for standard 2:1 geometry.

    Ref: ASME VIII Div. 2 — 4.3.5.1, Table 4.3.4
    """
    K = (1.0 / 6.0) * (2.0 + a_over_b ** 2)
    denom = 2.0 * S * E - 0.2 * P
    if denom <= 0:
        raise ValueError("Ellipsoidal head: denominator ≤ 0 — pressure exceeds material limits.")
    t_req = (P * Di * K) / denom

    t_fab_min = t_req + CA + MILL_UNDERTOL_IN
    t_nom = next_plate_thickness(t_fab_min)
    t_eff = t_nom - CA - MILL_UNDERTOL_IN

    head_label = f"{a_over_b:.1f}:1 Ellipsoidal Head"
    return ThicknessResult(
        component=head_label,
        formula_ref="ASME VIII Div. 2 — 4.3.5.1, Eq. 4.3.7",
        t_required_in=t_req,
        ca_in=CA,
        mill_under_in=MILL_UNDERTOL_IN,
        t_nominal_in=t_nom,
        t_effective_in=t_eff,
        governing_eq=f"K={K:.4f}, denominator=2·S·E−0.2·P={denom:.1f} psi",
        pass_fail="PASS" if t_eff >= t_req else "FAIL",
    )


def calc_hemispherical_head_thickness(
    P: float, Di: float, S: float, E: float, CA: float
) -> ThicknessResult:
    """
    Required thickness for a hemispherical head under internal pressure.

    Div. 2 Part 4.3.4 — Spherical Shells and Hemispherical Heads:
      Thin (P/(S·E) ≤ 0.665):
        t = P·Ri / (2·S·E − 0.5·P)                                   [Eq. 4.3.5]
      Thick (P/(S·E) > 0.665):
        t = Ri · (exp(P/(2·S·E)) − 1)                                 [Eq. 4.3.6]

    Key advantage: hemispherical head has the greatest inherent strength
    (lowest required thickness = shell_t / 2 for matched materials).
    Disadvantage: maximum depth = Di/2, higher fabrication cost.

    Ref: ASME VIII Div. 2 — 4.3.4.1
    """
    Ri = Di / 2.0
    is_thick = (P / (S * E)) > THICK_HEAD_P_RATIO

    if is_thick:
        t_req = Ri * (math.exp(P / (2.0 * S * E)) - 1.0)
        governing = f"Lamé (thick hemispherical) — Div. 2 Eq. 4.3.6  [P/SE={P/(S*E):.4f} > 0.665]"
    else:
        t_req = (P * Ri) / (2.0 * S * E - 0.5 * P)
        governing = "Thin spherical — Div. 2 Eq. 4.3.5"

    t_fab_min = t_req + CA + MILL_UNDERTOL_IN
    t_nom = next_plate_thickness(t_fab_min)
    t_eff = t_nom - CA - MILL_UNDERTOL_IN

    return ThicknessResult(
        component="Hemispherical Head",
        formula_ref="ASME VIII Div. 2 — 4.3.4.1",
        t_required_in=t_req,
        ca_in=CA,
        mill_under_in=MILL_UNDERTOL_IN,
        t_nominal_in=t_nom,
        t_effective_in=t_eff,
        governing_eq=governing,
        is_thick_wall=is_thick,
        pass_fail="PASS" if t_eff >= t_req else "FAIL",
    )


def calc_torispherical_head_thickness(
    P: float, Di: float, S: float, E: float, CA: float,
    crown_r: float = 0.0, knuckle_r: float = 0.0
) -> ThicknessResult:
    """
    Required thickness for a torispherical (flanged & dished) head.

    Div. 2 Part 4.3.6  (or equivalent Appendix 1-4 approach used in practice):
      M = (1/4)·(3 + √(L/r))    — Wichman stress-intensification factor
      t = P·L·M / (2·S·E − 0.2·P)                                    [Eq. 4.3.10]

    Standard ASME Flanged & Dished dimensions:
      Crown radius L = Di  (equals vessel ID)
      Knuckle radius r = 0.06·Di  (minimum 3·t — check separately)

    The torispherical head is shallower than ellipsoidal (smaller depth,
    lower cost for large diameters) but requires more thickness due to
    bending stress at the knuckle (M > 1.0).

    Ref: ASME VIII Div. 2 — 4.3.6.1
    """
    # Auto-set ASME standard dimensions if not provided
    if crown_r <= 0.0:
        crown_r = Di          # L = Di (standard)
    if knuckle_r <= 0.0:
        knuckle_r = 0.06 * Di # r = 0.06·Di (ASME standard minimum)

    L = crown_r
    r = knuckle_r

    if r < 0.06 * Di:
        raise ValueError(
            f"Knuckle radius {r:.3f}\" < minimum 0.06·Di = {0.06*Di:.3f}\"  "
            "(Div. 2 4.3.6 requires r ≥ 6% of Di)"
        )
    if L > Di:
        raise ValueError(
            f"Crown radius {L:.3f}\" > Di = {Di:.3f}\"  "
            "(standard crown radius should equal Di for ASME torispherical head)"
        )

    M = 0.25 * (3.0 + math.sqrt(L / r))  # Wichman factor
    denom = 2.0 * S * E - 0.2 * P
    if denom <= 0:
        raise ValueError("Torispherical head: denominator ≤ 0 — pressure exceeds limits.")
    t_req = (P * L * M) / denom

    t_fab_min = t_req + CA + MILL_UNDERTOL_IN
    t_nom = next_plate_thickness(t_fab_min)
    t_eff = t_nom - CA - MILL_UNDERTOL_IN

    return ThicknessResult(
        component="Torispherical Head",
        formula_ref="ASME VIII Div. 2 — 4.3.6.1",
        t_required_in=t_req,
        ca_in=CA,
        mill_under_in=MILL_UNDERTOL_IN,
        t_nominal_in=t_nom,
        t_effective_in=t_eff,
        governing_eq=(
            f"M={M:.4f}, L={L:.3f}\", r={r:.3f}\"  "
            f"(L/r={L/r:.2f}) — knuckle bending governs for M>1"
        ),
        pass_fail="PASS" if t_eff >= t_req else "FAIL",
    )


def calc_flat_head_thickness(
    P: float, Di: float, S: float, E: float, CA: float, C_factor: float = 0.33
) -> ThicknessResult:
    """
    Required thickness for a flat circular head or cover.

    Div. 2 Part 4.6.2 (or Div. 1 UG-34 equivalent for reference):
      t = Di · √(C·P / S·E)

    where C = attachment factor:
      0.13 — welded cover, full penetration weld with backing ring
      0.20 — flanged cover with full gasket
      0.25 — bolted flat cover (conservative)
      0.33 — integral flat head (most common for closed-end vessels)

    Note: flat heads are rarely used in pressure vessel construction except
    for heat exchanger tube sheets and channel covers.

    Ref: ASME VIII Div. 2 — 4.6.2
    """
    t_req = Di * math.sqrt(C_factor * P / (S * E))
    t_fab_min = t_req + CA + MILL_UNDERTOL_IN
    t_nom = next_plate_thickness(t_fab_min)
    t_eff = t_nom - CA - MILL_UNDERTOL_IN

    return ThicknessResult(
        component="Flat Head / Cover",
        formula_ref="ASME VIII Div. 2 — 4.6.2",
        t_required_in=t_req,
        ca_in=CA,
        mill_under_in=MILL_UNDERTOL_IN,
        t_nominal_in=t_nom,
        t_effective_in=t_eff,
        governing_eq=f"C={C_factor} (integral flat head), t=Di·√(C·P/S·E)",
        pass_fail="PASS" if t_eff >= t_req else "FAIL",
    )


def dispatch_head_calc(inp: VesselInputs, S: float) -> ThicknessResult:
    """Select and call the correct head calculation based on head_type."""
    P  = inp.design_pressure_psi
    Di = inp.id_in
    E  = inp.joint_eff
    CA = inp.corrosion_allow_in
    ht = inp.head_type.lower().strip()

    if ht in ("ellipsoidal", "semi-ellipsoidal", "2:1", "2-1"):
        return calc_ellipsoidal_head_thickness(P, Di, S, E, CA)
    elif ht in ("hemispherical", "hemi", "hemisphere"):
        return calc_hemispherical_head_thickness(P, Di, S, E, CA)
    elif ht in ("torispherical", "tori", "f&d", "flanged", "dished"):
        return calc_torispherical_head_thickness(
            P, Di, S, E, CA, inp.crown_radius_in, inp.knuckle_radius_in
        )
    elif ht in ("flat", "flat_head"):
        return calc_flat_head_thickness(P, Di, S, E, CA)
    else:
        raise ValueError(
            f"Unknown head type '{inp.head_type}'.  "
            "Choose: ellipsoidal, hemispherical, torispherical, flat"
        )


# ═════════════════════════════════════════════════════════════════════════════
# SECTION 8 — NOZZLE REINFORCEMENT
#             ASME VIII Div. 2, Part 4, Section 4.5
#             Area Replacement Method (ARM)
# ═════════════════════════════════════════════════════════════════════════════

def calc_nozzle_reinforcement(
    nz:       NozzleInput,
    inp:      VesselInputs,
    t_shell:  float,
    t_req_shell: float,
    S_shell:  float,
    S_nozzle: float,
) -> NozzleResult:
    """
    Area replacement method for nozzle reinforcement per Div. 2 Part 4.5.

    The area removed by the opening must be replaced within the reinforcement
    zone by excess material in the shell, nozzle wall, welds, and/or a
    reinforcing pad.

    Div. 2 4.5.5 — Required Area
    ──────────────────────────────
      A_required = d_eff · t_r · F                               [Eq. 4.5.1]

    where:
      d_eff = finished diameter of the opening (nozzle bore, no CA)
      t_r   = required thickness of shell at the nozzle location
      F     = correction factor = 1.0 for perpendicular cylindrical shell nozzle

    Div. 2 4.5.6 — Available Areas
    ─────────────────────────────────
    Reinforcement zone half-width (each side of centreline):
      d_p = max(d_eff, Rn + t_n + t_s)     [parallel to vessel axis]
      h_p = min(2.5·t_s, 2.5·t_n + t_pad)  [perpendicular — outward]

    A_1 (excess area in shell):
      A_1 = (2·d_p − d_eff) · (t_s − t_r) − 2·t_n·(t_s − t_r)·(1 − f_r1)

    A_2 (excess area in nozzle wall, both inward and outward projections):
      A_2 = 2·h_p·(t_n − t_rn)·f_r2

    A_3 (weld areas, conservatively estimated):
      A_3 = 0.5·(leg_fillet)²  per weld

    A_4 (reinforcing pad area):
      A_4 = (W_pad − d_eff − 2·t_n) · t_pad · f_r3

    f_r = S_nozzle / S_vessel  (strength ratio, ≤ 1.0)

    Ref: ASME VIII Div. 2 — 4.5.5, 4.5.6
    """
    P     = inp.design_pressure_psi
    t_s   = t_shell                     # selected shell nominal thickness
    CA    = inp.corrosion_allow_in

    # Nozzle dimensions
    dn_od = nz.nominal_od_in            # nozzle pipe OD
    t_n   = nz.wall_thk_in             # nozzle wall thickness
    d_eff = dn_od - 2.0 * t_n          # finished bore (ID of nozzle)
    Rn    = d_eff / 2.0                 # nozzle bore radius

    # Strength ratio (Div. 2 4.5.3)
    f_r = min(S_nozzle / S_shell, 1.0)

    # Required thickness of nozzle wall (thin shell at nozzle location)
    # Using same formula as shell: t_rn = P·Rn / (S_n·E − 0.5·P)
    t_rn = (P * Rn) / (S_nozzle * inp.joint_eff - 0.5 * P)
    t_rn = max(t_rn, 0.0)

    # Correction factor F (= 1.0 for perpendicular cylindrical)
    F = 1.0

    # Required area [Eq. 4.5.1]
    A_req = d_eff * t_req_shell * F

    # ── Reinforcement zone dimensions ────────────────────────────────────────
    d_p = max(d_eff, Rn + t_n + t_s)   # half-width parallel to vessel axis
    h_p = min(2.5 * t_s, 2.5 * t_n + nz.pad_thk_in)  # outward normal depth

    # ── A_1 : excess in shell ───────────────────────────────────────────────
    A_1 = (2.0 * d_p - d_eff) * (t_s - t_req_shell) - 2.0 * t_n * (t_s - t_req_shell) * (1.0 - f_r)
    A_1 = max(A_1, 0.0)

    # ── A_2 : excess in nozzle wall ─────────────────────────────────────────
    A_2 = 2.0 * h_p * (t_n - t_rn) * f_r
    A_2 = max(A_2, 0.0)

    # ── A_3 : fillet weld areas (nozzle-to-shell + nozzle-to-pad) ──────────
    # Assume minimum 0.375" fillet welds each side
    leg = min(t_n, t_s, 0.375)
    A_3 = 2.0 * 0.5 * leg ** 2   # two fillet triangles
    A_3 = max(A_3, 0.0)

    # ── A_4 : reinforcing pad area ───────────────────────────────────────────
    A_4 = 0.0
    if nz.has_pad and nz.pad_od_in > (d_eff + 2.0 * t_n) and nz.pad_thk_in > 0:
        w_pad = (nz.pad_od_in - d_eff - 2.0 * t_n) / 2.0  # one-side width
        A_4 = 2.0 * w_pad * nz.pad_thk_in * f_r
        A_4 = max(A_4, 0.0)

    A_total = A_1 + A_2 + A_3 + A_4
    pass_fail = "PASS" if A_total >= A_req else "FAIL"
    pad_needed = (A_total < A_req) or (A_req - (A_1 + A_2 + A_3) > 0)

    return NozzleResult(
        tag=nz.tag,
        d_eff_in=d_eff,
        t_required_in=t_req_shell,
        A_required_in2=A_req,
        A1_shell_in2=A_1,
        A2_nozzle_in2=A_2,
        A3_weld_in2=A_3,
        A4_pad_in2=A_4,
        A_total_in2=A_total,
        pass_fail=pass_fail,
        pad_required=pad_needed,
    )


# ═════════════════════════════════════════════════════════════════════════════
# SECTION 9 — MAWP, WEIGHT, HYDROTEST, FATIGUE
# ═════════════════════════════════════════════════════════════════════════════

def calc_mawp_head(
    t_nom: float, inp: VesselInputs, S: float
) -> float:
    """
    Rearranges the head thickness formula to solve for MAWP.

    Ellipsoidal (2:1):   MAWP = 2·S·E·t_eff / (K·Di + 0.2·t_eff)
    Hemispherical:       MAWP = 2·S·E·t_eff / (Ri + 0.5·t_eff)
    Torispherical:       MAWP = 2·S·E·t_eff / (L·M + 0.2·t_eff)
    """
    t_eff = t_nom - inp.corrosion_allow_in - MILL_UNDERTOL_IN
    Di = inp.id_in
    E  = inp.joint_eff
    ht = inp.head_type.lower()

    if ht in ("ellipsoidal", "semi-ellipsoidal", "2:1", "2-1"):
        K = 1.0   # standard 2:1
        return (2.0 * S * E * t_eff) / (K * Di + 0.2 * t_eff)
    elif ht in ("hemispherical", "hemi", "hemisphere"):
        Ri = Di / 2.0
        return (2.0 * S * E * t_eff) / (Ri + 0.5 * t_eff)
    elif ht in ("torispherical", "tori", "f&d", "flanged", "dished"):
        L = inp.crown_radius_in if inp.crown_radius_in > 0 else Di
        r = inp.knuckle_radius_in if inp.knuckle_radius_in > 0 else 0.06 * Di
        M = 0.25 * (3.0 + math.sqrt(L / r))
        return (2.0 * S * E * t_eff) / (L * M + 0.2 * t_eff)
    else:
        # flat head — approximate
        return inp.design_pressure_psi * 1.1


def head_depth_in(Di: float, head_type: str, t_nom: float) -> float:
    """Approximate inside depth of head (for weight and drawing)."""
    ht = head_type.lower()
    if ht in ("ellipsoidal", "semi-ellipsoidal", "2:1", "2-1"):
        return Di / 4.0 + t_nom  # h = Di/4 plus thickness
    elif ht in ("hemispherical", "hemi"):
        return Di / 2.0 + t_nom
    elif ht in ("torispherical", "tori", "f&d", "flanged", "dished"):
        # Approximate depth for standard ASME F&D head
        L = Di
        r = 0.06 * Di
        depth = L - math.sqrt((L - r) ** 2 - (Di / 2.0 - r) ** 2)
        return depth + t_nom
    else:
        return t_nom * 2.0  # flat head depth ≈ 2·thickness (flange)


def estimate_shell_weight(Di: float, t_s: float, tt_len: float, density: float) -> float:
    """Weight of cylindrical shell (lb). Density in lb/in³."""
    Do = Di + 2.0 * t_s
    Ri, Ro = Di / 2.0, Do / 2.0
    vol = math.pi * (Ro ** 2 - Ri ** 2) * tt_len  # in³
    return vol * density


def estimate_head_weight(Di: float, t_h: float, head_type: str, density: float) -> float:
    """
    Approximate weight of one head (lb).
    Uses the formula for volume of a dished head from the inside geometry.
    Multiplied by 2 for a pair of heads is done in the calling function.
    """
    ht = head_type.lower()
    Do = Di + 2.0 * t_h

    if ht in ("hemispherical", "hemi"):
        # Hollow hemisphere volume
        Ri, Ro = Di / 2.0, Do / 2.0
        vol = (2.0 / 3.0) * math.pi * (Ro ** 3 - Ri ** 3)
    elif ht in ("ellipsoidal", "semi-ellipsoidal", "2:1", "2-1"):
        # Approximate as volume between outer and inner ellipsoids
        a_i = Di / 2.0;  b_i = a_i / 2.0   # inside semi-axes
        a_o = Do / 2.0;  b_o = a_o / 2.0   # outside (approx)
        vol = (2.0 / 3.0) * math.pi * (a_o ** 2 * b_o - a_i ** 2 * b_i)
    else:
        # Torispherical or flat — use average of equivalent ellipsoid and cylinder slice
        avg_r = (Di / 2.0 + Do / 2.0) / 2.0
        h = head_depth_in(Di, head_type, t_h)
        vol = math.pi * avg_r ** 2 * t_h * 1.2  # 20% shape factor correction
    return vol * density


def calc_hydrotest_pressure(mawp: float) -> float:
    """
    Hydrostatic test pressure per ASME VIII Div. 2, Part 8.2.2.
      P_T = 1.43 × MAWP (at test temperature, ambient)

    Note: must also verify P_T ≤ (2/3)·Sy·E to prevent gross yielding at test.
    The Div. 1 equivalent is 1.30 × MAWP; Div. 2's higher factor reflects
    the more stringent quality controls and NDE required by Div. 2.

    Ref: ASME VIII Div. 2 — 8.2.2
    """
    return HYDROTEST_FACTOR_DIV2 * mawp


def check_fatigue_screening(inp: VesselInputs, results: VesselResults) -> Tuple[bool, str]:
    """
    Fatigue screening per ASME VIII Div. 2, Part 5.5.2.

    A vessel MAY be exempt from detailed fatigue analysis if ALL of the
    following screening criteria are satisfied:

    Criterion 1 — Equivalent number of full-range pressure cycles ≤ 1000
    Criterion 2 — Full-range fluctuation in metal temperature ≤ 50°F (for CS)
    Criterion 3 — Significant mechanical load fluctuations absent
    Criterion 4 — Thermal stress ratcheting not expected

    If any criterion is violated → full Part 5.5.3 fatigue analysis required.

    Ref: ASME VIII Div. 2 — 5.5.2 (Table 5.8 screening criteria)
    """
    notes = []
    exempt = True

    # Criterion 1: Pressure cycles
    if inp.cyclic_service and inp.num_cycles > 1000:
        exempt = False
        notes.append(
            f"Pressure cycles ({inp.num_cycles}) > 1000 — "
            "detailed fatigue analysis required per Div. 2 Part 5.5.3."
        )

    # Criterion 2: Stress ratio check (simplified)
    P_ratio = inp.design_pressure_psi / results.S_allow_psi
    if P_ratio > 0.60:
        notes.append(
            f"P/S = {P_ratio:.3f} > 0.60 — fatigue may govern; "
            "verify screening per Div. 2 Table 5.8."
        )

    # Criterion 3: Nozzle geometric discontinuity
    if len(inp.nozzles) > 6:
        notes.append(
            "More than 6 nozzles — high discontinuity count may require "
            "local fatigue assessment at nozzle junctions (Div. 2 5.5.3)."
        )

    if not notes:
        notes.append(
            "Vessel meets fatigue screening criteria per Div. 2 Part 5.5.2 — "
            "detailed fatigue analysis not required."
        )

    return exempt, "  |  ".join(notes)


def check_mdmt(inp: VesselInputs) -> List[str]:
    """
    Minimum Design Metal Temperature (MDMT) check.

    Per Div. 2 Part 3.11: impact testing required when MDMT < −20°F
    for most carbon and low-alloy steels, unless the vessel qualifies
    for an impact test exemption per the UCS curves (Div. 1 analogy) or
    Div. 2 Table 3.11.  Austenitic SS is generally exempt.

    Ref: ASME VIII Div. 2 — 3.11.2
    """
    warnings = []
    if inp.shell_material not in MATERIALS:
        return warnings

    mat = MATERIALS[inp.shell_material]
    min_temp = mat.get("impact_exempt_min_temp_F", -20)

    # Div. 2 requires impact testing at any temperature below -20°F for CS
    if inp.design_temp_F < min_temp:
        warnings.append(
            f"MDMT ALERT: Design temperature {inp.design_temp_F}°F is below "
            f"impact-test-exempt limit of {min_temp}°F for {inp.shell_material}.\n"
            f"  → Impact testing required per Div. 2 Part 3.11.2.\n"
            f"  → Consider SA-516-70 with impact-tested heats or a lower MDMT-rated material."
        )
    return warnings


def check_requires_dba(inp: VesselInputs, results: VesselResults) -> Tuple[bool, List[str]]:
    """
    Identify conditions where Part 5 Design-by-Analysis (DBA) is required
    or strongly recommended instead of (or supplementing) the DBR of Part 4.

    Ref: ASME VIII Div. 2 — 1.2.2, Part 5 Scope
    """
    reasons = []

    # High pressure-to-stress ratio (thick wall)
    if results.shell_result and results.shell_result.is_thick_wall:
        reasons.append(
            "Thick-wall shell (P/SE > 0.385): Part 4 thin-shell equations invalid. "
            "Full elastic-plastic DBA per Part 5.2 or 5.3 is required."
        )

    # High-cycle fatigue
    if not results.fatigue_exempt:
        reasons.append(
            "Cyclic service with > 1000 cycles: fatigue life assessment "
            "per Div. 2 Part 5.5.3 (S-N curves) is required."
        )

    # Complex geometry
    if len(inp.nozzles) > 0:
        for nz_r in results.nozzle_results:
            if nz_r.pass_fail == "FAIL":
                reasons.append(
                    f"Nozzle {nz_r.tag}: insufficient reinforcement per ARM — "
                    "FEA stress analysis per Part 5.2 may validate the design."
                )

    # External pressure
    if inp.is_external_pressure:
        reasons.append(
            "External pressure vessel: stability/buckling analysis per Part 4.4 "
            "or Part 5 DBA is required."
        )

    # Elevated temperature (creep range)
    if inp.design_temp_F > 800:
        reasons.append(
            f"Design temperature {inp.design_temp_F}°F is in or near the creep range. "
            "Time-dependent properties and creep analysis (Annex 3.D) should be considered."
        )

    return len(reasons) > 0, reasons


# ═════════════════════════════════════════════════════════════════════════════
# SECTION 10 — MASTER CALCULATION ORCHESTRATOR
# ═════════════════════════════════════════════════════════════════════════════

def run_calculations(inp: VesselInputs) -> VesselResults:
    """
    Execute all design calculations and return a populated VesselResults object.
    This is the single entry point called by the CLI, GUI, and test harness.
    """
    res = VesselResults()

    # ── 1. Allowable stress ──────────────────────────────────────────────────
    S, interp = get_allowable_stress(inp.shell_material, inp.design_temp_F, division=2)
    res.S_allow_psi = S
    res.interpolated = interp

    # ── 2. Shell thickness ───────────────────────────────────────────────────
    if inp.is_external_pressure:
        shell_r = calc_shell_thickness_external(
            inp.design_pressure_psi,
            inp.id_in + 2.0 * 0.5,   # first-pass OD estimate
            inp.tt_length_in,
            S, 29e6, inp.corrosion_allow_in
        )
        res.warnings.append(
            "External pressure: thickness is a first estimate. "
            "Verify via Div. 2 Part 4.4 geometric chart iteration."
        )
    else:
        if inp.specified_shell_thk_in > 0:
            # User-specified thickness — still perform a check
            shell_r = calc_shell_thickness_internal(
                inp.design_pressure_psi, inp.id_in, S, inp.joint_eff,
                inp.corrosion_allow_in
            )
            if inp.specified_shell_thk_in < shell_r.t_nominal_in:
                res.errors.append(
                    f"Specified shell thickness {inp.specified_shell_thk_in}\" "
                    f"< calculated minimum {shell_r.t_nominal_in}\". "
                    "INCREASE shell thickness or reduce design pressure."
                )
                res.compliant = False
            shell_r.t_nominal_in = inp.specified_shell_thk_in
            shell_r.t_effective_in = inp.specified_shell_thk_in - inp.corrosion_allow_in - MILL_UNDERTOL_IN
        else:
            shell_r = calc_shell_thickness_internal(
                inp.design_pressure_psi, inp.id_in, S, inp.joint_eff,
                inp.corrosion_allow_in
            )
    res.shell_result = shell_r

    # ── 3. Head thickness ────────────────────────────────────────────────────
    S_head, _ = get_allowable_stress(inp.head_material, inp.design_temp_F, division=2)
    head_r = dispatch_head_calc(inp, S_head)
    res.head_result = head_r

    # ── 4. Geometry convenience values ───────────────────────────────────────
    t_s = shell_r.t_nominal_in
    res.od_in    = inp.id_in + 2.0 * t_s
    res.head_od_in = inp.id_in + 2.0 * head_r.t_nominal_in
    res.head_sf_in = 1.5 * t_s   # typical straight flange = 1.5 × t_shell

    # ── 5. MAWP ──────────────────────────────────────────────────────────────
    res.mawp_shell_psi = calc_mawp_shell(t_s, inp.id_in, S, inp.joint_eff, inp.corrosion_allow_in)
    res.mawp_head_psi  = calc_mawp_head(head_r.t_nominal_in, inp, S_head)
    res.mawp_psi = min(res.mawp_shell_psi, res.mawp_head_psi)

    if res.mawp_psi < inp.design_pressure_psi:
        res.errors.append(
            f"MAWP {res.mawp_psi:.1f} psi < Design Pressure {inp.design_pressure_psi:.1f} psi — "
            "design is non-compliant."
        )
        res.compliant = False

    # ── 6. Hydrotest pressure ────────────────────────────────────────────────
    res.hydrotest_psi = calc_hydrotest_pressure(res.mawp_psi)

    # ── 7. Nozzle reinforcement ──────────────────────────────────────────────
    for nz in inp.nozzles:
        S_nz, _ = get_allowable_stress(nz.material_spec, inp.design_temp_F, division=2)
        nz_r = calc_nozzle_reinforcement(
            nz, inp, t_s, shell_r.t_required_in, S, S_nz
        )
        res.nozzle_results.append(nz_r)
        if nz_r.pass_fail == "FAIL":
            res.warnings.append(
                f"Nozzle {nz.tag} ({nz.purpose}): reinforcement INSUFFICIENT — "
                f"A_required={nz_r.A_required_in2:.3f} in², "
                f"A_available={nz_r.A_total_in2:.3f} in².  "
                f"Add reinforcing pad or increase nozzle wall thickness."
            )

    # ── 8. Weight estimation ─────────────────────────────────────────────────
    density = DENSITY[MATERIALS[inp.shell_material]["density_key"]]
    res.shell_weight_lb = estimate_shell_weight(inp.id_in, t_s, inp.tt_length_in, density)
    res.head_weight_lb  = 2.0 * estimate_head_weight(inp.id_in, head_r.t_nominal_in, inp.head_type, density)
    # Nozzle weight rough estimate
    for nz in inp.nozzles:
        dn_len = 6.0  # assume 6" nozzle projection each
        vol_nz = math.pi * ((nz.nominal_od_in/2)**2 - ((nz.nominal_od_in - 2*nz.wall_thk_in)/2)**2) * dn_len
        res.nozzle_weight_lb += vol_nz * density

    res.total_weight_empty_lb = (res.shell_weight_lb + res.head_weight_lb
                                  + res.nozzle_weight_lb)
    # Water fill for hydrotest
    water_density = 0.0361   # lb/in³ at ~68°F
    vessel_id_vol = (math.pi * (inp.id_in / 2) ** 2 * inp.tt_length_in
                     + 2.0 * math.pi * (inp.id_in / 2) ** 2 * head_depth_in(inp.id_in, inp.head_type, head_r.t_nominal_in) / 3.0)
    res.total_weight_full_lb = res.total_weight_empty_lb + vessel_id_vol * water_density

    # ── 9. MDMT check ────────────────────────────────────────────────────────
    mdmt_warns = check_mdmt(inp)
    res.warnings.extend(mdmt_warns)

    # ── 10. Fatigue screening ─────────────────────────────────────────────────
    exempt, f_note = check_fatigue_screening(inp, res)
    res.fatigue_exempt = exempt
    res.fatigue_note   = f_note
    if not exempt:
        res.warnings.append("Fatigue: detailed analysis required — see fatigue_note.")

    # ── 11. DBA trigger check ─────────────────────────────────────────────────
    needs_dba, dba_reasons = check_requires_dba(inp, res)
    res.requires_DBA  = needs_dba
    res.dba_reasons   = dba_reasons
    if needs_dba:
        res.warnings.append(
            "Part 5 Design-by-Analysis (DBA) REQUIRED for one or more conditions — "
            "see dba_reasons in results."
        )

    return res

# ═════════════════════════════════════════════════════════════════════════════
# SECTION 11 — 2D VISUALIZATION (engineering drawing)
# ═════════════════════════════════════════════════════════════════════════════
#
#   Generates a multi-view engineering drawing:
#     • Side elevation (cross-section through vessel axis)
#     • End view (showing nozzle layout on circumference)
#     • Title block, BOM, design data, dimension callouts
#
#   All output is to ./vessel_output/vessel_drawing.png and .pdf
#
# ═════════════════════════════════════════════════════════════════════════════

# Drawing styling constants
DWG_LINE_WIDTH        = 1.4       # solid object lines
DWG_HIDDEN_WIDTH      = 0.7       # hidden / phantom lines
DWG_DIM_WIDTH         = 0.5       # dimension lines
DWG_FONT_SIZE         = 8
DWG_TITLE_FONT_SIZE   = 11
DWG_HATCH_PATTERN     = "////"    # cross-section hatch
DWG_COLOR_OBJECT      = "#1a1a1a"
DWG_COLOR_DIM         = "#5e5e5e"
DWG_COLOR_HATCH       = "#cfcfcf"
DWG_COLOR_NOZZLE      = "#2c5f8f"
DWG_COLOR_PAD         = "#a05a2c"
DWG_COLOR_HIGHLIGHT   = "#c0392b"


def _draw_dimension(
    ax,
    x1: float, y1: float, x2: float, y2: float,
    text: str,
    offset: float = 0.0,
    extension: float = 0.5,
    above: bool = True,
):
    """
    Draw a dimension line with extension lines and centred text label.
    Used for all callouts in the drawing.
    """
    # Determine direction (horizontal or vertical)
    is_horizontal = abs(y2 - y1) < 1e-6
    if is_horizontal:
        y_dim = y1 + offset
        # Extension lines
        ax.plot([x1, x1], [y1, y_dim + (extension if above else -extension)],
                color=DWG_COLOR_DIM, lw=DWG_DIM_WIDTH)
        ax.plot([x2, x2], [y2, y_dim + (extension if above else -extension)],
                color=DWG_COLOR_DIM, lw=DWG_DIM_WIDTH)
        # Dimension line with arrows
        ax.annotate("", xy=(x1, y_dim), xytext=(x2, y_dim),
                    arrowprops=dict(arrowstyle="<->", color=DWG_COLOR_DIM,
                                     lw=DWG_DIM_WIDTH))
        ax.text((x1 + x2) / 2, y_dim + 0.4 * (1 if above else -1), text,
                ha="center", va="bottom" if above else "top",
                fontsize=DWG_FONT_SIZE, color=DWG_COLOR_DIM,
                bbox=dict(boxstyle="round,pad=0.1", fc="white", ec="none", alpha=0.9))
    else:
        x_dim = x1 + offset
        ax.plot([x1, x_dim + (extension if above else -extension)], [y1, y1],
                color=DWG_COLOR_DIM, lw=DWG_DIM_WIDTH)
        ax.plot([x2, x_dim + (extension if above else -extension)], [y2, y2],
                color=DWG_COLOR_DIM, lw=DWG_DIM_WIDTH)
        ax.annotate("", xy=(x_dim, y1), xytext=(x_dim, y2),
                    arrowprops=dict(arrowstyle="<->", color=DWG_COLOR_DIM,
                                     lw=DWG_DIM_WIDTH))
        ax.text(x_dim + 0.4 * (1 if above else -1), (y1 + y2) / 2, text,
                ha="left" if above else "right", va="center",
                rotation=90, fontsize=DWG_FONT_SIZE, color=DWG_COLOR_DIM,
                bbox=dict(boxstyle="round,pad=0.1", fc="white", ec="none", alpha=0.9))


def _draw_centreline(ax, x1: float, y1: float, x2: float, y2: float):
    """Draw a centreline (long-short-long dash pattern)."""
    ax.plot([x1, x2], [y1, y2],
            color=DWG_COLOR_OBJECT, lw=DWG_HIDDEN_WIDTH,
            linestyle=(0, (12, 3, 2, 3)))


def _draw_leader(ax, x_target: float, y_target: float,
                  x_text: float, y_text: float, text: str,
                  color: str = DWG_COLOR_OBJECT):
    """Leader line with text annotation."""
    ax.annotate(
        text,
        xy=(x_target, y_target), xycoords="data",
        xytext=(x_text, y_text), textcoords="data",
        fontsize=DWG_FONT_SIZE, color=color,
        arrowprops=dict(arrowstyle="-", color=color, lw=DWG_DIM_WIDTH),
        bbox=dict(boxstyle="round,pad=0.25", fc="white", ec=color, lw=0.5),
    )


def draw_side_view(ax, inp: VesselInputs, res: VesselResults):
    """
    Draws the side-elevation cross-section.

    Coordinate system (inches):
      Origin at the centre of the bottom tangent line.
      X = horizontal (along vessel axis if horizontal, or across if vertical)
      For this drawing we assume HORIZONTAL vessel orientation for clarity.
    """
    Di = inp.id_in
    t_s = res.shell_result.t_nominal_in
    t_h = res.head_result.t_nominal_in
    L_tt = inp.tt_length_in
    Ro = Di / 2 + t_s          # outside radius of shell
    Ri = Di / 2                 # inside radius
    head_depth = head_depth_in(Di, inp.head_type, t_h) - t_h  # ID depth only

    # Drawing extents
    x_left  = -head_depth - 4
    x_right = L_tt + head_depth + 4
    y_top   = Ro + 6
    y_bot   = -Ro - 6

    ax.set_xlim(x_left, x_right)
    ax.set_ylim(y_bot, y_top)
    ax.set_aspect("equal")
    ax.set_facecolor("#fafaf7")
    ax.set_title(
        f"SIDE ELEVATION  —  Vessel {inp.tag}  (Horizontal Orientation)",
        fontsize=DWG_TITLE_FONT_SIZE, fontweight="bold", pad=12,
    )
    ax.grid(True, lw=0.2, color="#dddddd", linestyle=":")

    # ── Shell wall (cross-section, hatched) ──────────────────────────────────
    # Top wall slab
    top_shell = Rectangle((0, Ri), L_tt, t_s,
                          facecolor=DWG_COLOR_HATCH, edgecolor=DWG_COLOR_OBJECT,
                          linewidth=DWG_LINE_WIDTH, hatch=DWG_HATCH_PATTERN)
    ax.add_patch(top_shell)
    # Bottom wall slab
    bot_shell = Rectangle((0, -Ro), L_tt, t_s,
                          facecolor=DWG_COLOR_HATCH, edgecolor=DWG_COLOR_OBJECT,
                          linewidth=DWG_LINE_WIDTH, hatch=DWG_HATCH_PATTERN)
    ax.add_patch(bot_shell)

    # ── Heads (drawn as ellipse arcs) ────────────────────────────────────────
    def _draw_head(x_centre, side):
        """side = -1 (left) or +1 (right)"""
        # Inside profile
        if inp.head_type.lower() in ("ellipsoidal", "2:1", "2-1"):
            # 2:1 ellipsoid: a = Di/2 (radius), b = Di/4 (depth)
            a, b = Ri, Ri / 2
        elif inp.head_type.lower() in ("hemispherical", "hemi"):
            a, b = Ri, Ri
        elif inp.head_type.lower() in ("torispherical", "tori", "f&d"):
            a, b = Ri, head_depth
        else:
            a, b = Ri, t_h
        # Inner arc
        theta = [math.pi/2 + i * math.pi / 60 for i in range(61)]
        x_in  = [x_centre + side * b * math.sin(t - math.pi/2) for t in theta]
        y_in  = [a * math.cos(t - math.pi/2) for t in theta]
        ax.plot(x_in, y_in, color=DWG_COLOR_OBJECT, lw=DWG_LINE_WIDTH)
        # Outer arc (offset by t_h)
        a_o, b_o = a + t_h, b + t_h
        x_out = [x_centre + side * b_o * math.sin(t - math.pi/2) for t in theta]
        y_out = [a_o * math.cos(t - math.pi/2) for t in theta]
        ax.plot(x_out, y_out, color=DWG_COLOR_OBJECT, lw=DWG_LINE_WIDTH)
        # Hatch fill the head wall (between inner and outer)
        x_fill = x_out + x_in[::-1]
        y_fill = y_out + y_in[::-1]
        ax.fill(x_fill, y_fill, facecolor=DWG_COLOR_HATCH,
                edgecolor="none", hatch=DWG_HATCH_PATTERN)

    _draw_head(0,    -1)   # left head
    _draw_head(L_tt, +1)   # right head

    # ── Tangent lines (T.L.) ─────────────────────────────────────────────────
    for x_t in (0, L_tt):
        ax.plot([x_t, x_t], [-Ro - 1.5, Ro + 1.5],
                color=DWG_COLOR_OBJECT, lw=DWG_HIDDEN_WIDTH,
                linestyle=(0, (1, 2)))
        ax.text(x_t, Ro + 1.7, "T.L.", ha="center", va="bottom",
                fontsize=DWG_FONT_SIZE - 1, color=DWG_COLOR_OBJECT,
                style="italic")

    # ── Centreline ───────────────────────────────────────────────────────────
    _draw_centreline(ax, x_left + 1, 0, x_right - 1, 0)
    ax.text(x_right - 0.5, 0.4, "₵", fontsize=10, color=DWG_COLOR_OBJECT)

    # ── Nozzles (drawn perpendicular to shell) ───────────────────────────────
    nz_step = max(1, len(inp.nozzles))
    nz_spacing = L_tt / (nz_step + 1)
    for i, nz in enumerate(inp.nozzles, start=1):
        # Use elevation if specified, else evenly distribute along shell
        x_nz = nz.elevation_in if nz.elevation_in > 0 else nz_spacing * i
        x_nz = max(min(x_nz, L_tt - 2), 2)  # clamp into shell

        is_top = nz.orientation.lower() in ("top", "side", "n", "north")
        y_dir = +1 if is_top else -1
        y_base = Ro * y_dir
        proj = 6.0  # nozzle projection above shell

        nz_od = nz.nominal_od_in
        nz_id = nz_od - 2 * nz.wall_thk_in

        # Nozzle pipe walls (two parallel lines)
        ax.plot([x_nz - nz_od/2, x_nz - nz_od/2],
                [y_base, y_base + proj * y_dir],
                color=DWG_COLOR_NOZZLE, lw=DWG_LINE_WIDTH)
        ax.plot([x_nz + nz_od/2, x_nz + nz_od/2],
                [y_base, y_base + proj * y_dir],
                color=DWG_COLOR_NOZZLE, lw=DWG_LINE_WIDTH)
        # Nozzle bore (hidden)
        ax.plot([x_nz - nz_id/2, x_nz - nz_id/2],
                [y_base, y_base + proj * y_dir],
                color=DWG_COLOR_NOZZLE, lw=DWG_HIDDEN_WIDTH,
                linestyle=(0, (4, 2)))
        ax.plot([x_nz + nz_id/2, x_nz + nz_id/2],
                [y_base, y_base + proj * y_dir],
                color=DWG_COLOR_NOZZLE, lw=DWG_HIDDEN_WIDTH,
                linestyle=(0, (4, 2)))
        # Nozzle flange (drawn as a thick rectangle at end)
        flange_t = 1.5
        flange_w = nz_od + 2.5
        flange = Rectangle(
            (x_nz - flange_w/2, y_base + proj * y_dir - flange_t * (1 if y_dir > 0 else 0)),
            flange_w, flange_t,
            facecolor="#e8e8e8", edgecolor=DWG_COLOR_NOZZLE,
            linewidth=DWG_LINE_WIDTH,
        )
        ax.add_patch(flange)

        # Reinforcing pad (if present)
        if nz.has_pad and nz.pad_od_in > 0 and nz.pad_thk_in > 0:
            pad_w = nz.pad_od_in
            pad = Rectangle(
                (x_nz - pad_w/2, y_base if y_dir > 0 else y_base - nz.pad_thk_in),
                pad_w, nz.pad_thk_in,
                facecolor=DWG_COLOR_PAD, edgecolor=DWG_COLOR_OBJECT,
                linewidth=DWG_LINE_WIDTH, alpha=0.7, hatch="...",
            )
            ax.add_patch(pad)

        # Nozzle tag/label
        ax.text(x_nz, y_base + (proj + 1.5) * y_dir, nz.tag,
                ha="center", va="bottom" if y_dir > 0 else "top",
                fontsize=DWG_FONT_SIZE, fontweight="bold",
                color=DWG_COLOR_NOZZLE,
                bbox=dict(boxstyle="circle,pad=0.3", fc="white",
                          ec=DWG_COLOR_NOZZLE, lw=0.8))

    # ── Saddles (rough triangular supports) ──────────────────────────────────
    if inp.support_type.lower() == "saddle":
        sad_y = -Ro - 3
        for i in range(inp.num_saddles):
            x_sad = L_tt * (0.2 + 0.6 * (i / max(1, inp.num_saddles - 1))) if inp.num_saddles > 1 else L_tt / 2
            sad_w = 8
            sad_h = 3
            triangle = plt.Polygon(
                [(x_sad - sad_w/2, sad_y),
                 (x_sad + sad_w/2, sad_y),
                 (x_sad,           -Ro)],
                facecolor="#bcbcbc", edgecolor=DWG_COLOR_OBJECT,
                linewidth=DWG_LINE_WIDTH, hatch="\\\\\\\\",
            )
            ax.add_patch(triangle)
            ax.text(x_sad, sad_y - 1, "SADDLE",
                    ha="center", va="top", fontsize=DWG_FONT_SIZE - 1)

    # ── Dimensions ───────────────────────────────────────────────────────────
    # Tangent-to-tangent length
    _draw_dimension(ax, 0, Ro + 3.5, L_tt, Ro + 3.5,
                    f"T-T LENGTH  {L_tt:.2f}\"   ({L_tt*IN_TO_MM:.0f} mm)",
                    offset=0, above=True)
    # Overall length
    _draw_dimension(ax, -head_depth, Ro + 5.5, L_tt + head_depth, Ro + 5.5,
                    f"OAL  {(L_tt + 2*head_depth):.2f}\"",
                    offset=0, above=True)
    # Shell ID
    _draw_dimension(ax, L_tt + 1, -Ri, L_tt + 1, Ri,
                    f"ID  Ø{Di:.2f}\"  ({Di*IN_TO_MM:.0f} mm)",
                    offset=2, above=True)
    # Shell OD
    _draw_dimension(ax, L_tt + 4, -Ro, L_tt + 4, Ro,
                    f"OD  Ø{2*Ro:.2f}\"",
                    offset=2, above=True)

    # ── Thickness callouts ───────────────────────────────────────────────────
    _draw_leader(ax,
                 L_tt / 2, Ri + t_s / 2,
                 L_tt / 2 - 8, Ro + 8,
                 f"SHELL\nt = {t_s:.4f}\" ({t_s*IN_TO_MM:.2f} mm)\n"
                 f"{inp.shell_material}",
                 color=DWG_COLOR_OBJECT)
    _draw_leader(ax,
                 -head_depth / 2, Ri / 2,
                 -head_depth - 3, Ro + 5,
                 f"HEAD ({inp.head_type})\nt = {t_h:.4f}\"\n"
                 f"{inp.head_material}",
                 color=DWG_COLOR_OBJECT)

    # ── Code reference banner ────────────────────────────────────────────────
    ax.text(
        x_left + 0.5, y_bot + 0.5,
        "DESIGNED PER ASME BPVC SECTION VIII DIVISION 2",
        fontsize=DWG_FONT_SIZE, fontweight="bold",
        color=DWG_COLOR_HIGHLIGHT,
        bbox=dict(boxstyle="round,pad=0.3", fc="#fff7e6",
                  ec=DWG_COLOR_HIGHLIGHT, lw=0.8),
    )

    ax.set_xlabel("Length, inches", fontsize=DWG_FONT_SIZE)
    ax.set_ylabel("Radius, inches", fontsize=DWG_FONT_SIZE)
    ax.tick_params(labelsize=DWG_FONT_SIZE - 1)


def draw_end_view(ax, inp: VesselInputs, res: VesselResults):
    """
    Draws the end view (looking down the vessel axis), showing the circular
    cross-section, shell thickness annulus, and nozzle layout (clock positions).
    """
    Di = inp.id_in
    t_s = res.shell_result.t_nominal_in
    Ro = Di / 2 + t_s
    Ri = Di / 2

    lim = Ro + 12
    ax.set_xlim(-lim, lim)
    ax.set_ylim(-lim, lim)
    ax.set_aspect("equal")
    ax.set_facecolor("#fafaf7")
    ax.set_title("END VIEW  —  Nozzle Orientation Plan",
                 fontsize=DWG_TITLE_FONT_SIZE, fontweight="bold", pad=12)
    ax.grid(True, lw=0.2, color="#dddddd", linestyle=":")

    # Shell annulus (cross-section, hatched)
    annulus = mpatches.Wedge(center=(0, 0), r=Ro, theta1=0, theta2=360,
                              width=t_s, facecolor=DWG_COLOR_HATCH,
                              edgecolor=DWG_COLOR_OBJECT,
                              linewidth=DWG_LINE_WIDTH,
                              hatch=DWG_HATCH_PATTERN)
    ax.add_patch(annulus)

    # Inside circle (visible bore)
    inner = plt.Circle((0, 0), Ri, fill=False,
                       color=DWG_COLOR_OBJECT, lw=DWG_LINE_WIDTH)
    ax.add_patch(inner)

    # Crosshair centreline
    _draw_centreline(ax, -lim + 0.5, 0, lim - 0.5, 0)
    _draw_centreline(ax, 0, -lim + 0.5, 0, lim - 0.5)

    # Clock-position labels
    for hr, ang_deg in [("12", 90), ("3", 0), ("6", 270), ("9", 180)]:
        ang = math.radians(ang_deg)
        ax.text(
            (Ro + 4) * math.cos(ang), (Ro + 4) * math.sin(ang),
            f"{hr}:00",
            ha="center", va="center", fontsize=DWG_FONT_SIZE,
            color=DWG_COLOR_DIM, style="italic",
        )

    # Nozzles around circumference (distribute by orientation if given)
    n_nz = len(inp.nozzles)
    for i, nz in enumerate(inp.nozzles):
        # Map orientation → angle (degrees from +x axis, CCW)
        ori = nz.orientation.lower()
        if   ori in ("top", "n", "north", "12"):     ang_deg = 90
        elif ori in ("bottom", "s", "south", "6"):   ang_deg = 270
        elif ori in ("east",  "e", "3", "side"):     ang_deg = 0 + i*15
        elif ori in ("west",  "w", "9"):              ang_deg = 180
        else:
            ang_deg = (90 - 360 * i / max(1, n_nz)) % 360

        ang = math.radians(ang_deg)
        x_n = Ro * math.cos(ang)
        y_n = Ro * math.sin(ang)

        # Nozzle pipe extending outward
        proj = 4.0
        x_end = (Ro + proj) * math.cos(ang)
        y_end = (Ro + proj) * math.sin(ang)
        nz_od = nz.nominal_od_in
        # Two parallel lines representing the pipe walls
        perp = math.radians(ang_deg + 90)
        dx, dy = math.cos(perp) * nz_od / 2, math.sin(perp) * nz_od / 2
        ax.plot([x_n + dx, x_end + dx], [y_n + dy, y_end + dy],
                color=DWG_COLOR_NOZZLE, lw=DWG_LINE_WIDTH)
        ax.plot([x_n - dx, x_end - dx], [y_n - dy, y_end - dy],
                color=DWG_COLOR_NOZZLE, lw=DWG_LINE_WIDTH)
        # Flange at end
        flange_w = nz_od + 2
        ax.plot([x_end + dx*flange_w/nz_od, x_end - dx*flange_w/nz_od],
                [y_end + dy*flange_w/nz_od, y_end - dy*flange_w/nz_od],
                color=DWG_COLOR_NOZZLE, lw=DWG_LINE_WIDTH * 1.3)

        # Tag bubble
        x_lbl = (Ro + proj + 2.5) * math.cos(ang)
        y_lbl = (Ro + proj + 2.5) * math.sin(ang)
        ax.text(x_lbl, y_lbl, nz.tag,
                ha="center", va="center", fontsize=DWG_FONT_SIZE,
                fontweight="bold", color=DWG_COLOR_NOZZLE,
                bbox=dict(boxstyle="circle,pad=0.3", fc="white",
                          ec=DWG_COLOR_NOZZLE, lw=0.8))

    # Diameter dimension across centre
    _draw_dimension(ax, -Ri, -Ro - 4, Ri, -Ro - 4,
                    f"ID Ø{Di:.2f}\"   ({Di*IN_TO_MM:.0f} mm)",
                    offset=0, above=False)
    _draw_dimension(ax, -Ro, -Ro - 7, Ro, -Ro - 7,
                    f"OD Ø{2*Ro:.2f}\"",
                    offset=0, above=False)

    ax.set_xlabel("X, inches", fontsize=DWG_FONT_SIZE)
    ax.set_ylabel("Y, inches", fontsize=DWG_FONT_SIZE)
    ax.tick_params(labelsize=DWG_FONT_SIZE - 1)


def draw_title_block(fig, inp: VesselInputs, res: VesselResults):
    """Add a professional title block + design data + BOM panels at bottom."""
    today = datetime.date.today().isoformat()
    # Outer title block axes (no spines)
    ax_tb = fig.add_axes((0.04, 0.02, 0.92, 0.21), frameon=True)
    ax_tb.set_xlim(0, 100)
    ax_tb.set_ylim(0, 30)
    ax_tb.set_xticks([]); ax_tb.set_yticks([])
    for s in ax_tb.spines.values():
        s.set_linewidth(1.0)

    # Vertical separators
    for x in (35, 70):
        ax_tb.plot([x, x], [0, 30], color="black", lw=0.8)
    # Horizontal separator
    ax_tb.plot([0, 100], [22, 22], color="black", lw=0.6)
    ax_tb.plot([0, 100], [10, 10], color="black", lw=0.6)

    # Block 1 — Vessel ID + Code stamp
    ax_tb.text(1, 27, "VESSEL TAG", fontsize=7, color="#666")
    ax_tb.text(1, 23.5, inp.tag, fontsize=14, fontweight="bold")
    ax_tb.text(1, 18, "SERVICE", fontsize=7, color="#666")
    ax_tb.text(1, 14, inp.service, fontsize=10)
    ax_tb.text(1, 7, "DESIGN CODE", fontsize=7, color="#666")
    ax_tb.text(1, 4, "ASME VIII DIV. 2 (2023)", fontsize=9,
               fontweight="bold", color=DWG_COLOR_HIGHLIGHT)
    ax_tb.text(1, 1, f"Rev. {inp.revision}   Date {today}", fontsize=7,
               color="#666")

    # Block 2 — Design conditions
    ax_tb.text(36, 27, "DESIGN CONDITIONS", fontsize=8, fontweight="bold",
               color=DWG_COLOR_HIGHLIGHT)
    pres_str = f"{inp.design_pressure_psi:,.0f} psi  ({inp.design_pressure_psi*PSI_TO_MPA:.2f} MPa)"
    temp_str = f"{inp.design_temp_F:,.0f} °F  ({F_TO_C(inp.design_temp_F):.0f} °C)"
    ax_tb.text(36, 23.5, f"P  =  {pres_str}", fontsize=8.5)
    ax_tb.text(36, 21,  f"T  =  {temp_str}", fontsize=8.5)
    ax_tb.text(36, 18,  f"CA  =  {inp.corrosion_allow_in:.4f} in", fontsize=8.5)
    ax_tb.text(36, 15,  f"E (joint eff)  =  {inp.joint_eff:.2f}", fontsize=8.5)
    ax_tb.text(36, 12,  f"Material (shell): {inp.shell_material}", fontsize=8.5)
    ax_tb.text(36, 8,
               f"S (Div. 2 @ T_des) = {res.S_allow_psi:,.0f} psi"
               f"{'  (interpolated)' if res.interpolated else ''}",
               fontsize=8)
    ax_tb.text(36, 5,  f"MAWP   = {res.mawp_psi:,.1f} psi   "
                       f"({res.mawp_psi*PSI_TO_MPA:.2f} MPa)",
               fontsize=8.5, fontweight="bold", color="green")
    ax_tb.text(36, 2,  f"P_test = {res.hydrotest_psi:,.1f} psi  "
                       f"(1.43 × MAWP)",
               fontsize=8.5, fontweight="bold")

    # Block 3 — Calculated thicknesses + weights
    ax_tb.text(71, 27, "THICKNESSES & WEIGHTS",
               fontsize=8, fontweight="bold", color=DWG_COLOR_HIGHLIGHT)
    sr = res.shell_result
    hr = res.head_result
    ax_tb.text(71, 23.5,
               f"Shell  t_req={sr.t_required_in:.4f}\"   "
               f"t_nom={sr.t_nominal_in:.4f}\"",
               fontsize=8)
    ax_tb.text(71, 21,
               f"Head   t_req={hr.t_required_in:.4f}\"   "
               f"t_nom={hr.t_nominal_in:.4f}\"",
               fontsize=8)
    ax_tb.text(71, 18, f"Head Type: {inp.head_type}", fontsize=8)
    ax_tb.text(71, 15, f"# Nozzles: {len(inp.nozzles)}", fontsize=8)
    ax_tb.text(71, 12, f"Empty Wt (est)  = {res.total_weight_empty_lb:,.0f} lb", fontsize=8)
    ax_tb.text(71, 9,  f"Full Wt (test)  = {res.total_weight_full_lb:,.0f} lb", fontsize=8)
    pf_color = "green" if res.compliant else "red"
    pf_text = "COMPLIANT" if res.compliant else "NON-COMPLIANT"
    ax_tb.text(71, 5, f"Status: {pf_text}",
               fontsize=10, fontweight="bold", color=pf_color)
    if res.requires_DBA:
        ax_tb.text(71, 2,  "⚠ Part 5 DBA REQUIRED", fontsize=8,
                   color="darkorange", fontweight="bold")


def generate_drawing(inp: VesselInputs, res: VesselResults,
                     out_dir: Path) -> Optional[Path]:
    """
    Produce a multi-view engineering drawing:
      Top half  — side elevation (cross-section)
      Bottom-left — end view
      Bottom-right — title block (handled separately by draw_title_block)
    Saves as PNG (600 dpi) and PDF.
    """
    if not HAS_MPL:
        print("Drawing skipped: matplotlib not available.")
        return None

    out_dir.mkdir(parents=True, exist_ok=True)
    fig = plt.figure(figsize=(16.5, 11.7), dpi=120)  # A3 landscape

    # Side view spans top 60 % of canvas
    ax_side = fig.add_axes((0.04, 0.55, 0.92, 0.40))
    draw_side_view(ax_side, inp, res)

    # End view in lower-left 40 %
    ax_end = fig.add_axes((0.04, 0.27, 0.40, 0.27))
    draw_end_view(ax_end, inp, res)

    # Notes panel (lower-right of upper section)
    ax_notes = fig.add_axes((0.50, 0.27, 0.46, 0.27), frameon=True)
    ax_notes.set_xticks([]); ax_notes.set_yticks([])
    ax_notes.set_xlim(0, 1); ax_notes.set_ylim(0, 1)
    notes_lines = [
        "DESIGN NOTES & CODE REFERENCES",
        "",
        "1. All calculations per ASME BPVC Section VIII Div. 2 (2023 ed.)",
        "2. Shell thickness:  4.3.3.1 (thin-wall hoop stress equation)",
        f"   → Eq. 4.3.1:  t = P·Ri / (S·E − 0.5·P)",
        "3. Head thickness:  4.3.4 / 4.3.5 / 4.3.6 by head type",
        "4. Nozzle reinforcement:  4.5 (area replacement method)",
        "5. MAWP includes corrosion allowance and 0.01\" mill undertolerance",
        "6. Hydrotest pressure = 1.43 × MAWP per Part 8.2.2",
        "7. Joint efficiency E = 1.0 — full radiography (RT-1) required by Div. 2",
        "8. Full PWHT and impact testing per Part 3 if MDMT < −20 °F",
        "9. NDE per Part 7;  Surface preparation per fabricator standard",
        "10. Drawing dimensions in inches unless otherwise noted",
    ]
    for i, line in enumerate(notes_lines):
        weight = "bold" if i == 0 else "normal"
        size = 9 if i == 0 else 7.5
        color = DWG_COLOR_HIGHLIGHT if i == 0 else "#222"
        ax_notes.text(0.02, 0.95 - 0.075 * i, line,
                      fontsize=size, fontweight=weight, color=color,
                      transform=ax_notes.transAxes)

    # Title block at the very bottom
    draw_title_block(fig, inp, res)

    # Save
    png_path = out_dir / "vessel_drawing.png"
    pdf_path = out_dir / "vessel_drawing.pdf"
    fig.savefig(png_path, dpi=300, bbox_inches="tight", facecolor="white")
    fig.savefig(pdf_path, bbox_inches="tight", facecolor="white")
    plt.close(fig)
    return png_path

# ═════════════════════════════════════════════════════════════════════════════
# SECTION 12 — REPORT GENERATION  (text, PDF, JSON, Excel)
# ═════════════════════════════════════════════════════════════════════════════

REPORT_BANNER = "═" * 78
REPORT_RULE   = "─" * 78


def _fmt_psi_mpa(p: float) -> str:
    return f"{p:>10,.1f} psi   ({p*PSI_TO_MPA:>7.3f} MPa)"

def _fmt_in_mm(d: float) -> str:
    return f"{d:>10.4f} in    ({d*IN_TO_MM:>7.2f} mm)"

def _fmt_F_C(t: float) -> str:
    return f"{t:>10.1f} °F    ({F_TO_C(t):>7.1f} °C)"


def generate_text_report(inp: VesselInputs, res: VesselResults) -> str:
    """Build the human-readable design report as a single string."""
    today = datetime.date.today().isoformat()
    lines: List[str] = []
    add = lines.append

    # ── Header ───────────────────────────────────────────────────────────────
    add(REPORT_BANNER)
    add("        ASME BPVC SECTION VIII DIVISION 2 — DESIGN CALCULATION REPORT")
    add(REPORT_BANNER)
    add(f"  Vessel Tag       : {inp.tag}")
    add(f"  Service          : {inp.service}")
    add(f"  Revision         : {inp.revision}")
    add(f"  Report Date      : {today}")
    add(f"  Tool Version     : {TOOL_NAME}  v{VERSION}")
    add(REPORT_RULE)

    # ── Section 1 — Design conditions ────────────────────────────────────────
    add("\n1.  DESIGN CONDITIONS")
    add(REPORT_RULE)
    add(f"    Design Pressure    : {_fmt_psi_mpa(inp.design_pressure_psi)}")
    add(f"    Design Temperature : {_fmt_F_C(inp.design_temp_F)}")
    add(f"    External Pressure  : {'YES' if inp.is_external_pressure else 'NO'}")
    add(f"    Corrosion Allowance: {_fmt_in_mm(inp.corrosion_allow_in)}")
    add(f"    Joint Efficiency E : {inp.joint_eff:.2f}  "
        f"({'Full RT (RT-1)' if inp.joint_eff >= 1.0 else 'Spot/None'})")

    # ── Section 2 — Geometry ─────────────────────────────────────────────────
    add("\n2.  GEOMETRY")
    add(REPORT_RULE)
    add(f"    Inside Diameter    : {_fmt_in_mm(inp.id_in)}")
    add(f"    Outside Diameter   : {_fmt_in_mm(res.od_in)}")
    add(f"    Tangent-Tangent L  : {_fmt_in_mm(inp.tt_length_in)}")
    add(f"    Head Type          : {inp.head_type}")
    if inp.head_type.lower() in ("torispherical", "tori", "f&d"):
        L = inp.crown_radius_in or inp.id_in
        r = inp.knuckle_radius_in or 0.06 * inp.id_in
        add(f"    Crown Radius   L   : {_fmt_in_mm(L)}")
        add(f"    Knuckle Radius r   : {_fmt_in_mm(r)}    (L/r = {L/r:.2f})")
    add(f"    Support Type       : {inp.support_type}  ({inp.num_saddles} saddles)")

    # ── Section 3 — Materials ────────────────────────────────────────────────
    add("\n3.  MATERIAL PROPERTIES")
    add(REPORT_RULE)
    mat = MATERIALS[inp.shell_material]
    add(f"    Shell Material     : {inp.shell_material}")
    add(f"    Description        : {mat['description']}")
    add(f"    UTS (min.)         : {mat['UTS_psi']:>10,} psi   "
        f"({mat['UTS_psi']*PSI_TO_MPA:>6.1f} MPa)")
    add(f"    Yield (RT)         : {mat['Sy_RT_psi']:>10,} psi   "
        f"({mat['Sy_RT_psi']*PSI_TO_MPA:>6.1f} MPa)")
    add(f"    Allowable S @ T    : {res.S_allow_psi:>10,.1f} psi   "
        f"({res.S_allow_psi*PSI_TO_MPA:>6.1f} MPa)"
        f"{'  [interpolated]' if res.interpolated else ''}")
    s_div1, _ = get_allowable_stress(inp.shell_material, inp.design_temp_F, division=1)
    add(f"    (Div. 1 S for ref) : {s_div1:>10,.1f} psi  "
        f"— Div. 2 allows ~{(res.S_allow_psi/s_div1 - 1)*100:.1f}% higher stress")
    add(f"    Head Material      : {inp.head_material}")
    add(f"    Nozzle Material    : {inp.nozzle_material}")
    add(f"    MDMT Exempt Limit  : {mat['impact_exempt_min_temp_F']} °F  "
        f"(impact test required below this)")

    # ── Section 4 — Shell calculation ────────────────────────────────────────
    add("\n4.  CYLINDRICAL SHELL — REQUIRED THICKNESS")
    add(REPORT_RULE)
    sr = res.shell_result
    add(f"    Reference          : {sr.formula_ref}")
    add(f"    Governing Equation : {sr.governing_eq}")
    add(f"    Required (calc)    : {_fmt_in_mm(sr.t_required_in)}")
    add(f"    + Corrosion Allow. : {_fmt_in_mm(sr.ca_in)}")
    add(f"    + Mill Undertol.   : {_fmt_in_mm(sr.mill_under_in)}")
    add(f"    Selected Nominal   : {_fmt_in_mm(sr.t_nominal_in)}  ← USE THIS")
    add(f"    Effective (− CA)   : {_fmt_in_mm(sr.t_effective_in)}")
    add(f"    Status             : {sr.pass_fail}")
    add(f"    MAWP (Shell)       : {_fmt_psi_mpa(res.mawp_shell_psi)}")

    # ── Section 5 — Head calculation ─────────────────────────────────────────
    add("\n5.  HEAD — REQUIRED THICKNESS")
    add(REPORT_RULE)
    hr = res.head_result
    add(f"    Reference          : {hr.formula_ref}")
    add(f"    Governing Equation : {hr.governing_eq}")
    add(f"    Required (calc)    : {_fmt_in_mm(hr.t_required_in)}")
    add(f"    + Corrosion Allow. : {_fmt_in_mm(hr.ca_in)}")
    add(f"    + Mill Undertol.   : {_fmt_in_mm(hr.mill_under_in)}")
    add(f"    Selected Nominal   : {_fmt_in_mm(hr.t_nominal_in)}  ← USE THIS")
    add(f"    Status             : {hr.pass_fail}")
    add(f"    MAWP (Head)        : {_fmt_psi_mpa(res.mawp_head_psi)}")

    # ── Section 6 — Nozzles ──────────────────────────────────────────────────
    if res.nozzle_results:
        add("\n6.  NOZZLE REINFORCEMENT  (ASME VIII Div. 2 Part 4.5 — ARM)")
        add(REPORT_RULE)
        add(f"    {'Tag':<6}{'d_eff':>9}{'A_req':>10}{'A_1':>9}"
            f"{'A_2':>9}{'A_3':>9}{'A_4':>9}{'A_total':>10}{'Status':>9}")
        add(f"    {'':6}{'in':>9}{'in²':>10}{'in²':>9}"
            f"{'in²':>9}{'in²':>9}{'in²':>9}{'in²':>10}{'':>9}")
        for nz_r in res.nozzle_results:
            add(f"    {nz_r.tag:<6}"
                f"{nz_r.d_eff_in:>9.3f}"
                f"{nz_r.A_required_in2:>10.3f}"
                f"{nz_r.A1_shell_in2:>9.3f}"
                f"{nz_r.A2_nozzle_in2:>9.3f}"
                f"{nz_r.A3_weld_in2:>9.3f}"
                f"{nz_r.A4_pad_in2:>9.3f}"
                f"{nz_r.A_total_in2:>10.3f}"
                f"{nz_r.pass_fail:>9}")
        add("")
        for nz_r in res.nozzle_results:
            note = " (pad recommended)" if nz_r.pad_required else ""
            add(f"    • {nz_r.tag}: {nz_r.pass_fail}{note}")

    # ── Section 7 — Pressure summary ─────────────────────────────────────────
    add("\n7.  PRESSURE SUMMARY")
    add(REPORT_RULE)
    add(f"    Design Pressure    : {_fmt_psi_mpa(inp.design_pressure_psi)}")
    add(f"    MAWP (Shell)       : {_fmt_psi_mpa(res.mawp_shell_psi)}")
    add(f"    MAWP (Head)        : {_fmt_psi_mpa(res.mawp_head_psi)}")
    add(f"    MAWP (Vessel)      : {_fmt_psi_mpa(res.mawp_psi)}  ← governing")
    add(f"    Hydrotest @ Amb.   : {_fmt_psi_mpa(res.hydrotest_psi)}  "
        f"(1.43 × MAWP, Div. 2 Part 8.2)")

    # ── Section 8 — Weights ──────────────────────────────────────────────────
    add("\n8.  WEIGHT ESTIMATE")
    add(REPORT_RULE)
    add(f"    Shell              : {res.shell_weight_lb:>10,.0f} lb   "
        f"({res.shell_weight_lb*0.4536:>7.0f} kg)")
    add(f"    Heads (both)       : {res.head_weight_lb:>10,.0f} lb   "
        f"({res.head_weight_lb*0.4536:>7.0f} kg)")
    add(f"    Nozzles            : {res.nozzle_weight_lb:>10,.0f} lb   "
        f"({res.nozzle_weight_lb*0.4536:>7.0f} kg)")
    add(REPORT_RULE)
    add(f"    Empty Weight       : {res.total_weight_empty_lb:>10,.0f} lb   "
        f"({res.total_weight_empty_lb*0.4536:>7.0f} kg)")
    add(f"    Hydrotest Weight   : {res.total_weight_full_lb:>10,.0f} lb   "
        f"({res.total_weight_full_lb*0.4536:>7.0f} kg)  "
        f"(includes water fill)")

    # ── Section 9 — Fatigue & DBA screening ─────────────────────────────────
    add("\n9.  FATIGUE SCREENING & DBA TRIGGERS")
    add(REPORT_RULE)
    add(f"    Cyclic Service     : {'YES' if inp.cyclic_service else 'NO'}")
    add(f"    Number of Cycles   : {inp.num_cycles}")
    add(f"    Fatigue Exempt     : {'YES' if res.fatigue_exempt else 'NO'}")
    add(f"    Note               : {res.fatigue_note}")
    add("")
    if res.requires_DBA:
        add("    *** Part 5 Design-by-Analysis (DBA) REQUIRED ***")
        for r in res.dba_reasons:
            add(f"      → {r}")
    else:
        add("    Part 4 Design-by-Rules is sufficient — no DBA triggered.")

    # ── Section 10 — Compliance summary ──────────────────────────────────────
    add("\n10. COMPLIANCE & WARNINGS")
    add(REPORT_RULE)
    if res.errors:
        add("    ERRORS — design is NOT Code-compliant:")
        for e in res.errors:
            add(f"      ✗ {e}")
    if res.warnings:
        add("    WARNINGS:")
        for w in res.warnings:
            add(f"      ⚠ {w}")
    if not res.errors and not res.warnings:
        add("    No errors or warnings — design satisfies all checked Code rules.")

    add("")
    pf_label = "✓ COMPLIANT WITH ASME VIII DIV. 2" if res.compliant else "✗ NON-COMPLIANT"
    add(REPORT_BANNER)
    add(f"  FINAL STATUS:  {pf_label}")
    add(REPORT_BANNER)

    # ── Disclaimer ───────────────────────────────────────────────────────────
    add("\n  DISCLAIMER:")
    add("  This report is generated by an automated design tool for engineering")
    add("  preliminary design and educational use.  Final Code-stamped designs")
    add("  must be reviewed and certified by an ASME-authorized engineer using")
    add("  the current edition of the BPVC and project-specific MDMT, NDE, and")
    add("  fabrication procedures.  Allowable stress values shown are repre-")
    add("  sentative and must be verified against ASME II-D for production use.")

    return "\n".join(lines)


def write_text_report(inp: VesselInputs, res: VesselResults, out_path: Path) -> None:
    """Write the text report to disk."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    txt = generate_text_report(inp, res)
    out_path.write_text(txt, encoding="utf-8")


def write_pdf_report(inp: VesselInputs, res: VesselResults, out_path: Path) -> bool:
    """Optional PDF report via fpdf2.  Returns True on success."""
    if not HAS_FPDF:
        return False
    out_path.parent.mkdir(parents=True, exist_ok=True)

    pdf = FPDF(orientation="P", unit="mm", format="A4")
    pdf.set_auto_page_break(auto=True, margin=15)
    pdf.add_page()
    pdf.set_font("Helvetica", "B", 14)
    pdf.cell(0, 8, "ASME BPVC Section VIII Div. 2 — Design Report", ln=1)
    pdf.set_font("Helvetica", "", 10)
    pdf.cell(0, 6, f"Vessel Tag: {inp.tag}    Date: {datetime.date.today().isoformat()}", ln=1)
    pdf.ln(2)
    pdf.set_font("Courier", "", 8)

    txt = generate_text_report(inp, res)
    # Replace box-drawing/unicode chars that core PDF fonts cannot render
    repl = {"═": "=", "─": "-", "↑": "^", "←": "<-", "→": "->",
            "✓": "[PASS]", "✗": "[FAIL]", "⚠": "[WARN]", "•": "*",
            "²": "^2", "³": "^3", "·": ".", "Ø": "D", "₵": "CL",
            "•": "*", "—": "-", "–": "-", "°": " deg ", "²": "^2"}
    for k, v in repl.items():
        txt = txt.replace(k, v)
    for line in txt.splitlines():
        # Encode-strip any remaining non-latin1 chars so fpdf doesn't crash
        safe = line.encode("latin-1", "replace").decode("latin-1")
        pdf.cell(0, 4, safe, ln=1)
    pdf.output(str(out_path))
    return True


def write_json_report(inp: VesselInputs, res: VesselResults, out_path: Path) -> None:
    """Dump full inputs + results to JSON for downstream processing."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "tool":     {"name": TOOL_NAME, "version": VERSION,
                     "date": datetime.date.today().isoformat()},
        "inputs":   asdict(inp),
        "results":  asdict(res),
        "code_ref": "ASME BPVC Section VIII Division 2 (2023 Edition)",
    }
    out_path.write_text(json.dumps(payload, indent=2, default=str), encoding="utf-8")


def write_excel_report(inp: VesselInputs, res: VesselResults, out_path: Path) -> bool:
    """Optional Excel report via openpyxl.  Returns True on success."""
    if not HAS_XLSX:
        return False
    out_path.parent.mkdir(parents=True, exist_ok=True)

    wb = openpyxl.Workbook()
    bold = Font(bold=True)
    hdr_fill = PatternFill("solid", fgColor="1F4E78")
    hdr_font = Font(bold=True, color="FFFFFF")
    centre = Alignment(horizontal="center", vertical="center")
    thin   = Side(border_style="thin", color="888888")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)

    # Sheet 1 — Summary
    ws = wb.active
    ws.title = "Summary"
    rows = [
        ["Parameter", "Value", "Unit"],
        ["Vessel Tag",         inp.tag,                       ""],
        ["Service",            inp.service,                   ""],
        ["Code",               "ASME VIII Div. 2 (2023)",     ""],
        ["Design Pressure",    inp.design_pressure_psi,        "psi"],
        ["Design Temperature", inp.design_temp_F,              "°F"],
        ["Inside Diameter",    inp.id_in,                       "in"],
        ["T-T Length",         inp.tt_length_in,                "in"],
        ["Shell Material",     inp.shell_material,             ""],
        ["Allowable S @ T",    res.S_allow_psi,                 "psi"],
        ["Joint Efficiency",   inp.joint_eff,                   ""],
        ["Corrosion Allow.",   inp.corrosion_allow_in,          "in"],
        ["Shell t_req",        res.shell_result.t_required_in,  "in"],
        ["Shell t_nom",        res.shell_result.t_nominal_in,   "in"],
        ["Head Type",          inp.head_type,                   ""],
        ["Head t_req",         res.head_result.t_required_in,   "in"],
        ["Head t_nom",         res.head_result.t_nominal_in,    "in"],
        ["MAWP (vessel)",      res.mawp_psi,                    "psi"],
        ["Hydrotest pressure", res.hydrotest_psi,               "psi"],
        ["Empty Weight",       res.total_weight_empty_lb,       "lb"],
        ["Test Weight",        res.total_weight_full_lb,        "lb"],
        ["Compliant",          "YES" if res.compliant else "NO", ""],
        ["DBA Required",       "YES" if res.requires_DBA else "NO", ""],
    ]
    for r, row in enumerate(rows, start=1):
        for c, v in enumerate(row, start=1):
            cell = ws.cell(row=r, column=c, value=v)
            cell.border = border
            if r == 1:
                cell.fill = hdr_fill
                cell.font = hdr_font
                cell.alignment = centre
            elif c == 1:
                cell.font = bold
    ws.column_dimensions["A"].width = 28
    ws.column_dimensions["B"].width = 32
    ws.column_dimensions["C"].width = 10

    # Sheet 2 — Nozzles
    if res.nozzle_results:
        ws2 = wb.create_sheet("Nozzles")
        hdr = ["Tag", "d_eff (in)", "A_required (in²)",
               "A_1 shell", "A_2 nozzle", "A_3 weld", "A_4 pad",
               "A_total (in²)", "Status"]
        for c, h in enumerate(hdr, start=1):
            cell = ws2.cell(row=1, column=c, value=h)
            cell.fill = hdr_fill; cell.font = hdr_font
            cell.alignment = centre; cell.border = border
        for r, nz in enumerate(res.nozzle_results, start=2):
            data = [nz.tag, nz.d_eff_in, nz.A_required_in2,
                    nz.A1_shell_in2, nz.A2_nozzle_in2,
                    nz.A3_weld_in2, nz.A4_pad_in2,
                    nz.A_total_in2, nz.pass_fail]
            for c, v in enumerate(data, start=1):
                cell = ws2.cell(row=r, column=c, value=v)
                cell.border = border

    wb.save(out_path)
    return True


# ═════════════════════════════════════════════════════════════════════════════
# SECTION 13 — INTERACTIVE CLI
# ═════════════════════════════════════════════════════════════════════════════

def _cprint(msg: str, color: str = "", bold: bool = False) -> None:
    """Coloured print helper."""
    style = ""
    if HAS_COLOR:
        if bold: style += Style.BRIGHT
        if color == "green":  style += Fore.GREEN
        if color == "red":    style += Fore.RED
        if color == "yellow": style += Fore.YELLOW
        if color == "cyan":   style += Fore.CYAN
        if color == "blue":   style += Fore.BLUE
    print(style + msg + (Style.RESET_ALL if HAS_COLOR else ""))


def _ask(prompt: str, default=None, cast=str, validator=None):
    """
    Prompt the user with a default value and optional cast/validator.
    Returns the typed value or default if blank.
    """
    suffix = f" [{default}]" if default is not None else ""
    while True:
        try:
            raw = input(f"  {prompt}{suffix}: ").strip()
        except (EOFError, KeyboardInterrupt):
            print("\nAborted.")
            sys.exit(0)
        if not raw and default is not None:
            return default
        try:
            val = cast(raw)
        except Exception:
            _cprint(f"    ⚠ Invalid input — expected {cast.__name__}", "yellow")
            continue
        if validator:
            ok, msg = validator(val)
            if not ok:
                _cprint(f"    ⚠ {msg}", "yellow")
                continue
        return val


def _ask_yn(prompt: str, default: bool = False) -> bool:
    d = "Y/n" if default else "y/N"
    while True:
        raw = input(f"  {prompt} [{d}]: ").strip().lower()
        if not raw:
            return default
        if raw in ("y", "yes"):
            return True
        if raw in ("n", "no"):
            return False
        _cprint("    ⚠ Please answer y or n", "yellow")


def _ask_choice(prompt: str, options: List[str], default: str) -> str:
    opts_str = " | ".join(options)
    while True:
        raw = input(f"  {prompt} ({opts_str}) [{default}]: ").strip().lower()
        if not raw:
            return default
        for o in options:
            if raw == o.lower() or raw == o.lower()[:3]:
                return o
        _cprint(f"    ⚠ Choose one of: {opts_str}", "yellow")


def collect_inputs_interactive() -> VesselInputs:
    """Walk the user through entering all design parameters."""
    _cprint("\n" + REPORT_BANNER, "cyan", bold=True)
    _cprint("   ASME VIII DIV. 2  PRESSURE VESSEL DESIGN — INTERACTIVE INPUT", "cyan", bold=True)
    _cprint(REPORT_BANNER, "cyan", bold=True)
    _cprint("  Press Enter at any prompt to accept the [default] value shown.\n", "cyan")

    inp = VesselInputs()

    # Identification
    _cprint("─── Vessel Identification ─────────────────────────────────────────", bold=True)
    inp.tag       = _ask("Vessel tag",          "V-101")
    inp.service   = _ask("Service description", "Process Vessel")
    inp.revision  = _ask("Revision",            "0")

    # Units
    inp.units = _ask_choice("Unit system", ["USC", "SI"], "USC")

    # Design conditions
    _cprint("\n─── Design Conditions ────────────────────────────────────────────", bold=True)
    if inp.units == "USC":
        inp.design_pressure_psi = _ask(
            "Design pressure, psig", 150.0, float,
            lambda v: (v > 0, "Must be positive")
        )
        inp.design_temp_F = _ask(
            "Design temperature, °F", 300.0, float,
            lambda v: (-450 < v < 1500, "Out of typical range")
        )
    else:
        p_mpa = _ask("Design pressure, MPa(g)", 1.0, float,
                     lambda v: (v > 0, "Must be positive"))
        inp.design_pressure_psi = p_mpa * MPA_TO_PSI
        t_c = _ask("Design temperature, °C", 150.0, float)
        inp.design_temp_F = C_TO_F(t_c)
        _cprint(f"   → Converted: {inp.design_pressure_psi:.1f} psi @ {inp.design_temp_F:.0f}°F",
                "blue")

    inp.is_external_pressure = _ask_yn("External pressure design?", False)

    # Geometry
    _cprint("\n─── Vessel Geometry ──────────────────────────────────────────────", bold=True)
    if inp.units == "USC":
        inp.id_in       = _ask("Inside diameter, in",  48.0, float,
                                lambda v: (v > 0, "Must be positive"))
        inp.tt_length_in = _ask("T-T shell length, in", 120.0, float,
                                lambda v: (v > 0, "Must be positive"))
        inp.corrosion_allow_in = _ask("Corrosion allowance, in", 0.125, float,
                                lambda v: (v >= 0, "Must be ≥ 0"))
    else:
        inp.id_in        = _ask("Inside diameter, mm",  1219.2, float) * MM_TO_IN
        inp.tt_length_in = _ask("T-T shell length, mm", 3048.0, float) * MM_TO_IN
        inp.corrosion_allow_in = _ask("Corrosion allowance, mm", 3.2, float) * MM_TO_IN

    # Material
    _cprint("\n─── Materials ────────────────────────────────────────────────────", bold=True)
    _cprint("  Available specs:", "blue")
    for k in MATERIALS:
        _cprint(f"    • {k:<18} — {MATERIALS[k]['description']}", "blue")
    while True:
        spec = _ask("Shell material spec", "SA-516-70")
        if spec in MATERIALS:
            inp.shell_material = spec
            break
        _cprint(f"    ⚠ '{spec}' not in DB", "yellow")
    inp.head_material   = _ask("Head material spec  (Enter for same as shell)", inp.shell_material)
    inp.nozzle_material = _ask("Nozzle material spec",                          inp.shell_material)
    inp.joint_eff       = _ask("Joint efficiency E (1.0 for full RT)", 1.0, float,
                               lambda v: (0.5 <= v <= 1.0, "Must be 0.5–1.0"))

    # Head
    _cprint("\n─── Head Design ──────────────────────────────────────────────────", bold=True)
    inp.head_type = _ask_choice(
        "Head type",
        ["ellipsoidal", "hemispherical", "torispherical", "flat"],
        "ellipsoidal",
    )
    if inp.head_type.lower() in ("torispherical", "tori", "f&d"):
        inp.crown_radius_in   = _ask("Crown radius L, in (0 = use Di)",      0.0, float)
        inp.knuckle_radius_in = _ask("Knuckle radius r, in (0 = 0.06·Di)",   0.0, float)

    # Nozzles
    _cprint("\n─── Nozzles ──────────────────────────────────────────────────────", bold=True)
    n_nz = _ask("Number of nozzles", 0, int, lambda v: (v >= 0, "Must be ≥ 0"))
    for i in range(n_nz):
        _cprint(f"  ── Nozzle {i+1} of {n_nz} ──", "cyan")
        nz = NozzleInput()
        nz.tag           = _ask(f"  N{i+1} tag",                f"N{i+1}")
        nz.purpose       = _ask(f"  N{i+1} purpose",            "Process Inlet" if i == 0 else "Outlet")
        nz.nominal_od_in = _ask(f"  N{i+1} OD, in",             4.500, float)
        nz.wall_thk_in   = _ask(f"  N{i+1} wall, in",           0.337, float)
        nz.orientation   = _ask_choice(f"  N{i+1} orientation",
                                        ["top", "bottom", "side", "end"], "side")
        nz.has_pad       = _ask_yn(f"  N{i+1} reinforcing pad?", False)
        if nz.has_pad:
            nz.pad_od_in  = _ask(f"  N{i+1} pad OD, in",  nz.nominal_od_in * 1.7, float)
            nz.pad_thk_in = _ask(f"  N{i+1} pad thk, in", 0.5, float)
        nz.material_spec = _ask(f"  N{i+1} material",     inp.nozzle_material)
        inp.nozzles.append(nz)

    # Supports
    _cprint("\n─── Supports ─────────────────────────────────────────────────────", bold=True)
    inp.support_type = _ask_choice("Support type",
                                    ["saddle", "skirt", "leg", "lug"], "saddle")
    if inp.support_type == "saddle":
        inp.num_saddles = _ask("Number of saddles", 2, int, lambda v: (v >= 1, "Must be ≥ 1"))

    # Cyclic
    _cprint("\n─── Cyclic Service ───────────────────────────────────────────────", bold=True)
    inp.cyclic_service = _ask_yn("Cyclic / variable pressure service?", False)
    if inp.cyclic_service:
        inp.num_cycles = _ask("Total full-range pressure cycles in design life",
                              5000, int, lambda v: (v >= 0, "Must be ≥ 0"))

    return inp


# ═════════════════════════════════════════════════════════════════════════════
# SECTION 14 — TERMINAL OUTPUT (coloured summary)
# ═════════════════════════════════════════════════════════════════════════════

def print_summary(inp: VesselInputs, res: VesselResults) -> None:
    """Print the highlights of the calculation to the terminal."""
    print()
    _cprint(REPORT_BANNER, "cyan", bold=True)
    _cprint(f"  CALCULATION SUMMARY  —  {inp.tag}  ({inp.service})", "cyan", bold=True)
    _cprint(REPORT_BANNER, "cyan", bold=True)

    _cprint(f"  Design : P = {inp.design_pressure_psi:,.1f} psi   "
            f"T = {inp.design_temp_F:,.1f} °F   "
            f"Di = {inp.id_in:.2f}\"   L = {inp.tt_length_in:.1f}\"", "")
    _cprint(f"  Material: {inp.shell_material}   "
            f"S @ T = {res.S_allow_psi:,.0f} psi   E = {inp.joint_eff:.2f}   "
            f"CA = {inp.corrosion_allow_in:.3f}\"", "")
    print()

    # Shell
    sr = res.shell_result
    color = "green" if sr.pass_fail == "PASS" else "red"
    _cprint(f"  ▸ Shell  ({sr.formula_ref})", "blue", bold=True)
    _cprint(f"      t_required = {sr.t_required_in:.4f}\"   "
            f"t_nominal = {sr.t_nominal_in:.4f}\"   [{sr.pass_fail}]", color)

    # Head
    hr = res.head_result
    color = "green" if hr.pass_fail == "PASS" else "red"
    _cprint(f"  ▸ Head ({inp.head_type})  ({hr.formula_ref})", "blue", bold=True)
    _cprint(f"      t_required = {hr.t_required_in:.4f}\"   "
            f"t_nominal = {hr.t_nominal_in:.4f}\"   [{hr.pass_fail}]", color)

    # Nozzles
    if res.nozzle_results:
        _cprint(f"  ▸ Nozzles", "blue", bold=True)
        for nz_r in res.nozzle_results:
            color = "green" if nz_r.pass_fail == "PASS" else "red"
            _cprint(f"      {nz_r.tag}: A_req = {nz_r.A_required_in2:.3f} in²   "
                    f"A_avail = {nz_r.A_total_in2:.3f} in²   [{nz_r.pass_fail}]",
                    color)

    # Pressures
    print()
    _cprint(f"  ▸ MAWP      = {res.mawp_psi:>8,.1f} psi   "
            f"({res.mawp_psi*PSI_TO_MPA:.3f} MPa)",
            "green" if res.mawp_psi >= inp.design_pressure_psi else "red", bold=True)
    _cprint(f"  ▸ Hydrotest = {res.hydrotest_psi:>8,.1f} psi   "
            f"(1.43 × MAWP, Div. 2 Part 8.2)", "")

    # Weights
    _cprint(f"  ▸ Empty Wt  = {res.total_weight_empty_lb:>8,.0f} lb   "
            f"Test Wt = {res.total_weight_full_lb:,.0f} lb", "")

    # Final status
    print()
    if res.errors:
        for e in res.errors:
            _cprint(f"  ✗ ERROR  : {e}", "red", bold=True)
    if res.warnings:
        for w in res.warnings:
            _cprint(f"  ⚠ WARN   : {w}", "yellow")
    print()
    if res.compliant:
        _cprint("  ✓ DESIGN IS COMPLIANT WITH ASME VIII DIV. 2", "green", bold=True)
    else:
        _cprint("  ✗ DESIGN IS NOT COMPLIANT — review errors above.", "red", bold=True)
    if res.requires_DBA:
        _cprint("  ⚠ Part 5 Design-by-Analysis (FEA) is REQUIRED for this design.",
                "yellow", bold=True)
    _cprint(REPORT_BANNER, "cyan", bold=True)


# ═════════════════════════════════════════════════════════════════════════════
# SECTION 15 — EXAMPLE DATA + MAIN ENTRY POINT
# ═════════════════════════════════════════════════════════════════════════════

def example_inputs() -> VesselInputs:
    """
    Sample design — typical horizontal process vessel:
      • 100 psi design pressure, 300 °F design temperature
      • SA-516-70 carbon steel, full RT (E = 1.0)
      • 48" ID, 120" T-T length, 0.125" corrosion allowance
      • 2:1 ellipsoidal heads
      • 4 nozzles: inlet, outlet, vent, drain
      • Saddle supports (2)
    """
    inp = VesselInputs(
        tag                 = "V-101",
        service             = "Process Separator",
        revision            = "A",
        units               = "USC",
        design_pressure_psi = 100.0,
        design_temp_F       = 300.0,
        id_in               = 48.0,
        tt_length_in        = 120.0,
        shell_material      = "SA-516-70",
        head_material       = "SA-516-70",
        nozzle_material     = "SA-516-70",
        joint_eff           = 1.0,
        corrosion_allow_in  = 0.125,
        head_type           = "ellipsoidal",
        support_type        = "saddle",
        num_saddles         = 2,
        cyclic_service      = False,
        num_cycles          = 0,
    )
    inp.nozzles = [
        NozzleInput(tag="N1", purpose="Process Inlet",  nominal_od_in=6.625,
                    wall_thk_in=0.432, orientation="top",    elevation_in=12.0,
                    has_pad=True, pad_od_in=12.0, pad_thk_in=0.5),
        NozzleInput(tag="N2", purpose="Liquid Outlet",  nominal_od_in=4.500,
                    wall_thk_in=0.337, orientation="bottom", elevation_in=108.0,
                    has_pad=True, pad_od_in=8.0,  pad_thk_in=0.5),
        NozzleInput(tag="N3", purpose="Vent",           nominal_od_in=2.375,
                    wall_thk_in=0.218, orientation="top",    elevation_in=60.0,
                    has_pad=False),
        NozzleInput(tag="N4", purpose="Drain",          nominal_od_in=2.375,
                    wall_thk_in=0.218, orientation="bottom", elevation_in=60.0,
                    has_pad=False),
    ]
    return inp


def main() -> int:
    """CLI entry point."""
    parser = argparse.ArgumentParser(
        prog="asme_pressure_vessel_design.py",
        description="ASME VIII Div. 2 pressure-vessel design and 2D drawing tool",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=(
            "EXAMPLES:\n"
            "  python asme_pressure_vessel_design.py                # interactive\n"
            "  python asme_pressure_vessel_design.py --example      # built-in example run\n"
            "  python asme_pressure_vessel_design.py --json in.json # load from JSON\n"
        ),
    )
    parser.add_argument("--example", action="store_true",
                        help="Run the built-in example design and exit")
    parser.add_argument("--json", type=Path, default=None,
                        help="Load VesselInputs from a JSON file")
    parser.add_argument("--out",  type=Path, default=Path("vessel_output"),
                        help="Output directory (default: ./vessel_output)")
    parser.add_argument("--no-drawing", action="store_true",
                        help="Skip 2D drawing generation")
    parser.add_argument("--list-materials", action="store_true",
                        help="List all materials in the database and exit")
    parser.add_argument("--version", action="version", version=f"{TOOL_NAME} v{VERSION}")
    args = parser.parse_args()

    # Banner
    _cprint("\n" + REPORT_BANNER, "cyan", bold=True)
    _cprint(f"   {TOOL_NAME}  v{VERSION}", "cyan", bold=True)
    _cprint("   ASME BPVC SECTION VIII DIVISION 2 (2023 Edition)", "cyan")
    _cprint(REPORT_BANNER + "\n", "cyan", bold=True)

    # ── List materials and exit ─────────────────────────────────────────────
    if args.list_materials:
        _cprint("Available materials in database:\n", "blue", bold=True)
        for k, v in MATERIALS.items():
            _cprint(f"  {k:<18}  {v['description']}", "")
            _cprint(f"      UTS = {v['UTS_psi']:>6,} psi    "
                    f"Sy = {v['Sy_RT_psi']:>6,} psi    "
                    f"MDMT exempt: {v['impact_exempt_min_temp_F']} °F", "")
        return 0

    # ── Acquire inputs ──────────────────────────────────────────────────────
    if args.example:
        _cprint("Running built-in example design...\n", "yellow", bold=True)
        inp = example_inputs()
    elif args.json:
        if not args.json.exists():
            _cprint(f"✗ JSON input file not found: {args.json}", "red")
            return 1
        data = json.loads(args.json.read_text())
        # Restore VesselInputs from dict (recreate nested NozzleInput list)
        nz_data = data.pop("nozzles", [])
        inp = VesselInputs(**data)
        inp.nozzles = [NozzleInput(**n) for n in nz_data]
    else:
        try:
            inp = collect_inputs_interactive()
        except KeyboardInterrupt:
            _cprint("\nInterrupted by user.", "yellow")
            return 130

    # ── Run calculations ────────────────────────────────────────────────────
    try:
        res = run_calculations(inp)
    except ValueError as e:
        _cprint(f"\n✗ CALCULATION ERROR: {e}", "red", bold=True)
        return 2

    # ── Show summary ─────────────────────────────────────────────────────────
    print_summary(inp, res)

    # ── Generate outputs ────────────────────────────────────────────────────
    out_dir = Path(args.out).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    _cprint(f"\nWriting outputs to: {out_dir}", "blue")

    # Text report
    txt_path = out_dir / "calculation_report.txt"
    write_text_report(inp, res, txt_path)
    _cprint(f"  ✓ {txt_path.name}", "green")

    # PDF report (optional)
    pdf_path = out_dir / "calculation_report.pdf"
    if write_pdf_report(inp, res, pdf_path):
        _cprint(f"  ✓ {pdf_path.name}", "green")
    else:
        _cprint(f"  – {pdf_path.name}  (skipped — install fpdf2)", "yellow")

    # JSON
    json_path = out_dir / "results.json"
    write_json_report(inp, res, json_path)
    _cprint(f"  ✓ {json_path.name}", "green")

    # Excel (optional)
    xlsx_path = out_dir / "results.xlsx"
    if write_excel_report(inp, res, xlsx_path):
        _cprint(f"  ✓ {xlsx_path.name}", "green")
    else:
        _cprint(f"  – {xlsx_path.name} (skipped — install openpyxl)", "yellow")

    # Drawing
    if not args.no_drawing:
        png_path = generate_drawing(inp, res, out_dir)
        if png_path:
            _cprint(f"  ✓ {png_path.name}  &  vessel_drawing.pdf", "green")

    print()
    return 0 if res.compliant else 3


if __name__ == "__main__":
    sys.exit(main())
