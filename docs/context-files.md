# Context files

> Write your project's rules once in AGENTS.md and have Continuum follow them in every session.

A context file is a Markdown file of standing instructions. Continuum finds it when a session starts and sends it to the model with every request, so you do not repeat build commands or conventions in each prompt.

Use a context file for things that apply to almost every task. For a procedure that matters only sometimes, write a [skill](https://swcstudiospace.github.io/continuum/docs/skills) instead: the model loads a skill only when the task calls for it.

## Write your first context file

Put `AGENTS.md` in the root of your repository:

```md
# Project instructions

## Build and test
- Install dependencies with `bun install`.
- Run tests with `bun test`. Run one file with `bun test path/to/file.test.ts`.

## Conventions
- Never edit files under `src/generated/`.
- Public API changes need a changelog entry.
```

Start Continuum anywhere inside the repository. The file is already in context; you do not ask Continuum to read it.

To get a first draft, run `/init`. Continuum explores the codebase and writes an `AGENTS.md` for you to edit.

Keep the file short and specific. Every line is sent on every request, and vague advice crowds out the rules that matter.

## Where Continuum looks

Continuum reads plain Markdown files with these names. No frontmatter or configuration is needed.

| File | Scope | How Continuum finds it |
|---|---|---|
| `AGENTS.md` | Project | In the directory you start Continuum from and each parent up to the repository root. |
| `CLAUDE.md` | Project | Same as `AGENTS.md`. |
| `.continuum/AGENTS.md` | Project | In the nearest `.continuum` directory that has files in it, walking up to the repository root. |
| `.claude/CLAUDE.md` | Project | Only in the directory you start Continuum from. |
| `.agents/AGENTS.md` or `.agent/AGENTS.md` | Project | In each directory up to the repository root. |
| `~/.continuum/agent/AGENTS.md` | User | Applies to every project. |
| `~/.agents/AGENTS.md` or `~/.agent/AGENTS.md` | User | Applies to every project, if the file above does not exist. |

When the repository sits inside your home directory, the walk for `AGENTS.md` and `CLAUDE.md` continues above the repository root, through each enclosing folder, and stops before your home directory. A file such as `~/work/AGENTS.md` therefore applies to every repository under `~/work`.

Continuum does not read context files from another agent's home directory, such as `~/.claude/CLAUDE.md` or `~/.codex/AGENTS.md`. It also does not read instruction files for Cursor, Windsurf, Cline, Gemini CLI, GitHub Copilot, or VS Code. Move that guidance into `AGENTS.md` or `~/.continuum/agent/AGENTS.md`.

With a named profile, the user file lives in `~/.continuum/profiles/<name>/agent/` instead of `~/.continuum/agent/`.

## Which file wins

Continuum keeps one user file and one project file per directory.

When one directory has several candidates, the first match in this list is loaded and the others are skipped:

1. `.continuum/AGENTS.md`
2. `.claude/CLAUDE.md`
3. `.agents/AGENTS.md` or `.agent/AGENTS.md`
4. `AGENTS.md`
5. `CLAUDE.md`

Files in different directories do not compete. They all load, ordered from the most general to the most local: the user file first, then the outermost project file, then each closer one. The file nearest to where you started Continuum comes last, which gives it the most weight.

```text
~/.continuum/agent/AGENTS.md              user
~/work/repo/AGENTS.md               repository root
~/work/repo/packages/api/AGENTS.md  package
```

Starting Continuum in `packages/api` loads all three in that order. Put shared rules in the root file and package-specific commands in the package file. Do not copy the root file into each package.

## Import another file

Write `@` followed by a path to insert that file's content in place:

```md
# Project instructions

Follow the testing guide: @docs/agent/testing.md
Release steps are in @../RELEASE.md
```

- A relative path is resolved from the file that contains the import.
- `~/` paths and absolute paths work.
- The `@` must start a line or follow a space, so email addresses and `git@github.com` are left alone.
- An import inside inline code or a fenced code block is not expanded.
- An imported file can import others, up to five levels deep.
- If the target cannot be read, the `@path` text stays as written.

## Load a file with another name

Continuum only looks for `AGENTS.md` and `CLAUDE.md`. To load another name as well, such as a personal `AGENTS.local.md` that you keep out of git, add it to `contextFiles.extra`:

```yaml
# ~/.continuum/agent/config.yml
contextFiles:
  extra:
    - AGENTS.local.md
```

Continuum looks for each name in the same places as `AGENTS.md`, and in `~/.continuum/agent/`. An extra file loads next to `AGENTS.md`, not instead of it. Entries are file names, not paths.

In a git worktree, Continuum also checks the root of the main checkout for each extra name. That is how a gitignored `AGENTS.local.md` in the main checkout reaches its worktrees.

## Keep a rule in force for the whole session

A context file is background. In a long session the model can drift away from it. For the few rules that must never slip, use `RULES.md`:

```md
Never commit or push unless the user asks.
Do not edit generated files.
```

| File | Scope |
|---|---|
| `~/.continuum/agent/RULES.md` | Every project |
| `.continuum/RULES.md` | The project, read from the nearest `.continuum` directory that has files in it |

Both files load when both exist. Keep `RULES.md` to a handful of lines and put everything else in `AGENTS.md`.

> **Note:** Subagents do not receive `AGENTS.md`. They do receive `RULES.md` and `CLAUDE.md`. Put anything a subagent must obey in `RULES.md`.

To catch one specific mistake at the moment the model makes it, use a [stream rule](https://swcstudiospace.github.io/continuum/docs/ttsr) instead.

## Change the system prompt

Context files add project instructions. These files change Continuum's own instructions. Each can live in `.continuum/` in your project or in `~/.continuum/agent/`.

| File | What it does |
|---|---|
| `APPEND_SYSTEM.md` | Adds your text after Continuum's built-in instructions. Use this in most cases. |
| `SYSTEM.md` | Replaces Continuum's built-in instructions with your text. Continuum still adds context files, skills, and rules, but its own guidance on tools and workflow is gone. |
| `SYSTEM_TEMPLATE.md` | Replaces the built-in instructions with a template that can insert live data such as the tool list. For advanced use. |

The project file wins over the user file. For one run, `--append-system-prompt` and `--system-prompt` take text or a file path and override the files. After you edit any of them, run `/reload` to apply the change.

## Turn context files off

| You want to | Do this |
|---|---|
| Skip all context files for one run | `continuum --no-context-files` |
| Skip `RULES.md` and all other rules for one run | `continuum --no-rules` |
| Ignore one file name but keep the rest | Add `context-file:project:CLAUDE.md` or `context-file:user:AGENTS.md` to the `disabledExtensions` setting |
| Toggle files interactively | Run `/extensions` and switch the file off |

A disabled file does not hold its place. If `.claude/CLAUDE.md` is disabled and `AGENTS.md` sits in the same directory, `AGENTS.md` loads instead.

## Check what loaded

Run `/extensions`. The dashboard lists every context file Continuum found, where it came from, and whether it is active, disabled, or shadowed by a higher-priority file.

Run `/context` to see how much of the context window each file uses.

Continuum reads context files when a session starts. After you edit one, run `/reload` to load the change into the current conversation. You do not need to restart.

## Troubleshooting

| Symptom | Fix |
|---|---|
| A file does not load. | Check the name and its case. Only the names in the table above are read, unless you list more in `contextFiles.extra`. |
| `.claude/CLAUDE.md` loads in the repository root but not in a subdirectory. | That file is read only from the directory you start Continuum in. Use a root `CLAUDE.md` or `AGENTS.md`, which are found from any subdirectory. |
| `AGENTS.md` is ignored and `/extensions` shows it as shadowed. | Another file in the same directory has higher priority. Remove one, or merge them. |
| `.continuum/AGENTS.md` in the repository root is ignored in a package. | The package has its own `.continuum` directory, and Continuum uses only the nearest one. Add `.continuum/AGENTS.md` there, or use plain `AGENTS.md` files, which load at every level. |
| Instructions from `~/.claude/CLAUDE.md` no longer apply. | Continuum does not read other agents' home directories. Copy the text into `~/.continuum/agent/AGENTS.md`. |
| An import stays as `@path`. | Resolve the path from the importing file, and keep the token outside code spans and code blocks. |
| A subagent ignores a project rule. | Subagents do not get `AGENTS.md`. Move the rule to `RULES.md`. |
| An edit has no effect. | Run `/reload`. |

## Related

- [Skills](https://swcstudiospace.github.io/continuum/docs/skills): instructions that load only when a task needs them
- [Stream rules](https://swcstudiospace.github.io/continuum/docs/ttsr): correct a specific mistake as it happens
- [Coming from other agents](https://swcstudiospace.github.io/continuum/docs/coming-from): bring instructions over from Claude Code, Codex, or OpenCode
- [Settings](https://swcstudiospace.github.io/continuum/docs/settings): where `contextFiles.extra` and `disabledExtensions` are set
