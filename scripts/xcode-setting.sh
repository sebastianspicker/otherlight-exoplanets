#!/usr/bin/env bash
# Sourced by the Apple release scripts and workflows: the Xcode project is the one source of
# the app's version and build number, so no script repeats them as literals.

# Prints the single value of build setting $2 in project.pbxproj $1; fails if it is missing or
# differs between configurations.
xcode_setting() {
  local values
  values="$(sed -n "s/.*[{ ;]$2 = \([^;]*\);.*/\1/p" "$1" | sort -u)"
  if [[ -z "$values" || "$values" == *$'\n'* ]]; then
    echo "Expected one $2 in $1, found: ${values:-none}" >&2
    return 65
  fi
  printf '%s\n' "$values"
}
