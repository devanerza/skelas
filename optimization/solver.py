"""Generic CP-SAT scheduling solver.

Institution-agnostic: consumes a Problem and emits assignments.
"""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from ortools.sat.python import cp_model

from .constraints import MODULES, validate_module_selection
from .context import ConstraintContext, js_day_of_week
from .models import (
    CandidateSlot,
    Problem,
    minutes_to_time,
    parse_date,
    parse_time_minutes,
)


def build_candidate_slots(problem: Problem) -> list[list[CandidateSlot]]:
    window = problem.window
    all_slots: list[list[CandidateSlot]] = []

    for session in problem.sessions:
        if session.candidate_slots is not None:
            slots = []
            for raw in session.candidate_slots:
                day = parse_date(raw.get("date") or raw.get("day"))
                start = (
                    int(raw["start_minutes"])
                    if raw.get("start_minutes") is not None
                    else parse_time_minutes(raw["start_time"])
                )
                if raw.get("end_minutes") is not None:
                    end = int(raw["end_minutes"])
                elif raw.get("end_time"):
                    end = parse_time_minutes(raw["end_time"])
                else:
                    end = start + session.duration_minutes
                slots.append(CandidateSlot(day=day, start_minutes=start, end_minutes=end))
            all_slots.append(slots)
            continue

        slots = []
        day = window.start_date
        window_start = parse_time_minutes(window.start_time)
        window_end = parse_time_minutes(window.end_time)
        step = max(1, window.slot_minutes)
        while day <= window.end_date:
            if js_day_of_week(day) in window.days_of_week:
                start = window_start
                while start + session.duration_minutes <= window_end:
                    slots.append(
                        CandidateSlot(
                            day=day,
                            start_minutes=start,
                            end_minutes=start + session.duration_minutes,
                        )
                    )
                    start += step
            day += timedelta(days=1)
        all_slots.append(slots)

    return all_slots


