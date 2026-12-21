#!/usr/bin/env bash

# Skip the build only if nothing outside the Render backend changed since the
# last deployed commit. Exit 1 (build) if the comparison is unavailable.
PREV="${VERCEL_GIT_PREVIOUS_SHA:-HEAD^}"
if git diff --quiet "$PREV" HEAD -- . ':(exclude)backend/**' ':(exclude)render.yaml'; then
  exit 0
fi

exit 1
