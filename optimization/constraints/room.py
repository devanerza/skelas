"""Room/resource constraints: assignment, capacity, no double-booking."""

from __future__ import annotations

from ..context import ConstraintContext


def define_constraints(ctx: ConstraintContext) -> None:
    model = ctx.model
    problem = ctx.problem

    if not problem.resources:
        return

    group_capacity = {g.id: g.capacity for g in problem.groups}
    resource_by_idx = problem.resources

    # Decide eligible resources per session, handling delivery mode generically.
    eligible_by_session: dict[int, list[int]] = {}
    for s_idx, session in enumerate(problem.sessions):
        r_vars = ctx.session_resources(s_idx)
        eligible: list[int] = []
        mode = (session.delivery_mode or "").lower()
        for r_idx in r_vars:
            resource = resource_by_idx[r_idx]
            rtype = (resource.type or "").lower()

            if session.allowed_location_ids is not None:
                if resource.id not in session.allowed_location_ids:
                    model.Add(ctx.r[(s_idx, r_idx)] == 0)
                    continue

            if mode == "online":
                # Online sessions may use online-typed resources only; if none
                # exist the session can be scheduled without a physical room.
                if rtype == "online":
                    eligible.append(r_idx)
                else:
                    model.Add(ctx.r[(s_idx, r_idx)] == 0)
                continue

            if rtype == "online":
                model.Add(ctx.r[(s_idx, r_idx)] == 0)
                continue

            # Room capacity constraint (hard): room capacity >= group capacity.
            g_cap = group_capacity.get(session.group_id) if session.group_id else None
            if g_cap is not None and resource.capacity is not None:
                if resource.capacity < g_cap:
                    model.Add(ctx.r[(s_idx, r_idx)] == 0)
                    continue

            eligible.append(r_idx)

        eligible_by_session[s_idx] = eligible

    for s_idx, session in enumerate(problem.sessions):
        eligible = eligible_by_session.get(s_idx, [])
        mode = (session.delivery_mode or "").lower()
        if eligible:
            model.AddExactlyOne([ctx.r[(s_idx, r)] for r in eligible])
        elif mode != "online":
            # Non-online session requires a room but none is eligible.
            # Only fail when resources were actually supplied.
            model.Add(0 == 1)

    # No double booking per resource.
    for r_idx in range(len(problem.resources)):
        sessions = [
            s for s in range(len(problem.sessions)) if (s, r_idx) in ctx.r
        ]
        ctx.no_overlap_overlapping_sessions(
            sessions, lambda s, r_idx=r_idx: [ctx.r[(s, r_idx)]]
        )

    # Soft: avoid wasting large rooms when group capacity is known.
    waste_terms = []
    for s_idx, session in enumerate(problem.sessions):
        g_cap = group_capacity.get(session.group_id) if session.group_id else None
        if g_cap is None:
            continue
        for r_idx in eligible_by_session.get(s_idx, []):
            cap = problem.resources[r_idx].capacity
            if cap is None:
                continue
            waste = max(0, int(cap) - int(g_cap))
            if waste > 0:
                waste_terms.append(waste * ctx.r[(s_idx, r_idx)])
    if waste_terms:
        ctx.add_penalty(
            "room_capacity_waste",
            sum(waste_terms),
            "Unused excess room capacity",
        )
