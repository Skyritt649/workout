"""Build the app's starting strength data from the baseline/calibration log (lift-baseline.md).

Outputs:
  seed/baseline.json             baseline e1RMs plus calibration estimates for sessions logged outside the app
  seed/calibration_factors.json  per-session calibration factors for those sessions (the app averages them
                                 with factors from in-app sessions, per the calibration rule)

e1RM uses RIR-adjusted Epley, the same formula the app uses: weight x (1 + (reps + rir) / 30).
A set with no RIR noted is treated as RIR 0 (plain Epley, matching lift-baseline.md).
bw lifts store total load: bodyweight x bw_fraction + added weight.
Strapped and unstrapped maxes are separate estimates.

Run:  python tools/build_baseline.py
"""
import json
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BW = 182
GYM = "gym_dec2026"

# (exercise_id, unit, weight, reps, rir, date, bw_fraction, strapped, note)
TESTS = [
    # Back day, Dec 7
    ("barbell_row", "lb", 165, 6, 0, "2026-12-07", None, False, ""),
    ("pull_up", "bw", 0, 16, 0, "2026-12-07", 1.0, False, ""),
    ("rdl", "lb", 185, 8, 0, "2026-12-07", None, False, ""),
    ("single_arm_cable_row", "pin", 9, 15, 3, "2026-12-07", None, False, "few RIR"),
    ("one_arm_lat_pulldown", "pin", 12, 10, 0, "2026-12-07", None, False, ""),
    ("face_pull", "pin", 9, 15, 0, "2026-12-07", None, False, ""),
    ("db_curl", "lb", 35, 13, 0, "2026-12-07", None, False, ""),
    ("db_shrug", "lb", 60, 16, 0, "2026-12-07", None, False, "grip-limited"),
    ("ez_bar_curl", "lb", 40, 14, 0, "2026-12-07", None, False, "pre-fatigued"),
    # Leg day, Dec 8
    ("back_squat", "lb", 225, 9, 0, "2026-12-08", None, False, ""),
    ("bulgarian_split_squat", "lb", 35, 10, 0, "2026-12-08", None, False, ""),
    ("hip_thrust", "lb", 205, 14, 0, "2026-12-08", None, False, ""),
    ("calf_raise", "lb", 205, 20, 3, "2026-12-08", None, False, ""),
    ("standing_cable_leg_curl", "pin", 4, 15, 0, "2026-12-08", None, False, ""),
    ("cable_glute_kickback", "pin", 5, 15, 0, "2026-12-08", None, False, ""),
    # Push day, Dec 11
    ("bench_press", "lb", 205, 10, 2, "2026-12-11", None, False, ""),
    ("seated_ohp", "lb", 135, 6, 0, "2026-12-11", None, False, ""),
    ("incline_bench", "lb", 185, 5, 0, "2026-12-11", None, False, ""),
    ("cable_chest_fly", "pin", 5, 12, 0, "2026-12-11", None, False, ""),
    ("cable_lateral_raise", "pin", 3, 12, 0, "2026-12-11", None, False, ""),
    ("tricep_pushdown", "pin", 9, 15, 4, "2026-12-11", None, False, "'go pin 11-12 next' -> was easy"),
    ("overhead_tricep_ext", "pin", 8, 12, 0, "2026-12-11", None, False, ""),
    ("push_up", "bw", 0, 24, 0, "2026-12-11", 0.64, False, ""),
    ("chin_up", "bw", 0, 11, 0, "2026-12-11", 1.0, False, ""),
    # Pull day, Dec 13
    ("conventional_deadlift", "lb", 315, 5, 0, "2026-12-13", None, True, "strapped test"),
    # Working weights stated as on-target (RIR 1-2 -> 1.5) rather than tested to failure:
    ("rdl", "lb", 205, 8, 1.5, "2026-12-13", None, True, "working weight 205 3x8 strapped"),
    ("straight_arm_pulldown", "pin", 12, 13, 1.5, "2026-12-13", None, False, "working pin 12; replaces pin 16 x 5 (form broke)"),
]

