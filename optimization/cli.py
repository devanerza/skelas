"""CLI entrypoint: read scheduling problem JSON from stdin, write result JSON."""

from __future__ import annotations

import json
import sys

from .solver import solve_dict


def main() -> int:
    try:
        raw = sys.stdin.read()
        data = json.loads(raw)
        result = solve_dict(data)
        sys.stdout.write(json.dumps(result))
        return 0
    except Exception as exc:  # noqa: BLE001
        sys.stdout.write(
            json.dumps(
                {
                    "status": "ERROR",
                    "error": str(exc),
                    "assignments": [],
                }
            )
        )
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
