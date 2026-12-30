"""Instructor constraints: assignment, no double-booking, workload balance."""

from __future__ import annotations

from ortools.sat.python import cp_model

from ..context import ConstraintContext


def define_constraints(ctx: ConstraintContext) -> None:
    model = ctx.model
    problem = ctx.problem

    if not problem.instructors:
        return

    # Exactly one instructor per session when an instructor is provided.
    for s_idx in range(len(problem.sessions)):
        vars_ = [ctx.y[(s_idx, i)] for i in ctx.session_instructors(s_idx)]
        if vars_:
            model.AddExactlyOne(vars_)
        else:
            model.Add(0 == 1)

    # No instructor double-booked on overlapping sessions.
    for i_idx in range(len(problem.instructors)):
        sessions = [
            s for s in range(len(problem.sessions)) if (s, i_idx) in ctx.y
        ]
        ctx.no_overlap_overlapping_sessions(
            sessions, lambda s, i_idx=i_idx: [ctx.y[(s, i_idx)]]
        )

    # Max sessions per instructor (hard, if specified in input).
    for i_idx, instructor in enumerate(problem.instructors):
        if instructor.max_sessions is not None:
            model.Add(
                sum(
                    ctx.y[(s, i_idx)]
                    for s in range(len(problem.sessions))
                    if (s, i_idx) in ctx.y
                )
                <= int(instructor.max_sessions)
            )

    # Soft: balance workload across instructors (max load - min load).
    if len(problem.instructors) > 1:
        loads = []
        for i_idx in range(len(problem.instructors)):
            terms = [
                ctx.y[(s, i_idx)]
                for s in range(len(problem.sessions))
                if (s, i_idx) in ctx.y
            ]
            loads.append(sum(terms) if terms else 0)
        max_load = model.NewIntVar(0, len(problem.sessions), "instr_max_load")
        min_load = model.NewIntVar(0, len(problem.sessions), "instr_min_load")
        model.AddMaxEquality(max_load, loads)
        model.AddMinEquality(min_load, loads)
        ctx.add_penalty(
            "workload_balance",
            max_load - min_load,
            "Difference between most and least loaded instructor",
        )
