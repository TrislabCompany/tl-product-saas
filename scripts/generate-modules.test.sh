#!/usr/bin/env bash
# Tests scripts/generate-modules.py: the generated files are current, a stale one is caught, and two throwaway
# modules added in two worktrees (each with a dashboard menu entry) merge without a conflict.
#
#   bash scripts/generate-modules.test.sh
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
fail() { echo "FAILED: $*"; exit 1; }
py="$(command -v python3 || command -v python)"

# 1. The repository's own generated files are current.
"$py" "$here/scripts/generate-modules.py" --check >/dev/null || fail "the repository's generated files are stale"

# A scratch repository with only what the generator reads (the working tree, committed).
repo="$tmp/repo"
mkdir -p "$repo/scripts" "$repo/src/Host/App.Api" "$repo/clients/dashboard/src"
cp "$here/scripts/generate-modules.py" "$repo/scripts/"
cp "$here/.gitattributes" "$repo/"
cp "$here/src/App.slnx" "$repo/src/"
cp "$here/src/Host/Modules.g.props" "$repo/src/Host/"
cp "$here/src/Host/App.Api/Modules.g.cs" "$repo/src/Host/App.Api/"
cp -r "$here/clients/dashboard/src/modules" "$repo/clients/dashboard/src/modules"
(cd "$here/src" && find Samples Host/PackageModules \( -name '*.csproj' -o -name module.json -o -name '*.json' \) -not -path '*/bin/*' -not -path '*/obj/*' -print0 \
  | tar --null -cf - -T -) | tar -xf - -C "$repo/src"
mkdir -p "$repo/src/Modules"
cd "$repo"
git init -q -b main
git config user.email test@example.com
git config user.name test
git config commit.gpgsign false
git add -A && git commit -q -m base

generate() { "$py" scripts/generate-modules.py >/dev/null; }
check() { "$py" scripts/generate-modules.py --check >/dev/null; }

# 2. A stale file is caught.
echo "// edited" >> src/Host/App.Api/Modules.g.cs
check && fail "a stale file passed the check"
git checkout -q -- src/Host/App.Api/Modules.g.cs

# 3. Two modules, added in two worktrees from the same commit, adjacent in every list.
add_module() { # <worktree> <Name> <dir>
  local dir="$1/src/Modules/$2"
  mkdir -p "$dir/Modules.$2" "$dir/Modules.$2.Contracts" "$dir/$2.Tests" "$1/clients/dashboard/src/modules/$3"
  for p in "Modules.$2/Modules.$2.csproj" "Modules.$2.Contracts/Modules.$2.Contracts.csproj" "$2.Tests/$2.Tests.csproj"; do
    echo '<Project Sdk="Microsoft.NET.Sdk" />' > "$dir/$p"
  done
  cat > "$dir/module.json" <<JSON
{
  "moduleType": "Trislab.Modules.$2.${2}Module",
  "mediator": ["Trislab.Modules.$2.Contracts.${2}ContractsMarker", "Trislab.Modules.$2.${2}Module"]
}
JSON
  echo "export const dashboardModule = { order: 1000 };" > "$1/clients/dashboard/src/modules/$3/module.ts"
  (cd "$1" && "$py" scripts/generate-modules.py >/dev/null && git add -A && git commit -q -m "add $2")
}
git worktree add -q -b mod-a "$tmp/wt-a" main
git worktree add -q -b mod-b "$tmp/wt-b" main
add_module "$tmp/wt-a" Zebraa zebraa
add_module "$tmp/wt-b" Zebrab zebrab

git checkout -q main
git merge -q --no-edit mod-a
git merge -q --no-edit mod-b || fail "merging the second module conflicted"

# 4. After the merge the generator makes the files right, and they list both modules.
generate
check || fail "the files are stale after regenerating"
for n in Zebraa Zebrab; do
  l="$(echo "$n" | tr '[:upper:]' '[:lower:]')"
  grep -q "Modules.$n.csproj" src/App.slnx || fail "$n missing from App.slnx"
  grep -q "$n.Tests.csproj" src/App.slnx || fail "$n's tests missing from App.slnx"
  grep -q "Modules.$n.csproj" src/Host/Modules.g.props || fail "$n missing from Modules.g.props"
  grep -q "Trislab.Modules.${n}.${n}Module).Assembly" src/Host/App.Api/Modules.g.cs || fail "$n missing from the assemblies of Modules.g.cs"
  grep -q "Trislab.Modules.${n}.Contracts.${n}ContractsMarker" src/Host/App.Api/Modules.g.cs || fail "$n missing from the Mediator list of Modules.g.cs"
  grep -q "from \"./$l/module\"" clients/dashboard/src/modules/modules.g.ts || fail "$n missing from the dashboard's modules.g.ts"
done
echo "generate-modules.test.sh: passed"
