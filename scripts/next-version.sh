#!/usr/bin/env bash
# Prints the next semver (without "v") based on Conventional Commits since the
# last v* tag. Prints nothing if no commit warrants a release.
#
#   feat!: / fix!: / BREAKING CHANGE:  -> major
#   feat:                              -> minor
#   fix: / perf:                       -> patch
#   anything else                      -> no release
#
# With no v* tag yet, only a breaking change releases, and it releases 1.0.0.
# feat/fix commits before then don't release.
set -euo pipefail

last_tag="$(git describe --tags --abbrev=0 --match 'v[0-9]*' 2>/dev/null || true)"
if [ -n "$last_tag" ]; then
  range="$last_tag..HEAD"
  version="${last_tag#v}"
else
  range="HEAD"
  version="0.0.0"
fi

IFS=. read -r major minor patch <<<"$version"

bump=0 # 0 none, 1 patch, 2 minor, 3 major
while IFS= read -r -d $'\x1e' commit; do
  commit="${commit#$'\n'}" # git log puts a newline between entries
  subject="${commit%%$'\n'*}"
  if [[ "$subject" =~ ^[a-z]+(\([^\)]*\))?!: ]] || grep -qE '^BREAKING[ -]CHANGE:' <<<"$commit"; then
    bump=3
  elif [[ "$subject" =~ ^feat(\([^\)]*\))?: ]]; then
    (( bump < 2 )) && bump=2
  elif [[ "$subject" =~ ^(fix|perf)(\([^\)]*\))?: ]]; then
    (( bump < 1 )) && bump=1
  fi
done < <(git log "$range" --format='%B%x1e')

if [ -z "$last_tag" ]; then
  (( bump == 3 )) && echo "1.0.0"
  exit 0
fi

case $bump in
  3) echo "$((major + 1)).0.0" ;;
  2) echo "$major.$((minor + 1)).0" ;;
  1) echo "$major.$minor.$((patch + 1))" ;;
  0) ;;
esac
