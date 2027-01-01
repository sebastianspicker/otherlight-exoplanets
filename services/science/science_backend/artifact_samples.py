"""Bounded, readable view of a published radial-velocity artifact."""

from __future__ import annotations

from typing import Any

from .api_artifacts import arrow_modules, arrow_schema
from .artifact_store import VerifiedArtifact

MAX_SAMPLE_ROWS = 4_096


def read_artifact_samples(
    artifact: VerifiedArtifact, artifact_id: str
) -> dict[str, Any] | None:
    """Return at most ``MAX_SAMPLE_ROWS`` evenly spaced rows plus the last one.

    The rows come from the descriptor whose digest was just verified. ``None`` means that
    the file is not a radial-velocity artifact.
    """

    with artifact.file as source:
        pa, ipc = arrow_modules()
        try:
            table = ipc.open_file(pa.PythonFile(source, mode="r")).read_all()
        except pa.ArrowException, OSError:
            return None
        if not table.schema.equals(arrow_schema(pa)):
            return None
        row_count = table.num_rows
        stride = max(1, -(-row_count // MAX_SAMPLE_ROWS))
        rows = list(range(0, row_count, stride))
        if rows and rows[-1] != row_count - 1:
            rows.append(row_count - 1)
        selected = table.take(pa.array(rows, type=pa.int64()))
        return {
            "artifactId": artifact_id,
            "rowCount": row_count,
            "stride": stride,
            "timeOffsetSec": selected.column(0).to_pylist(),
            "radialVelocityMps": selected.column(1).to_pylist(),
        }
