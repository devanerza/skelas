"""Shared solver context and helpers for constraint modules."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Optional

from ortools.sat.python import cp_model

from .models import Problem, parse_date


def js_day_of_week(d) -> int:
    """Convert python date to 0=Sunday .. 6=Saturday."""
    return (d.weekday() + 1) % 7


def time_to_minutes(value: str) -> int:
    parts = value.split(":")
    return int(parts[0]) * 60 + int(parts[1])


def is_available(availability: list[dict], day, start_min: int, end_min: int) -> bool:
    """Check whether [start_min, end_min) falls inside any availability entry.

    An empty availability list means "no restriction".
    """
    if not availability:
        return True
    dow = js_day_of_week(day)
    for entry in availability:
        if entry.get("isAvailable") is False or entry.get("is_available") is False:
            continue
        entry_date = entry.get("date")
        entry_dow = entry.get("dayOfWeek", entry.get("day_of_week"))
        matches = False
        if entry_date:
            try:
                matches = parse_date(entry_date) == day
            except Exception:
                matches = False
        elif entry_dow is not None:
            matches = int(entry_dow) == dow
        else:
            matches = True
        if not matches:
            continue
        avail_start = time_to_minutes(
            entry.get("startTime") or entry.get("start_time") or "00:00"
        )
        avail_end = time_to_minutes(
            entry.get("endTime") or entry.get("end_time") or "23:59"
        )
        if start_min >= avail_start and end_min <= avail_end:
            return True
    return False


@dataclass
class SoftPenalty:
    key: str
    expr: Any
    description: str = ""


@dataclass
class ConstraintContext:
    model: cp_model.CpModel
    problem: Problem
    candidate_slots: list[list[Any]]  # per session list of CandidateSlot
    x: dict[tuple[int, int], cp_model.IntVar]  # (session idx, slot key) -> bool
    y: dict[tuple[int, int], cp_model.IntVar]  # (session idx, instructor idx) -> bool
    r: dict[tuple[int, int], cp_model.IntVar]  # (session idx, resource idx) -> bool
    instructor_index: dict[str, int]
    resource_index: dict[str, int]
    group_index: dict[str, int]
    penalties: list[SoftPenalty] = field(default_factory=list)
    session_slot_keys: dict[int, list[int]] = field(default_factory=dict)

    def session_instructors(self, s_idx: int) -> list[int]:
        return [i for (s, i) in self.y if s == s_idx]

    def session_resources(self, s_idx: int) -> list[int]:
        return [r for (s, r) in self.r if s == s_idx]

    def add_penalty(self, key: str, expr: Any, description: str = "") -> None:
        self.penalties.append(SoftPenalty(key=key, expr=expr, description=description))

    def forbid_overlap(
        self,
        s1: int,
        k1: int,
        s2: int,
        k2: int,
        indicators: list[Optional[cp_model.IntVar]],
    ) -> None:
        """Disallow x[s1,k1] & x[s2,k2] & all indicators being true.

        `indicators` are bool vars representing usage of the same shared
        resource; None entries are ignored. If indicator list is empty the two
        sessions simply cannot overlap in time.
        """
        active = [v for v in indicators if v is not None]
        if len(active) == 0:
            self.model.Add(self.x[(s1, k1)] + self.x[(s2, k2)] <= 1)
        else:
            self.model.Add(
                self.x[(s1, k1)] + self.x[(s2, k2)] + sum(active) <= 1 + len(active)
            )

    def no_overlap_overlapping_sessions(
        self,
        session_idxs: list[int],
        indicator_for,
    ) -> None:
        """Apply pairwise overlap constraints over the given sessions.

        indicator_for(session_idx) returns a list of indicator variables that
        must ALL be true for the resource to be used by that session (typically
        [y(s,i)] or [r(s,res)]).
        """
        for a in range(len(session_idxs)):
            s1 = session_idxs[a]
            ind1 = indicator_for(s1)
            for b in range(a + 1, len(session_idxs)):
                s2 = session_idxs[b]
                ind2 = indicator_for(s2)
                for k1 in self.session_slot_keys.get(s1, []):
                    slot1 = self.candidate_slots[s1][k1]
                    for k2 in self.session_slot_keys.get(s2, []):
                        slot2 = self.candidate_slots[s2][k2]
                        if not slot1.overlaps(slot2):
                            continue
                        # same resource assignment required; combine indicators
                        self.forbid_overlap(s1, k1, s2, k2, ind1 + ind2)
