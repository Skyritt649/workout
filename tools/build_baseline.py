"""Build seed/baseline.json (starting e1RMs) from the Dec 2026 baseline tests in lift-baseline.md.

e1RM uses RIR-adjusted Epley, the same formula the app uses: weight x (1 + (reps + rir) / 30).
A set with no RIR noted is treated as RIR 0 (plain Epley, matching lift-baseline.md).
bw lifts store total load: bodyweight x bw_fraction + added weight.

Run:  python tools/build_baseline.py
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BW = 182
GYM = "gym_dec2026"

# (exercise_id, unit, weight, reps, rir, date, bw_fraction)
TESTS = [
    # Back day, Dec 7
    ("barbell_row", "lb", 165, 6, 0, "2026-12-07", None),
    ("pull_up", "bw", 0, 16, 0, "2026-12-07", 1.0),
    ("rdl", "lb", 185, 8, 0, "2026-12-07", None),
    ("single_arm_cable_row", "pin", 9, 15, 3, "2026-12-07", None),   # "few RIR"
    ("one_arm_lat_pulldown", "pin", 12, 10, 0, "2026-12-07", None),
    ("face_pull", "pin", 9, 15, 0, "2026-12-07", None),
    ("db_curl", "lb", 35, 13, 0, "2026-12-07", None),
    ("db_shrug", "lb", 60, 16, 0, "2026-12-07", None),               # grip-limited
    ("ez_bar_curl", "lb", 40, 14, 0, "2026-12-07", None),            # pre-fatigued
    # Leg day, Dec 8
    ("back_squat", "lb", 225, 9, 0, "2026-12-08", None),
    ("bulgarian_split_squat", "lb", 35, 10, 0, "2026-12-08", None),
    ("hip_thrust", "lb", 205, 14, 0, "2026-12-08", None),
    ("calf_raise", "lb", 205, 20, 3, "2026-12-08", None),
    ("standing_cable_leg_curl", "pin", 4, 15, 0, "2026-12-08", None),
    ("cable_glute_kickback", "pin", 5, 15, 0, "2026-12-08", None),
    # Push day, Dec 11
    ("bench_press", "lb", 205, 10, 2, "2026-12-11", None),
    ("seated_ohp", "lb", 135, 6, 0, "2026-12-11", None),
    ("incline_bench", "lb", 185, 5, 0, "2026-12-11", None),
    ("cable_chest_fly", "pin", 5, 12, 0, "2026-12-11", None),
    ("cable_lateral_raise", "pin", 3, 12, 0, "2026-12-11", None),
    ("tricep_pushdown", "pin", 9, 15, 4, "2026-12-11", None),       # "go pin 11-12 next" -> was easy
    ("overhead_tricep_ext", "pin", 8, 12, 0, "2026-12-11", None),
    ("push_up", "bw", 0, 24, 0, "2026-12-11", 0.64),
    ("chin_up", "bw", 0, 11, 0, "2026-12-11", 1.0),
]

# Overrides where the raw set isn't a fair estimate.
OVERRIDES = {
    # pin 16 x 5 was too heavy (form broke); the baseline note says re-test at pin 10-11.
    "straight_arm_pulldown": ("pin", 14.0, "2026-12-07"),
}


def epley(weight: float, reps: int, rir: int) -> float:
    return weight * (1 + (reps + rir) / 30)


def main() -> None:
    out = []
    for ex, unit, w, reps, rir, date, frac in TESTS:
        load = BW * frac + w if unit == "bw" else w
        out.append(row(ex, unit, epley(load, reps, rir), date))
    for ex, (unit, e1rm, date) in OVERRIDES.items():
        out.append(row(ex, unit, e1rm, date))
    path = ROOT / "seed" / "baseline.json"
    path.write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {len(out)} estimates -> {path}")


def row(ex: str, unit: str, e1rm: float, date: str) -> dict:
    return {
        "id": f"baseline_{ex}",
        "exercise_id": ex,
        "gym_id": GYM if unit == "pin" else None,
        "e1rm": round(e1rm, 1),
        "unit": unit,
        "as_of": f"{date}T12:00:00.000Z",
        "source": "baseline",
    }


if __name__ == "__main__":
    main()
