"""Calendar constraints: holidays and configured blackout dates."""

from __future__ import annotations

from ..context import ConstraintContext
from ..models import parse_date


def define_constraints(ctx: ConstraintContext) -> None:
    model = ctx.model
    problem = ctx.problem

    blocked_dates = set(problem.holidays)

    # Optional blackout ranges in module config: [{start_date, end_date}]
    for item in problem.module_config.get("blackout_ranges", []) or []:
        try:
            start = parse_date(item["start_date"])
            end = parse_date(item["end_date"])
        except Exception:
            continue
        d = start
        while d <= end:
            blocked_dates.add(d)
            d = d.fromordinal(d.toordinal() + 1)

    if not blocked_dates:
        return

    for s_idx in range(len(problem.sessions)):
        for k in ctx.session_slot_keys.get(s_idx, []):
            slot = ctx.candidate_slots[s_idx][k]
            if slot.day in blocked_dates:
                model.Add(ctx.x[(s_idx, k)] == 0)
