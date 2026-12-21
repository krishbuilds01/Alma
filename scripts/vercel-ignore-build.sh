#!/usr/bin/env bash

# Vercel skips builds when a commit changes only the separately deployed Render backend.
# Exit 1 to build if the comparison is unavailable (for example, the first deployment).
if git diff --quiet HEAD^ HEAD -- . ':(exclude)backend/**' ':(exclude)render.yaml'; then
  exit 0
fi

exit 1
