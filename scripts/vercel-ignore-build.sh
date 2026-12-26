#!/usr/bin/env bash

# Skip the build only if nothing outside the separately deployed Render backend
# changed since the last deployed commit. Exit 1 (build) if the comparison SHA
# is unavailable or invalid (e.g. first deployment / shallow clone).
PREV="${VERCEL_GIT_PREVIOUS_SHA:-HEAD^}"
if ! git rev-parse --verify --quiet "$PREV^{commit}" >/dev/null; then
  exit 1
fi
if git diff --quiet "$PREV" HEAD -- . ':(exclude)backend/**' ':(exclude)render.yaml'; then
  exit 0
fi

exit 1
