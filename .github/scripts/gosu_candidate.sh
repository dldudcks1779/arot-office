set -euo pipefail

repo="$RUNNER_TEMP/hangeul-gosu"
git clone --quiet --no-checkout https://github.com/yoorrard/hangeul-gosu.git "$repo"
python3 -B .github/scripts/sync_gosu.py "$repo" "$TAG"
git add -- NOTICE apps/shell/resources/builtin-skills/{builtin-skills.json,hangeul-gosu}
if ! git diff --cached --quiet; then
  git diff --cached --stat >> "$GITHUB_STEP_SUMMARY"
  echo "tree=$(git write-tree)" >> "$GITHUB_OUTPUT"
fi
