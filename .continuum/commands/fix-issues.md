# Fix Issues Command

Diagnose and reproduce open GitHub issues in parallel, then fix the reproducible ones one after another in the project folder: one branch/issue. NEVER create a git worktree or a second clone.

## Arguments

`$ARGUMENTS` optional: space/comma-separated issue numbers/URLs, or GitHub-search qualifiers (`is:open`, `label:bug`, `author:foo`, ...) and/or time window (`3d`, `2w`, `12h`).

No issues/flags → all issues open and created within last 3 days.

## 1. Resolve issues

Parse `$ARGUMENTS`.

- Explicit numbers/URLs: use verbatim.
- Otherwise `github` `op: search_issues`. No args:

  ```
  github { op: "search_issues", query: "is:open", since: "3d", limit: 50 }
  ```

  User qualifiers verbatim in `query`; add `is:open` unless present. Time window (`3d`, `2w`, `12h`, ISO date; see `github` docs) → `since`. `dateField` defaults `created`; set `"updated"` only for explicitly requested recently-touched issues.

Print resolved set before fan-out for scope confirmation.

## 2. Parallel subagents

Use parallel `task` subagents: one/issue. Assignment: number, title, body summary, steps a–b below. They only add their own repro test; they NEVER switch branches, edit source, or commit.

Each subagent MUST:

### a. Read

1. Read `issue://<N>`; cross-repo: `issue://<owner>/<repo>/<N>`. Includes body/comments; comments often contain repro/fix hints. Append `?comments=0` only to explicitly skip comments.
2. Run `gh search prs` for issue number. Reasonable existing PR → review per `.continuum/commands/review-prs.md`, report `existing-pr`; do NOT create competing fix.

### b. Diagnose/reproduce

MUST reproduce in current cwd on `main`, before any fix.

1. Read relevant checkout source; state concrete 1–2-sentence failure hypothesis.
2. Under affected package, create focused `repro-issue-<N>-<slug>.test.ts` (or `.rs`, etc.): unique, greppable, deletable.
3. Run only that file, never suite; confirm expected failure.

- Reproduced → report the test path and hypothesis; keep the test for step 3.
- Not reproduced → stop; delete test; report `unreproduced`: hypothesis, non-failure evidence, unblockers (versions, OS, config, author repro snippet). No commit.
- Out-of-scope/not bug (user-config error, intended behavior, dup) → stop; report `not-a-bug` with issue-postable explanation.

## 3. Fix, one issue at a time

You do this yourself, after all subagents reported. The working tree must hold nothing but the repro tests: any other uncommitted change → stop and ask.

### c. Branch

Confirmed local repro required. Move the other issues' repro tests out of the tree first (`local://`), then:

```bash
git fetch origin main
git switch -c "fix/issue-<N>" origin/main
```

`fix/issue-<N>-<slug>` for multiple fixes. Branch exists → stop and report it; NEVER reset it.

### d. Fix

1. Confirm this issue's repro test still fails on the branch.
2. Fix source, following `AGENTS.md` patterns: root cause, not symptom; no product-code stubs/mocks.
3. Re-run repro until passing.
4. If real contract changed, add/adjust adjacent unit/contract tests; run only affected files, never full suite.
5. `bun fmt` union of edited files.

### e. Commit

One logical conventional commit with `Fixes #<N>`:

```bash
git add <edited files> <repro test>
git commit -m "fix(<scope>): <one-line summary>

<short body explaining root cause and the fix>

Fixes #<N>."
```

Do NOT push; human pushes/opens PR. Then `git switch -` back to the branch you started on before the next issue.

### f. Report

```
Issue #<N>  <title>
Status:    fixed | unreproduced | not-a-bug | existing-pr (#<M>)
Repro:     <test path>                            (if applicable)
Branch:    fix/issue-<N>                          (if created)
Commits:   <shas + one-liners>                    (if any)
Notes:     <root cause in one sentence; or what info is missing>
```

## 4. Aggregate

After the last fix, print:

```
| # | Title | Status | Branch / Notes |
|---|-------|--------|----------------|
```

Group branches by status, `fixed` first, for batch push.

## Rules

MUST: reproduce on current-cwd `main` before fixing; parallel one-issue subagents for diagnosis only; fix serially, one branch per issue; check existing PR first and divert reasonable ones to `review-prs`; conventional commits with body `Fixes #<N>`.

MUST NOT: create worktrees or clones; stash, reset or discard changes you did not make; push, open PRs, or comment on issues; ship stubs, product-code mocks, or `TODO: implement` placeholders; expand beyond reported bug into adjacent code smells.

Failed repro → delete temporary cwd test before yielding; leave the project folder clean and on the branch it started on.
