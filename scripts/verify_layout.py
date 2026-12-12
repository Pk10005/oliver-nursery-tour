#!/usr/bin/env python3
"""
Automated geometry & clearance verification suite for Oliver's Nursery Redesign.
Validates data/nursery_state.json against all 10 audited numbers in PROJECT_CONTEXT.md Section 7,
plus collision/scenario sanity checks across all 4 scenarios.
"""
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STATE_PATH = ROOT / "data" / "nursery_state.json"

EXPECTED_BASELINE = {
    "sofa_length_spare": 4.0,
    "sofa_to_shelf": 37.0,
    "chaise_to_shelf": 13.5,
    "chaise_shelf_y_overlap": 3.125,
    "shelf_to_crib": 24.625,
    "crib_end_to_babyletto": 18.0,
    "shelf_end_to_cutoff": 38.375,
    "nominal_entrance": 41.0,
    "estimated_entrance_pinch": 23.0,
    "coffee_table_total_side_clearance": 13.0,
}


def rects_overlap(a, b, eps=0.01):
    return (
        a["x"] < b["x"] + b["size_x"] - eps
        and a["x"] + a["size_x"] > b["x"] + eps
        and a["y"] < b["y"] + b["size_y"] - eps
        and a["y"] + a["size_y"] > b["y"] + eps
    )


def audit_scenario(room, scenario):
    f = {item["id"]: item for item in scenario["furniture"]}
    sofa = f["sofa_regular"]
    chaise = f["sofa_chaise"]
    kallax = f["kallax"]
    crib = f["crib"]
    baby = f["babyletto"]
    hemnes = f["hemnes"]
    coffee = f["coffee_table"]

    sectional_len = (chaise["y"] + chaise["size_y"]) - sofa["y"]
    sofa_to_shelf = kallax["x"] - (sofa["x"] + sofa["size_x"])
    hemnes_right = hemnes["x"] + hemnes["size_x"]
    nominal_entrance = room["back_wall_width"] - hemnes_right
    modeled_pinch = nominal_entrance - baby["size_x"]

    dx = max(0.0, baby["x"] - hemnes_right)
    dy = max(0.0, hemnes["y"] - (baby["y"] + baby["size_y"]))
    actual_diag = math.hypot(dx, dy)

    visible = [i for i in scenario["furniture"] if i.get("visible", True)]
    collisions = []
    for i in range(len(visible)):
        for j in range(i + 1, len(visible)):
            a, b = visible[i], visible[j]
            if a["group"] == "sectional" and b["group"] == "sectional":
                continue
            if rects_overlap(a, b):
                collisions.append((a["id"], b["id"]))

    return {
        "sofa_length_spare": round(room["depth_to_cutoff"] - sectional_len, 3),
        "sofa_to_shelf": round(sofa_to_shelf, 3),
        "chaise_to_shelf": round(kallax["x"] - (chaise["x"] + chaise["size_x"]), 3),
        "chaise_shelf_y_overlap": round((kallax["y"] + kallax["size_y"]) - chaise["y"], 3),
        "shelf_to_crib": round(crib["x"] - (kallax["x"] + kallax["size_x"]), 3),
        "crib_end_to_babyletto": round(baby["y"] - (crib["y"] + crib["size_y"]), 3),
        "shelf_end_to_cutoff": round(room["depth_to_cutoff"] - (kallax["y"] + kallax["size_y"]), 3),
        "nominal_entrance": round(nominal_entrance, 3),
        "estimated_entrance_pinch": round(modeled_pinch, 3),
        "actual_entry_diagonal": round(actual_diag, 2),
        "coffee_table_total_side_clearance": round(sofa_to_shelf - coffee["size_x"], 3),
        "collisions": collisions,
    }


def main():
    state = json.loads(STATE_PATH.read_text(encoding="utf-8"))
    room = state["room"]
    failures = []

    # 1. Exact check against Section 7 audited baseline
    base_res = audit_scenario(room, state["scenarios"]["baseline_5x5"])
    print("=== Baseline 5x5 Exact Clearance Audit ===")
    for k, expected in EXPECTED_BASELINE.items():
        actual = base_res[k]
        ok = abs(actual - expected) < 0.001
        status = "PASS" if ok else "FAIL"
        print(f"  [{status}] {k}: actual={actual}\" expected={expected}\"")
        if not ok:
            failures.append(f"{k}: got {actual}, expected {expected}")

    if base_res["collisions"]:
        failures.append(f"Baseline unexpected collisions: {base_res['collisions']}")

    # 2. Validate all 4 scenarios have zero static rectangle overlaps & check Scenario B removes chaise overlap
    print("\n=== Multi-Scenario Comparison ===")
    for sid, sc in state["scenarios"].items():
        res = audit_scenario(room, sc)
        print(
            f"  {sid:20s} | collisions={len(res['collisions'])} | "
            f"chaise_overlap={res['chaise_shelf_y_overlap']:+6.2f}\" | "
            f"shelf_to_crib={res['shelf_to_crib']:5.2f}\" | "
            f"entry_diag={res['actual_entry_diagonal']:5.2f}\" | "
            f"foyer_depth={res['shelf_end_to_cutoff']:5.2f}\""
        )
        if res["collisions"]:
            failures.append(f"{sid} has collisions: {res['collisions']}")

    z4 = audit_scenario(room, state["scenarios"]["zero_pinch_4x4"])
    if z4["chaise_shelf_y_overlap"] >= 0:
        failures.append(f"zero_pinch_4x4 should eliminate chaise overlap, got {z4['chaise_shelf_y_overlap']}")

    w5 = audit_scenario(room, state["scenarios"]["wide_entry_5x5"])
    if w5["actual_entry_diagonal"] < 30.0:
        failures.append(f"wide_entry_5x5 should achieve >=30\" entry diagonal, got {w5['actual_entry_diagonal']}")

    if failures:
        print("\nFAILED:")
        for err in failures:
            print(f"  - {err}")
        sys.exit(1)

    print("\nALL GEOMETRY & CLEARANCE CHECKS PASSED!")


if __name__ == "__main__":
    main()
