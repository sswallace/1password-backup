#!/bin/bash
# Maintainer-only repository setup; ordinary users just open emergency-viewer.html.
# Copies application source to the configured checkout and publishes it to GitHub.
# Review the destination and remote below before running this helper.
set -euo pipefail
source_dir="$(cd "$(dirname "$0")/.." && pwd)"
destination="/Users/ssw/Documents/GitHub/1password-backup"
remote="https://github.com/sswallace/1password-backup.git"
if [ -e "$destination" ]; then
  printf '%s\n' "Destination already exists: $destination" "No files were changed. Open that folder and reconcile it before installing."
  exit 1
fi
files=(.gitignore README.md FORMAT.md SECURITY.md package.json emergency-viewer.html)
mkdir -p "$destination/src" "$destination/scripts" "$destination/tests"
for name in "${files[@]}"; do cp "$source_dir/$name" "$destination/$name"; done
cp "$source_dir"/src/*.js "$source_dir"/src/*.css "$source_dir"/src/*.html "$destination/src/"
cp "$source_dir"/scripts/*.mjs "$source_dir"/scripts/*.sh "$destination/scripts/"
cp "$source_dir"/tests/*.mjs "$destination/tests/"
cd "$destination"
git init -b main
git remote add origin "$remote"
git add -- "${files[@]}" src scripts tests
git diff --cached --stat
git commit -m "Add offline native 1Password export viewer"
git push -u origin main
printf '\n%s\n' "Installed in $destination and pushed to $remote"
open "$destination/emergency-viewer.html"
