"""Stable V5 API facade; implementation lives in focused sibling modules."""

from .api_artifacts import write_arrow as _write_arrow
from .api_contract import (
    SERVICE_VERSION,
)
from .api_contract import (
    CapabilitySnapshot as _CapabilitySnapshot,
)
from .api_contract import (
    forward_request as _forward_request,
)
from .api_http import BROWSER_CORS_ORIGINS, create_app
from .api_service import (
    ApiJob as _ApiJob,
)
from .api_service import (
    V5ApiService,
)
from .api_v2_dataset_registry import (
    DATASET_MEDIA_TYPE,
    MAX_DATASET_BYTES,
    V6DatasetRegistry,
)
from .artifact_cache import (
    MAX_ARTIFACT_WRITER_TEMP_BYTES,
)
from .contracts import MAX_FORWARD_SAMPLES

__all__ = [
    "BROWSER_CORS_ORIGINS",
    "DATASET_MEDIA_TYPE",
    "MAX_ARTIFACT_WRITER_TEMP_BYTES",
    "MAX_DATASET_BYTES",
    "MAX_FORWARD_SAMPLES",
    "SERVICE_VERSION",
    "V5ApiService",
    "V6DatasetRegistry",
    "_ApiJob",
    "_CapabilitySnapshot",
    "_forward_request",
    "_write_arrow",
    "create_app",
]
