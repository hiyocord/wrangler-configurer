#!/usr/bin/env bash
set -euo pipefail

: "${GITHUB_TOKEN:?GitHub Packages token required}"
if [[ -z "${ACTIONS_ID_TOKEN_REQUEST_URL:-}" || -z "${ACTIONS_ID_TOKEN_REQUEST_TOKEN:-}" ]]; then
  echo 'npmjs Trusted Publishing requires GitHub Actions with id-token: write.' >&2
  exit 1
fi
test -s dist/cli.mjs || { echo 'Build artifacts missing; refusing to publish.' >&2; exit 1; }

config_dir="$(mktemp -d)"
trap 'rm -rf -- "$config_dir"' EXIT

publish_registry() (
  local registry="$1" host="$2" token="${3:-}"
  unset GITHUB_TOKEN NPMJS_TOKEN NPM_TOKEN NPM_ID_TOKEN NODE_AUTH_TOKEN CHANGESETS_OUTPUT
  export npm_config_userconfig="$config_dir/$host.npmrc"
  export npm_config_registry="$registry"
  printf '@hiyocord:registry=%s\n' "$registry" > "$npm_config_userconfig"
  if [[ -n "$token" ]]; then
    # Only GitHub Packages needs an npmrc token. npmjs uses the runner's OIDC identity.
    unset ACTIONS_ID_TOKEN_REQUEST_URL ACTIONS_ID_TOKEN_REQUEST_TOKEN
    export NODE_AUTH_TOKEN="$token"
    printf '//%s/:_authToken=${NODE_AUTH_TOKEN}\n' "$host" >> "$npm_config_userconfig"
  fi
  echo "Publishing to $registry if the version is missing"
  changeset publish --no-git-tag
)

publish_registry https://npm.pkg.github.com/ npm.pkg.github.com "$GITHUB_TOKEN"
publish_registry https://registry.npmjs.org/ registry.npmjs.org

# Emit the tag event to Changesets Action only once both registries have the version.
# On retry, Changesets skips versions that are already published.
changeset git-tag
