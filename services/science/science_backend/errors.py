"""Structured, fail-closed errors for the local scientific backend."""


class ScientificBackendError(Exception):
    """Base error whose message is safe to expose through the local job API."""


class ContractError(ScientificBackendError):
    """A request violates the schema or a stated physical precondition."""


class CapabilityUnavailableError(ScientificBackendError):
    """A requested scientific capability is not installed or not implemented."""


class CollisionDomainError(ScientificBackendError):
    """Finite-radius contact left the declared Newtonian validity domain."""


def contact_message(
    first_id: str,
    second_id: str,
    contact_distance_m: float,
    offset_s: float | None = None,
) -> str:
    """Say what touched, when, at which distance, and what the user can change."""

    when = "" if offset_s is None else f" {offset_s / 3600:.3g} h from the start"
    return (
        f"finite-radius contact between {first_id!r} and {second_id!r}{when}: their centres come "
        f"within {contact_distance_m / 1000:,.0f} km, the sum of both radii, where this model ends. "
        "Under their mutual gravity these orbits do not stay apart. Choose a shorter duration, "
        "remove one of the two bodies, or give them more distance."
    )


class JobCancelledError(ScientificBackendError):
    """A cooperative local job cancellation interrupted computation."""


class JobStateError(ScientificBackendError):
    """The requested operation is not valid for the job's state."""


class JobCapacityError(ScientificBackendError):
    """The bounded local job executor has no available outstanding-job slot."""


class WorkBudgetError(ScientificBackendError):
    """A valid request exceeded a deterministic scientific-work budget."""


class DatasetCapacityError(ScientificBackendError):
    """An imported dataset would exceed a declared process-memory quota."""


class DatasetTooLargeError(DatasetCapacityError):
    """One dataset or upload exceeds a per-dataset byte, sample, or node limit."""


class StoreIntegrityError(ScientificBackendError):
    """Stored research bytes no longer match their content hash: a server fault, answered as 500."""


class DatasetInUseError(ScientificBackendError):
    """A queued or running job currently retains an imported dataset."""


class ArtifactCacheCapacityError(ScientificBackendError):
    """Publishing an artifact would grow the retained cache beyond its quota."""


class ArtifactWriterCapacityError(ScientificBackendError):
    """One artifact writer exceeded its bounded temporary-file allowance."""


class ArtifactCacheOwnershipError(ScientificBackendError):
    """Another writer or cleanup process owns the artifact cache."""
