import pytest

from optimization.constraints import ModuleConfigError, validate_module_selection
from optimization.solver import solve_dict


def base_problem(**overrides):
    data = {
        "tenant_id": "tenant-1",
        "scheduling_window": {
            "start_date": "2027-01-04",  # Monday
            "end_date": "2027-01-04",
            "days_of_week": [1],
            "start_time": "08:00",
            "end_time": "10:00",
            "slot_minutes": 60,
        },
        "sessions": [
            {
                "id": "s1",
                "subject_id": "math",
                "group_id": "g1",
                "duration_minutes": 60,
            },
            {
                "id": "s2",
                "subject_id": "science",
                "group_id": "g2",
                "duration_minutes": 60,
            },
        ],
        "instructors": [{"id": "i1"}, {"id": "i2"}],
        "groups": [{"id": "g1"}, {"id": "g2"}],
        "resources": [{"id": "r1", "type": "room"}, {"id": "r2", "type": "room"}],
    }
    data.update(overrides)
    return data


def test_basic_schedule_assigns_all_sessions():
    result = solve_dict(base_problem())
    assert result["status"] in ("OPTIMAL", "FEASIBLE")
    assert len(result["assignments"]) == 2
    for assignment in result["assignments"]:
        assert assignment["instructor_id"] is not None
        assert assignment["location_id"] is not None


def test_instructor_not_double_booked():
    data = base_problem(
        instructors=[{"id": "i1"}],
        sessions=[
            {"id": "s1", "group_id": "g1", "duration_minutes": 60},
            {"id": "s2", "group_id": "g2", "duration_minutes": 60},
        ],
    )
    result = solve_dict(data)
    assert result["status"] in ("OPTIMAL", "FEASIBLE")
    assignments = result["assignments"]
    assert len(assignments) == 2
    # Different times required for same instructor
    slots = {(a["start_time"], a["end_time"]) for a in assignments}
    assert len(slots) == 2


def test_instructor_availability_respected():
    data = base_problem(
        scheduling_window={
            "start_date": "2027-01-04",
            "end_date": "2027-01-04",
            "days_of_week": [1],
            "start_time": "08:00",
            "end_time": "12:00",
            "slot_minutes": 60,
        },
        instructors=[
            {
                "id": "i1",
                "availability": [
                    {"dayOfWeek": 1, "startTime": "10:00", "endTime": "12:00"}
                ],
            }
        ],
        sessions=[
            {"id": "s1", "group_id": "g1", "duration_minutes": 60},
        ],
        groups=[{"id": "g1"}],
        resources=[{"id": "r1", "type": "room"}],
    )
    result = solve_dict(data)
    assert result["status"] in ("OPTIMAL", "FEASIBLE")
    assignment = result["assignments"][0]
    assert assignment["start_time"] == "10:00"


def test_calendar_holiday_excluded():
    data = base_problem(
        holidays=["2027-01-04"],
        sessions=[{"id": "s1", "group_id": "g1", "duration_minutes": 60}],
        groups=[{"id": "g1"}],
        resources=[{"id": "r1", "type": "room"}],
    )
    result = solve_dict(data)
    assert result["status"] == "INFEASIBLE"


def test_module_dependency_validation():
    with pytest.raises(ModuleConfigError):
        validate_module_selection(["room"])  # requires group
    ordered = validate_module_selection(["location", "instructor", "room", "group"])
    assert ordered.index("instructor") < ordered.index("location")
    assert ordered.index("room") < ordered.index("location")


def test_room_capacity_hard_constraint():
    data = base_problem(
        sessions=[{"id": "s1", "group_id": "g1", "duration_minutes": 60}],
        groups=[{"id": "g1", "capacity": 30}],
        resources=[
            {"id": "small", "type": "room", "capacity": 10},
            {"id": "big", "type": "room", "capacity": 40},
        ],
    )
    result = solve_dict(data)
    assert result["status"] in ("OPTIMAL", "FEASIBLE")
    assert result["assignments"][0]["location_id"] == "big"


def test_lexicographic_optimization():
    data = base_problem(
        optimizer_mode="lexicographic",
        preferences={"objective_order": ["workload_balance"]},
        sessions=[
            {"id": "s1", "group_id": "g1", "duration_minutes": 60},
            {"id": "s2", "group_id": "g2", "duration_minutes": 60},
        ],
    )
    result = solve_dict(data)
    assert result["status"] in ("OPTIMAL", "FEASIBLE")
    assert "workload_balance" in result["objective_values"]


def test_online_delivery_uses_online_resource_or_none():
    data = base_problem(
        sessions=[
            {
                "id": "s1",
                "group_id": "g1",
                "duration_minutes": 60,
                "delivery_mode": "online",
            }
        ],
        groups=[{"id": "g1"}],
        resources=[{"id": "room1", "type": "room"}],
    )
    result = solve_dict(data)
    assert result["status"] in ("OPTIMAL", "FEASIBLE")
    assert result["assignments"][0]["location_id"] is None
