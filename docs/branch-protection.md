# Protecting the default branch

The repository uses `main` as the intended protected branch. Apply these rules after the CI workflow
has run successfully at least once, so GitHub can identify the required check names.

## Required rules

- Require pull requests before merging; require resolved review conversations.
- Require up-to-date branches and the `checks`, `e2e`, and `container` checks.
- Allow squash merges only and delete merged branches.
- Block force pushes and branch deletion. Do not configure routine bypass actors.
- Keep GitHub Actions permissions read-only by default; release automation gets write permission only
  in its own workflow.
- Add an approval requirement if another reviewer is available; keep the baseline usable for a solo
  maintainer.

## Configure with GitHub CLI

Run from the repository after `gh auth login` with repository administration access:

```powershell
$repository = "SaiShanmukkha/fintrack"
gh auth status
gh api "repos/$repository/rulesets" --method POST --input docs/main-ruleset.json
gh api "repos/$repository" --method PATCH --field delete_branch_on_merge=true --field allow_squash_merge=true --field allow_merge_commit=false --field allow_rebase_merge=false
```

The ruleset payload is stored in `docs/main-ruleset.json`. Confirm the repository's default branch
and check names before applying it. GitHub organization policies or plan limits may prevent some
rules from being enforced; inspect the ruleset in repository Settings after the API call.
