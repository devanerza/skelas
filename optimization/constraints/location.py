"""Location constraints: instructor eligibility and location preferences."""

from __future__ import annotations

from ..context import ConstraintContext


def define_constraints(ctx: ConstraintContext) -> None:
    model = ctx.model
    problem = ctx.problem

    if not problem.resources or not problem.instructors:
        return

    # Config can override instructor eligible locations mapping.
    cfg_locations = problem.module_config.get("instructor_locations") or {}
    preferences_map = (
        problem.module_config.get("location_preferences")
        or problem.preferences.get("instructor_locations")
        or {}
    )

    for s_idx, session in enumerate(problem.sessions):
        for i_idx in ctx.session_instructors(s_idx):
            instructor = problem.instructors[i_idx]
            allowed = cfg_locations.get(instructor.id)
            if allowed is None:
                allowed = instructor.location_ids
            if allowed is not None:
                allowed_set = set(allowed)
                for r_idx in ctx.session_resources(s_idx):
                    resource = problem.resources[r_idx]
                    if resource.id not in allowed_set:
                        model.Add(
                            ctx.y[(s_idx, i_idx)] + ctx.r[(s_idx, r_idx)] <= 1
                        )

    # Soft: preferred location penalties.
    preference_terms = []
    for s_idx in range(len(problem.sessions)):
        for i_idx in ctx.session_instructors(s_idx):
            instructor = problem.instructors[i_idx]
            prefs = preferences_map.get(instructor.id)
            if prefs is None:
                continue
            if isinstance(prefs, dict):
                # higher weight = more preferred; penalize non-max / weighted cost
                max_w = max(prefs.values()) if prefs else 1
                for r_idx in ctx.session_resources(s_idx):
                    resource = problem.resources[r_idx]
                    w = prefs.get(resource.id)
                    cost = 0 if w is None else max(0, max_w - w)
                    if w is None:
                        cost = max_w
                    if cost:
                        pen = model.NewBoolVar(
                            f"locpref_{s_idx}_{i_idx}_{r_idx}"
                        )
                        model.Add(
                            pen >= ctx.y[(s_idx, i_idx)] + ctx.r[(s_idx, r_idx)] - 1
                        )
                        preference_terms.append(cost * pen)
            else:
                preferred = set(prefs)
                for r_idx in ctx.session_resources(s_idx):
                    resource = problem.resources[r_idx]
                    if resource.id not in preferred:
                        pen = model.NewBoolVar(
                            f"locpref_{s_idx}_{i_idx}_{r_idx}"
                        )
                        model.Add(
                            pen >= ctx.y[(s_idx, i_idx)] + ctx.r[(s_idx, r_idx)] - 1
                        )
                        preference_terms.append(pen)

    if preference_terms:
        ctx.add_penalty(
            "location_preference",
            sum(preference_terms),
            "Penalty for non-preferred instructor locations",
        )
