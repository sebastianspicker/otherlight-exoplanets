"""Minimal RFC 8785/JCS serializer for validated scientific JSON values."""

from __future__ import annotations

import json
from math import isfinite
from typing import Any


def _number(value: int | float) -> str:
    number = float(value)
    if not isfinite(number):
        raise ValueError("canonical JSON does not support non-finite numbers")
    if number == 0:
        return "0"

    # repr gives the shortest round-trip digits, as ECMAScript does; parsing it
    # directly is several times faster than going through Decimal.
    mantissa, _, exponent = repr(abs(number)).partition("e")
    whole, _, fraction = mantissa.partition(".")
    digits = (whole + fraction).lstrip("0")
    sign = "-" if number < 0 else ""
    return sign + _render_digits(digits, int(exponent or 0) - len(fraction))


def _render_digits(digits: str, exponent: int) -> str:
    """Renders the value digits * 10**exponent in ECMAScript Number-to-String form."""

    stripped = digits.rstrip("0")
    exponent += len(digits) - len(stripped)
    digits = stripped
    decimal_position = len(digits) + exponent

    if -5 <= decimal_position <= 21:
        if decimal_position <= 0:
            rendered = f"0.{('0' * -decimal_position)}{digits}"
        elif decimal_position >= len(digits):
            rendered = digits + "0" * (decimal_position - len(digits))
        else:
            rendered = f"{digits[:decimal_position]}.{digits[decimal_position:]}"
        return rendered

    scientific_exponent = decimal_position - 1
    mantissa = digits[0] if len(digits) == 1 else f"{digits[0]}.{digits[1:]}"
    exponent_sign = "+" if scientific_exponent >= 0 else ""
    return f"{mantissa}e{exponent_sign}{scientific_exponent}"


def _key_order(value: str) -> bytes:
    return value.encode("utf-16-be")


def canonical_json(value: Any) -> str:
    """Serialize one I-JSON value, encoding Python lists and tuples as arrays."""

    if value is None:
        return "null"
    if value is True:
        return "true"
    if value is False:
        return "false"
    if isinstance(value, (int, float)):
        return _number(value)
    if isinstance(value, str):
        return json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    if isinstance(value, (list, tuple)):
        return "[" + ",".join(canonical_json(entry) for entry in value) + "]"
    if isinstance(value, dict):
        if not all(isinstance(key, str) for key in value):
            raise TypeError("canonical JSON object keys must be strings")
        entries = (
            f"{canonical_json(key)}:{canonical_json(value[key])}"
            for key in sorted(value, key=_key_order)
        )
        return "{" + ",".join(entries) + "}"
    raise TypeError("canonical JSON supports only JSON values")
