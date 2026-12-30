"""Availability constraints for instructors and groups."""

from __future__ import annotations

from ..context import ConstraintContext, is_available


def define_constraints(ctx: ConstraintContext) -> None:
    model = ctx.model
    problem = ctx.problem

    # Instructor availability (hard).
    for s_idx, session in enumerate(problem.sessions):
        for k in ctx.session_slot_keys.get(s_idx, []):
            slot = ctx.candidate_slots[s_idx][k]
            for i_idx in ctx.session_instructors(s_idx):
                instructor = problem.instructors[i_idx]
                if not is_available(
                    instructor.availability,
                    slot.day,
                    slot.start_minutes,
                    slot.end_minutes,
                ):
                    model.Add(ctx.x[(s_idx, k)] + ctx.y[(s_idx, i_idx)] <= 1)

    # Group availability (hard) - optional data.
    group_by_id = {g.id: g for g in problem.groups}
    for s_idx, session in enumerate(problem.sessions):
        if not session.group_id:
            continue
        group = group_by_id.get(session.group_id)
        if not group or not group.availability:
            continue
        for k in ctx.session_slot_keys.get(s_idx, []):
            slot = ctx.candidate_slots[s_idx][k]
            if not is_available(
                group.availability,
                slot.day,
                slot.start_minutes,
                slot.end_minutes,
            ):
                model.Add(ctx.x[(s_idx, k)] == 0)
