#!/usr/bin/env bash
set -euo pipefail

: "${GITHUB_TOKEN:?GitHub Packages token required}"
: "${NPMJS_TOKEN:?npmjs token required}"
test -s dist/cli.mjs || { echo 'Build artifacts missing; refusing to publish.' >&2; exit 1; }

config_dir="$(mktemp -d)"
trap 'rm -rf -- "$config_dir"' EXIT

publish_registry() (
  local registry="$1" host="$2" token="$3"
  export NODE_AUTH_TOKEN="$token"
  unset GITHUB_TOKEN NPMJS_TOKEN CHANGESETS_OUTPUT
  export npm_config_userconfig="$config_dir/$host.npmrc"
  export npm_config_registry="$registry"
  printf '@hiyocord:registry=%s\n//%s/:_authToken=${NODE_AUTH_TOKEN}\n' "$registry" "$host" > "$npm_config_userconfig"
  echo "Publishing to $registry if the version is missing"
  changeset publish --no-git-tag
)

publish_registry https://npm.pkg.github.com/ npm.pkg.github.com "$GITHUB_TOKEN"
publish_registry https://registry.npmjs.org/ registry.npmjs.org "$NPMJS_TOKEN"

# Emit the tag event to Changesets Action only once both registries have the version.
# On retry, Changesets skips versions that are already published.
changeset git-tag
