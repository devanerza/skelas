"""Learning group constraints: no overlapping sessions for the same group."""

from __future__ import annotations

from ..context import ConstraintContext


def define_constraints(ctx: ConstraintContext) -> None:
    groups: dict[str, list[int]] = {}
    for s_idx, session in enumerate(ctx.problem.sessions):
        if session.group_id:
            groups.setdefault(session.group_id, []).append(s_idx)

    for _, session_idxs in groups.items():
        # Same group cannot attend two overlapping sessions.
        ctx.no_overlap_overlapping_sessions(session_idxs, lambda s: [])
