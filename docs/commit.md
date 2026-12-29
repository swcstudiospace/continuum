# Commits & git

> Commit only what Continuum changed, review and stage by hand in a git view, and move risky work into a worktree.

Continuum never commits on its own. When you want a commit, pick the tool that fits:

| You want | Use |
|---|---|
| A commit of Continuum's own changes, leaving your other edits alone | `/commit` in the session |
| Conventional commits for everything staged, split by topic, with changelog entries | `continuum commit` in your shell |
| To read diffs, stage hunks, discard changes, and commit by hand | `/git` in the session, or `continuum git` in your shell |
| To keep a session's work out of your main checkout | `/wt` |

## Commit what Continuum changed with `/commit`

```text
/commit
```

`/commit` creates a commit from the lines Continuum and its subagents wrote in this session. Anything else in the working tree stays as it is: your own edits, another agent's edits, and whatever you had staged. This makes it safe when you and Continuum work in the same checkout at the same time.

How it works:

1. Continuum keeps a record of every line it writes, including files changed by commands and scripts it ran.
2. `/commit` builds a draft from that record. Lines Continuum wrote are selected. Everything else is left out.
3. Lines that need a decision are flagged for review, for example when Continuum edited lines you had not committed yet, or when a formatter rewrote Continuum's lines afterwards. Continuum resolves these before it commits.
4. Continuum writes a message in the style of your recent commits and creates the commit. Your commit hooks run as they do for `git commit`.

Add instructions after the command to steer it:

```text
/commit split the parser fix from the docs update
/commit only the changes under packages/api
```

`/commit` does not push. Ask Continuum to push when you want that.

| Behavior | Detail |
|---|---|
| Unrelated work | Continuum splits it into separate commits. |
| Your staged files | Not touched. The commit is built apart from your staging area. |
| Merge, rebase, cherry-pick, or revert in progress | `/commit` refuses until you finish or abort it. |
| Unresolved conflicts | `/commit` refuses. |

`/commit` needs the `commit.enabled` setting (on by default) and the eval tool. Without them you get **/commit needs the eval tool and the `commit.enabled` setting.**

## Commit staged work with `continuum commit`

`continuum commit` is a shell command. It looks at your staged changes, writes Conventional Commit messages, splits unrelated changes into separate commits in dependency order, and adds entries to nearby changelogs. It does not know which lines Continuum wrote; it works on whatever is staged.

Preview first:

```sh
git add src/widget.ts test/widget.test.ts
continuum commit --dry-run
```

Then commit, and optionally push:

```sh
continuum commit
continuum commit --push
```