# Strapped variants with no strapped test yet: start from the unstrapped number.
DERIVED_STRAPPED = [
    ("db_shrug", "2026-12-13", "strapped shrug rated on target Dec 13; starts at the unstrapped e1RM"),
]

# Calibration ratings from sessions logged outside the app: final-set RIR -> factor
# (0 -> 0.95, 1-2 -> 1.00, 3-4 -> 1.05, 5+ -> 1.10).
# (exercise_id, strapped, date, factor, note)
CALIBRATION = [
    ("barbell_row", False, "2026-12-13", 1.00, "on target"),
    ("single_arm_cable_row", False, "2026-12-13", 1.05, "rated 'easy', assumed RIR 3-4"),
    ("face_pull", False, "2026-12-13", 1.05, "rated 'easy', assumed RIR 3-4"),
    ("db_shrug", True, "2026-12-13", 1.00, "strapped, on target"),
]


def epley(weight: float, reps: float, rir: float) -> float:
    return weight * (1 + (reps + rir) / 30)


def unit_of(ex: str) -> str:
    return next(t[1] for t in TESTS if t[0] == ex)


def est(ex, unit, e1rm, date, source, strapped, id_):
    row = {
        "id": id_,
        "exercise_id": ex,
        "gym_id": GYM if unit == "pin" else None,
        "e1rm": round(e1rm, 1),
        "unit": unit,
        "as_of": f"{date}T{'12' if source == 'baseline' else '23'}:00:00.000Z",
        "source": source,
    }
    if strapped:
        row["strapped"] = True
    return row


def main() -> None:
    # Latest test per (exercise, strapped) wins as the baseline.
    baseline: dict[tuple, dict] = {}
    for ex, unit, w, reps, rir, date, frac, strapped, _ in TESTS:
        load = BW * frac + w if unit == "bw" else w
        key = (ex, strapped)
        if key not in baseline or date >= baseline[key]["as_of"][:10]:
            id_ = f"baseline_{ex}" + ("_strapped" if strapped else "")
            baseline[key] = est(ex, unit, epley(load, reps, rir), date, "baseline", strapped, id_)
    for ex, date, _ in DERIVED_STRAPPED:
        src = baseline[(ex, False)]
        baseline[(ex, True)] = est(ex, src["unit"], src["e1rm"], date, "baseline", True, f"baseline_{ex}_strapped")

    factors = []
    grouped = defaultdict(list)
    for ex, strapped, date, factor, note in CALIBRATION:
        unit = baseline[(ex, strapped)]["unit"]
        factors.append({"exercise_id": ex, "strapped": strapped, "gym_id": GYM if unit == "pin" else None,
                        "date": date, "factor": factor, "note": note})
        grouped[(ex, strapped)].append((date, factor))

    calibrated = []
    for (ex, strapped), items in grouped.items():
        b = baseline[(ex, strapped)]
        mean = sum(f for _, f in items) / len(items)
        last = max(d for d, _ in items)
        calibrated.append(est(ex, b["unit"], b["e1rm"] * mean, last, "calibration", strapped,
                              f"cal_{ex}{'_strapped' if strapped else ''}_{last.replace('-', '')}"))

    out = list(baseline.values()) + calibrated
    (ROOT / "seed" / "baseline.json").write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")
    (ROOT / "seed" / "calibration_factors.json").write_text(json.dumps(factors, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {len(baseline)} baseline + {len(calibrated)} calibration estimates, {len(factors)} factors")
    for r in out:
        tag = " (strapped)" if r.get("strapped") else ""
        print(f"  {r['source']:<11} {r['exercise_id']}{tag}: {r['e1rm']} {r['unit']}")


if __name__ == "__main__":
    main()
