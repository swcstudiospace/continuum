# Review PRs

PR triage: decide merge-worthiness in parallel, then check out worthy PRs one after another in the project folder, rebase, fix blockers, and return the branches for human merge. NEVER create a git worktree or a second clone.

## Arguments

`$ARGUMENTS` optional:
- space/comma-separated PR numbers/URLs; or
- GitHub-search qualifiers (`is:open`, `author:foo`, `label:bug`, `draft:false`, ...) and/or time window (`3d`, `2w`, `12h`).

No PRs or flags: all open PRs opened in last 3 days.

## 1. Resolve PRs

Parse `$ARGUMENTS`. Explicit numbers/URLs: use verbatim. Otherwise `github` `op: search_prs`; no-args default:

```
github { op: "search_prs", query: "is:open", since: "3d", limit: 50 }
```

Pass supplied qualifiers verbatim in `query`; add `is:open` unless present. Time window (`3d`, `2w`, `12h`, ISO date; see `github` docs): `since`. `dateField` defaults `created`; set `"updated"` only on explicit request for recently-touched PRs. Print resolved set before fan-out for scope confirmation.

## 2. One parallel `task` subagent/PR

Assign each PR's number, head ref, author, and the steps below. Subagents only read: they NEVER check out, edit, or commit.

### Read and decide

1. Read `pr://<N>` (comments default; `?comments=0` skips) and `pr://<N>/diff` (changed-file listing). Full unified diff: `pr://<N>/diff/all`; file slice: `pr://<N>/diff/<i>`.
2. Check `git log origin/main` and `gh search prs` for an already-landed equivalent.
3. Decision:
   - `slop`: AI-generated noise, broken, off-spec, or net-negative. Drop; 1–2-line justification; no checkout.
   - `superseded`: fixed/merged in main or newer PR. Drop with pointer.
   - `worthy`: proceed.

Ambiguous: `worthy`; human decides on a real branch.

## 3. Prepare worthy PRs, one at a time

You do this yourself, after all subagents reported. Uncommitted or untracked files in the project folder → stop and ask.

### Checkout

`github pr_checkout` for the PR: it switches the project folder to `pr-<N>`, wired for later `pr_push`, and names the previous branch. NEVER raw `gh pr checkout`.

### Rebase

```bash
git fetch origin main
git rebase origin/main
```

Mechanical conflicts (formatting, import order, adjacent edits): resolve, continue. Semantic conflicts: abort, note final report, do not commit.

### Review and fix

Review for correctness, security, regressions, breaking-change impact, and new-path test coverage. Fix merge blockers only: build/test failure, obvious PR-introduced bugs, or edge cases required by the PR's goal. Do NOT taste-rewrite, unrelated-refactor, or expand scope.

Only after the rebase completes cleanly and static review approves any `package.json`, `bun.lock`, or `prepare`/generator changes, install deps before running builds/tests: `bun install --frozen-lockfile` (for untrusted external PRs, run in an isolated environment or pass `--ignore-scripts` and run only audited generators).

Each fix: read existing patterns; follow `AGENTS.md` conventions; add/update behavior-change tests; run targeted area test files only—no project-wide tests. End with `bun fmt` over union of edited files.

### Commit

One conventional commit/logical fix atop rebased PR branch:

```bash
git add <edited files>
git commit -m "fix(<scope>): <what & why>

Addresses review feedback on #<PR>."
```

Do NOT amend author commits, push, merge, or force-push author history; human reviews/merges. Then `git switch` back to the previous branch before the next PR.

### Report

Return:

```
PR #<N>  <title>
Decision: worthy | slop | superseded
Branch:   pr-<N>                       (or: not checked out)
Rebase:   clean | conflicts (resolved | aborted: <reason>)
Fixes:    <commit shas + one-liners>   (or: none needed)
Blockers: <anything the human must decide>
```

## 4. Aggregate

After the last PR, print:

```
| PR | Title | Decision | Rebase | Fixes | Blockers |
|----|-------|----------|--------|-------|----------|
```

Then branches grouped by decision for merge.

## Rules

- MUST use parallel subagents, one/PR, for reading and deciding; checkouts are serial, since the project folder holds one PR at a time.
- `slop`/`superseded`: skip checkout; record decision only.
- Fixes limited to merge blockers in that PR's diff.
- MUST NOT push or merge; human reviews and merges.