| Option | Default | What it does |
|---|---|---|
| `--dry-run` | off | Prints the message or the split plan. Creates no commits, writes no changelog, pushes nothing. |
| `--push` | off | Pushes after all commits succeed. With nothing to commit, it pushes existing commits. |
| `--no-changelog` | off | Skips changelog detection and updates. |
| `--context <text>`, `-c` | none | Adds intent the diff cannot show, such as an issue number. |
| `--model <selector>`, `-m` | the `commit` role, then `smol` | Picks the model for this run. See [Models & roles](https://swcstudiospace.github.io/continuum/docs/roles). |
| `--legacy` | off | Uses the older pipeline: one commit, no split. |

What to expect:

- **Scope.** If anything is staged, only staged changes are considered. If nothing is staged, Continuum stages everything first, as `git add -A` would, and prints **No staged changes detected, staging all changes...**. This also happens with `--dry-run`, so stage what you mean before previewing.
- **Split plans.** A single commit is created without a prompt. A split asks **Split commit plan has N commits. Proceed? (y/N):** in a terminal. Anything but `y` or `yes` aborts. In a non-interactive shell the plan proceeds.
- **Changelogs.** For each changed file, Continuum looks upward for the nearest `CHANGELOG.md` and adds entries to its unreleased section.
- **Hooks.** Your commit hooks run for every commit. If a hook refuses, `continuum commit` prints its output and exits non-zero.
- **Partial splits.** If a split fails midway, the commits already made stay, and the rest of your changes remain in place. Continuum reports how many commits were created and that **No changes were lost.** Check `git status` and `git log` before running it again.
- **Fallback.** If the model fails, Continuum may create one plain fallback commit and still exit non-zero. A non-zero exit does not always mean nothing was committed.

## Review and stage in the git view

```text
/git
```

`/git` opens a fullscreen git view inside the session: a list of changed files on one side and a diff on the other. `continuum git` opens the same view from your shell. Use it to read what Continuum changed, stage exactly the hunks or lines you want, discard the rest, and write the commit yourself.

```sh
continuum git            # working tree of the current folder
continuum git HEAD~2     # pin the view to one commit
continuum git -C ~/projects/app
```

`/git <revision>` pins the in-session view the same way. Press `?` for the full key list.

| Keys | Action |
|---|---|
| `Up` / `Down`, `Enter` | Move the selection; open a file in the diff |
| `Tab` | Switch between the diff and the change list |
| `]` / `[` | Next or previous file |
| `Alt+Down` / `Alt+Up` | Next or previous change |
| `Space` | Stage or unstage the row |
| `s` / `u` | Stage or unstage the hunk, or the selected lines |
| `Shift+Up` / `Shift+Down` | Select lines in the diff |
| `x` (twice) | Discard the hunk or selected lines |
| `Delete` (twice) | Discard the file or folder |
| `v`, or `1` to `4` | Change the diff view: file, split, inline, or hunk |
| `b` | Ignore whitespace, then formatting |
| `w` | Wrap long lines |
| `t` | Switch between paths and a folder tree |
| `c` | Write the commit message. Leave it empty to have one generated. |
| `r` | Refresh |
| `q` | Quit |

The header of the unstaged list also has a wand: describe what belongs in the commit, and Continuum stages the matching hunks and files for you.

`continuum git` needs an interactive terminal. In a script it exits with **Continuum git is interactive and requires a TTY**.

## Move a session into a worktree with `/wt`

A worktree is a second checkout of the same repository on its own branch. `/wt` creates one and moves the running session into it, uncommitted changes included, so the work no longer touches your main checkout.

```text
/wt
/wt fix/token-refresh
```

Without a name, the branch is `wt/` followed by the date and time. Continuum stops the current turn, creates the worktree, switches the session's folder, and confirms with a line such as **Moved to worktree … on branch … (… uncommitted changes carried over)**. The repository's `post-checkout` hook runs in the new worktree. `/worktree` is the same command.

Your original checkout keeps its changes too, unless `worktree.cleanSource` is on.

On systems where Continuum's copy-on-write checkout tool, ovnfs, is available, `/wt` creates an ovnfs checkout instead. The confirmation says so and names the command that brings its commits back: `ovnfs land <name>`.

| Setting | Default | What it does |
|---|---|---|
| `worktree.onStart` | `off` | `ask` offers a worktree at the start of each new interactive session. `create` always starts in one. |
| `worktree.onExit` | `keep` | What happens on exit to worktrees created since Continuum started: `keep`, `ask`, `remove` (only those with nothing to lose; otherwise asks), or `force` (removes all). |
| `worktree.cleanSource` | `false` | After `/wt`, resets the original checkout and removes its untracked files, since they now live in the worktree. |
| `worktree.clone` | `true` | Worktrees from pull request checkouts and from `git worktree add` start as a copy-on-write clone of the current checkout, so ignored files carry over: build output such as `node_modules`, and also secrets such as `.env`. |
| `worktree.base` | `~/.continuum/wt` | Where Continuum keeps the worktrees it manages. `CONTINUUM_WORKTREE_DIR` overrides it. |
| `bash.gitGuard` | `false` | Refuses git commands that discard or move work in your main checkout, such as `git reset --hard`, `git stash`, and `git rebase`. In a worktree they still run. |

Manage worktrees from your shell with `continuum worktree` (or `continuum wt`):

```sh
continuum worktree                          # list worktrees Continuum manages
continuum worktree clear --dry-run          # show orphaned worktrees that would be removed
continuum worktree clear                    # remove them
continuum worktree add -b feature ../feature origin/main
```

`clear --all` also removes worktrees that are still in use. `add` takes the same arguments as `git worktree add`.

Subagents can work in isolated copies as well. See [Subagents](https://swcstudiospace.github.io/continuum/docs/subagents).

## Troubleshooting

| Symptom | Fix |
|---|---|
| `/commit` left out a file Continuum changed | The file was changed by something Continuum did not record, or the lines overlap with yours. Tell Continuum: "include `path/to/file` in the commit". |
| `/commit` refuses during a merge or rebase | Finish or abort the operation first. |
| **No changes to commit.** from `continuum commit` | Nothing is staged or modified. With `--push`, Continuum pushes existing commits instead. |
| `continuum commit` staged files you did not want | The index was empty, so everything was staged. Run `git reset` to unstage (your edits stay), stage the right files, and preview again. |
| A hook rejected the commit | Fix what the hook reports. Check `git status` and `git log` before retrying a split. |
| **Worktree creation failed: Not inside a git repository** | Start Continuum inside a git checkout. |
| **Branch '…' already exists; pick another name.** | Give `/wt` a new branch name. |
| **Cannot create a worktree: … has no commits.** | Make a first commit, then run `/wt` again. |
| The git branch and status are missing from the status line | Check that `git.enabled` is on. |

## Related

- [Code review](https://swcstudiospace.github.io/continuum/docs/review): review a diff before you commit it
- [GitHub & GitLab](https://swcstudiospace.github.io/continuum/docs/github): open a pull request and watch CI
- [Editing code](https://swcstudiospace.github.io/continuum/docs/editing): how changes reach the working tree
- [Subagents](https://swcstudiospace.github.io/continuum/docs/subagents): isolated copies for parallel work