def solve(problem: Problem) -> dict[str, Any]:
    ordered_modules = validate_module_selection(problem.enabled_modules)
    candidate_slots = build_candidate_slots(problem)

    if any(len(slots) == 0 for slots in candidate_slots):
        return {
            "status": "INFEASIBLE",
            "tenant_id": problem.tenant_id,
            "assignments": [],
            "objective_value": None,
            "reason": "A session has no candidate time slots",
            "enabled_modules": ordered_modules,
        }

    model = cp_model.CpModel()

    instructor_index = {ins.id: idx for idx, ins in enumerate(problem.instructors)}
    resource_index = {res.id: idx for idx, res in enumerate(problem.resources)}
    group_index = {g.id: idx for idx, g in enumerate(problem.groups)}

    x: dict[tuple[int, int], cp_model.IntVar] = {}
    session_slot_keys: dict[int, list[int]] = {}
    for s_idx, slots in enumerate(candidate_slots):
        keys = []
        for k_idx in range(len(slots)):
            var = model.NewBoolVar(f"x_{s_idx}_{k_idx}")
            x[(s_idx, k_idx)] = var
            keys.append(k_idx)
        session_slot_keys[s_idx] = keys
        model.AddExactlyOne([x[(s_idx, k)] for k in keys])

    y: dict[tuple[int, int], cp_model.IntVar] = {}
    for s_idx, session in enumerate(problem.sessions):
        if not problem.instructors:
            continue
        if session.instructor_ids:
            eligible = [
                instructor_index[i]
                for i in session.instructor_ids
                if i in instructor_index
            ]
        else:
            eligible = list(range(len(problem.instructors)))
        for i_idx in eligible:
            y[(s_idx, i_idx)] = model.NewBoolVar(f"y_{s_idx}_{i_idx}")

    r: dict[tuple[int, int], cp_model.IntVar] = {}
    if problem.resources:
        for s_idx in range(len(problem.sessions)):
            for r_idx in range(len(problem.resources)):
                r[(s_idx, r_idx)] = model.NewBoolVar(f"r_{s_idx}_{r_idx}")

    ctx = ConstraintContext(
        model=model,
        problem=problem,
        candidate_slots=candidate_slots,
        x=x,
        y=y,
        r=r,
        instructor_index=instructor_index,
        resource_index=resource_index,
        group_index=group_index,
        session_slot_keys=session_slot_keys,
    )

    for name in ordered_modules:
        MODULES[name]["define_constraints"](ctx)

    # Build objective penalties (grouped by key to support both modes).
    penalties_by_key: dict[str, list[Any]] = {}
    for penalty in ctx.penalties:
        penalties_by_key.setdefault(penalty.key, []).append(penalty.expr)

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = problem.timeout_seconds
    solver.parameters.num_search_workers = 1

    objective_values: dict[str, float] = {}
    mode = problem.optimizer_mode

    if mode == "lexicographic" and penalties_by_key:
        order = (
            problem.preferences.get("objective_order")
            or list(problem.objective_weights.keys())
            or sorted(penalties_by_key.keys())
        )
        ordered_keys = [k for k in order if k in penalties_by_key]
        for k in penalties_by_key:
            if k not in ordered_keys:
                ordered_keys.append(k)

        last_status = None
        for key in ordered_keys:
            expr = sum(penalties_by_key[key])
            model.Minimize(expr)
            last_status = solver.Solve(model)
            if last_status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
                break
            value = int(round(solver.ObjectiveValue()))
            objective_values[key] = float(value)
            model.Add(expr <= value)
        status = last_status
    else:
        if penalties_by_key:
            weights = problem.objective_weights or {}
            weighted_terms = []
            for key, exprs in penalties_by_key.items():
                if weights:
                    w = float(weights.get(key, 0.0))
                else:
                    w = 1.0
                if w == 0:
                    continue
                weighted_terms.append(w * sum(exprs))
            if weighted_terms:
                model.Minimize(sum(weighted_terms))

        status = solver.Solve(model)

    status_name = solver.StatusName(status)

    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return {
            "status": status_name,
            "tenant_id": problem.tenant_id,
            "assignments": [],
            "objective_value": None,
            "objective_values": objective_values,
            "enabled_modules": ordered_modules,
            "solver": {
                "wall_time_ms": int(solver.WallTime() * 1000),
                "duty": status_name,
            },
        }

    assignments = []
    for s_idx, session in enumerate(problem.sessions):
        chosen_k = None
        for k in session_slot_keys[s_idx]:
            if solver.Value(x[(s_idx, k)]) == 1:
                chosen_k = k
                break
        if chosen_k is None:
            continue
        slot = candidate_slots[s_idx][chosen_k]
        chosen_instructor = None
        for (s, i_idx), var in y.items():
            if s == s_idx and solver.Value(var) == 1:
                chosen_instructor = problem.instructors[i_idx].id
                break
        chosen_location = None
        for (s, r_idx), var in r.items():
            if s == s_idx and solver.Value(var) == 1:
                chosen_location = problem.resources[r_idx].id
                break
        assignments.append(
            {
                "session_id": session.id,
                "subject_id": session.subject_id,
                "group_id": session.group_id,
                "date": slot.day.isoformat(),
                "day_of_week": js_day_of_week(slot.day),
                "start_time": minutes_to_time(slot.start_minutes),
                "end_time": minutes_to_time(slot.end_minutes),
                "duration_minutes": session.duration_minutes,
                "instructor_id": chosen_instructor,
                "location_id": chosen_location,
                "session_type": session.session_type,
                "delivery_mode": session.delivery_mode,
            }
        )

    objective_value = None
    if mode != "lexicographic" and penalties_by_key:
        objective_value = float(solver.ObjectiveValue())

    return {
        "status": status_name,
        "tenant_id": problem.tenant_id,
        "assignments": assignments,
        "objective_value": objective_value,
        "objective_values": objective_values,
        "enabled_modules": ordered_modules,
        "solver": {
            "wall_time_ms": int(solver.WallTime() * 1000),
            "conflicts": solver.NumConflicts(),
            "branches": solver.NumBranches(),
        },
    }


def solve_dict(data: dict) -> dict:
    problem = Problem.from_dict(data)
    return solve(problem)
