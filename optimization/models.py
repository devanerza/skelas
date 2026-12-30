"""Generic scheduling input/output models (dataclasses, stdlib only).

The solver is intentionally institution-agnostic: it consumes structured
data and emits assignments. No academic-level / institution-type assumptions.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from typing import Any, Optional


def parse_date(value: Any) -> date:
    if isinstance(value, date) and not isinstance(value, datetime):
        return value
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, str):
        return datetime.fromisoformat(value.replace("Z", "+00:00")).date()
    raise ValueError(f"Unsupported date value: {value!r}")


def parse_time_minutes(value: str) -> int:
    """Convert 'HH:MM' to minutes from midnight."""
    parts = value.strip().split(":")
    if len(parts) < 2:
        raise ValueError(f"Invalid time: {value!r}")
    return int(parts[0]) * 60 + int(parts[1])


def minutes_to_time(total: int) -> str:
    return f"{total // 60:02d}:{total % 60:02d}"


@dataclass
class SessionSpec:
    id: str
    subject_id: Optional[str] = None
    group_id: Optional[str] = None
    instructor_ids: list[str] = field(default_factory=list)
    duration_minutes: int = 60
    session_type: Optional[str] = None
    delivery_mode: Optional[str] = None
    candidate_slots: Optional[list[dict]] = None  # optional explicit slots
    allowed_location_ids: Optional[list[str]] = None


@dataclass
class InstructorSpec:
    id: str
    name: str = ""
    availability: list[dict] = field(default_factory=list)
    location_ids: Optional[list[str]] = None  # eligible locations (location module)
    max_sessions: Optional[int] = None


@dataclass
class GroupSpec:
    id: str
    capacity: Optional[int] = None
    availability: list[dict] = field(default_factory=list)


@dataclass
class ResourceSpec:
    id: str
    type: str = "room"
    capacity: Optional[int] = None
    branch_id: Optional[str] = None


@dataclass
class WindowSpec:
    start_date: date
    end_date: date
    days_of_week: list[int] = field(default_factory=lambda: [1, 2, 3, 4, 5])
    start_time: str = "07:00"
    end_time: str = "21:00"
    slot_minutes: int = 30


@dataclass
class Problem:
    tenant_id: str
    window: WindowSpec
    sessions: list[SessionSpec]
    instructors: list[InstructorSpec]
    groups: list[GroupSpec]
    resources: list[ResourceSpec]
    enabled_modules: list[str]
    module_config: dict = field(default_factory=dict)
    objective_weights: dict = field(default_factory=dict)
    optimizer_mode: str = "weighted"
    preferences: dict = field(default_factory=dict)
    holidays: list[date] = field(default_factory=list)
    timeout_seconds: float = 10.0

    @staticmethod
    def from_dict(data: dict) -> "Problem":
        raw_window = data.get("scheduling_window") or {}
        days = raw_window.get("days_of_week")
        if days is None:
            days = [1, 2, 3, 4, 5]

        window = WindowSpec(
            start_date=parse_date(raw_window.get("start_date") or date.today()),
            end_date=parse_date(
                raw_window.get("end_date")
                or (date.today() + timedelta(days=30))
            ),
            days_of_week=[int(d) for d in days],
            start_time=raw_window.get("start_time", "07:00"),
            end_time=raw_window.get("end_time", "21:00"),
            slot_minutes=int(raw_window.get("slot_minutes", 30)),
        )

        sessions = []
        for s in data.get("sessions", []):
            sessions.append(
                SessionSpec(
                    id=str(s["id"]),
                    subject_id=s.get("subject_id"),
                    group_id=s.get("group_id"),
                    instructor_ids=list(s.get("instructor_ids") or []),
                    duration_minutes=int(
                        s.get("duration_minutes")
                        or s.get("durationMinutes")
                        or 60
                    ),
                    session_type=s.get("session_type") or s.get("sessionType"),
                    delivery_mode=s.get("delivery_mode") or s.get("deliveryMode"),
                    candidate_slots=s.get("candidate_slots"),
                    allowed_location_ids=s.get("allowed_location_ids"),
                )
            )

        instructors = []
        for i in data.get("instructors", []):
            instructors.append(
                InstructorSpec(
                    id=str(i["id"]),
                    name=i.get("name", ""),
                    availability=list(i.get("availability") or i.get("availabilitySlots") or []),
                    location_ids=i.get("location_ids"),
                    max_sessions=i.get("max_sessions"),
                )
            )

        groups = []
        for g in data.get("groups", []):
            groups.append(
                GroupSpec(
                    id=str(g["id"]),
                    capacity=g.get("capacity"),
                    availability=list(g.get("availability") or []),
                )
            )

        resources = []
        for r in data.get("resources", []):
            resources.append(
                ResourceSpec(
                    id=str(r["id"]),
                    type=r.get("type", "room"),
                    capacity=r.get("capacity"),
                    branch_id=r.get("branch_id"),
                )
            )

        holidays = []
        for h in data.get("holidays", []):
            holidays.append(parse_date(h))

        constraints = data.get("constraints") or {}
        enabled = constraints.get("enabled_modules") or data.get("enabled_modules")
        if enabled is None:
            enabled = [
                "instructor",
                "group",
                "room",
                "availability",
                "calendar",
                "location",
            ]

        timeout = float(
            constraints.get("timeout_seconds")
            or data.get("timeout_seconds")
            or 10.0
        )
        timeout = max(0.5, min(timeout, 60.0))

        weights = data.get("objective_weights") or data.get("objectiveWeights") or {}
        if not weights:
            weights = (data.get("preferences") or {}).get("weights") or {}

        return Problem(
            tenant_id=str(data.get("tenant_id", "unknown")),
            window=window,
            sessions=sessions,
            instructors=instructors,
            groups=groups,
            resources=resources,
            enabled_modules=list(enabled),
            module_config=constraints.get("module_config") or {},
            objective_weights=dict(weights),
            optimizer_mode=str(data.get("optimizer_mode") or "weighted").lower(),
            preferences=dict(data.get("preferences") or {}),
            holidays=holidays,
            timeout_seconds=timeout,
        )


@dataclass
class CandidateSlot:
    day: date
    start_minutes: int
    end_minutes: int

    @property
    def start_time(self) -> str:
        return minutes_to_time(self.start_minutes)

    @property
    def end_time(self) -> str:
        return minutes_to_time(self.end_minutes)

    def overlaps(self, other: "CandidateSlot") -> bool:
        if self.day != other.day:
            return False
        return self.start_minutes < other.end_minutes and other.start_minutes < self.end_minutes
