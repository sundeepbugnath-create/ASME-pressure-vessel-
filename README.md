# ASME VIII Div. 2 Pressure Vessel Design Calculator

Professional-grade Python tool for the design and 2D engineering visualization
of cylindrical pressure vessels per **ASME BPVC Section VIII Division 2**
(2023 Edition).

> ⚠ Engineering disclaimer: this tool is intended for preliminary design and
> educational use. Final Code-stamped designs must be reviewed and certified
> by an ASME-authorized engineer using the current edition of the BPVC.

## Features

| Capability | Code Reference |
|---|---|
| Cylindrical shell thickness (thin & thick wall) | 4.3.3 |
| Hemispherical / 2:1 ellipsoidal / torispherical / flat heads | 4.3.4 – 4.3.6 |
| Nozzle reinforcement (area replacement method) | 4.5 |
| MAWP and hydrotest pressure (1.43 × MAWP) | 4.3, 8.2 |
| Weight estimate (empty + hydrotest) | — |
| Fatigue screening | 5.5.2 |
| MDMT / impact testing flags | 3.11 |
| Part 5 DBA trigger detection | 1.2.2, Part 5 |
| 2-view 2D engineering drawing | matplotlib |
| Text + PDF + JSON + Excel reports | fpdf2 / openpyxl |

## Materials (built-in DB, expandable)

SA-516-70, SA-516-60, SA-537-CL1, SA-387-11-CL2, SA-387-22-CL2,
SA-240-304, SA-240-316L, SA-240-317L, SA-240-2205.

## Usage

```bash
# Built-in example (100 psi, 300°F, SA-516-70, 48" ID, 4 nozzles)
python asme_pressure_vessel_design.py --example

# Interactive guided input
python asme_pressure_vessel_design.py

# Load saved design from JSON
python asme_pressure_vessel_design.py --json my_vessel.json

# List all materials
python asme_pressure_vessel_design.py --list-materials
```

## Install

```bash
pip install -r requirements.txt
```

All third-party libraries (matplotlib, fpdf2, openpyxl, colorama) are
optional; the script falls back gracefully if any are missing.

## Outputs (written to `./vessel_output/`)

- `vessel_drawing.png` / `.pdf` — multi-view engineering drawing with title
  block, BOM, dimensions, code references
- `calculation_report.txt` — full design report with every calculation step
- `calculation_report.pdf` — same report as PDF (if fpdf2 installed)
- `results.json` — complete inputs + results for downstream automation
- `results.xlsx` — summary spreadsheet (if openpyxl installed)

## Key Div. 2 vs. Div. 1 differences enforced

- Design factor 2.4 on UTS (Div. 2) vs. 3.5 (Div. 1) → ~33 % higher allowable S
- Hydrotest factor 1.43 × MAWP (vs. 1.30 in Div. 1)
- Joint efficiency E = 1.0 mandatory for full RT-1 welds
- Mandatory impact testing (Part 3.11) flagged for low MDMT
- Full Part 5 DBA flagged when geometry/loading is outside DBR scope

## Branch

Active development on **`claude/asme-vessel-design-tool-iljUO`**.
