"""Modular constraint registry.

Modules can be enabled/disabled per tenant. Dependencies are validated
before the solver builds the model.
"""

from __future__ import annotations

from typing import Callable

from . import availability, calendar, group, instructor, location, room

# name -> module dict with "define_constraints" and "dependencies"
MODULES: dict[str, dict] = {
    "instructor": {
        "define_constraints": instructor.define_constraints,
        "dependencies": [],
    },
    "group": {
        "define_constraints": group.define_constraints,
        "dependencies": [],
    },
    "room": {
        "define_constraints": room.define_constraints,
        "dependencies": ["group"],
    },
    "availability": {
        "define_constraints": availability.define_constraints,
        "dependencies": ["instructor"],
    },
    "calendar": {
        "define_constraints": calendar.define_constraints,
        "dependencies": [],
    },
    "location": {
        "define_constraints": location.define_constraints,
        "dependencies": ["instructor", "room"],
    },
}

DEFAULT_MODULES = list(MODULES.keys())


class ModuleConfigError(ValueError):
    """Raised when tenant constraint module configuration is invalid."""


def validate_module_selection(enabled: list[str]) -> list[str]:
    """Validate module names and dependency closure.

    Returns modules in dependency order (dependencies first).
    Raises ModuleConfigError when an unknown module is requested or a
    dependency is missing.
    """
    selected = list(dict.fromkeys(enabled))  # preserve order, dedupe
    for name in selected:
        if name not in MODULES:
            raise ModuleConfigError(f"Unknown constraint module: {name}")

    missing: dict[str, list[str]] = {}
    for name in selected:
        deps = MODULES[name]["dependencies"]
        absent = [d for d in deps if d not in selected]
        if absent:
            missing[name] = absent
    if missing:
        details = ", ".join(f"{k} requires {v}" for k, v in missing.items())
        raise ModuleConfigError(f"Missing module dependencies: {details}")

    ordered: list[str] = []
    seen: set[str] = set()

    def visit(name: str) -> None:
        if name in seen:
            return
        for dep in MODULES[name]["dependencies"]:
            visit(dep)
        seen.add(name)
        ordered.append(name)

    for name in selected:
        visit(name)
    return ordered
