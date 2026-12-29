# Coming from other agents

> Reuse your project files from Claude Code, Codex, OpenCode, or pi, import past sessions, and map everyday commands to Continuum.

If your repository already has instructions, skills, commands, or MCP configs written for another coding agent, Continuum loads project-level files automatically so you do not have to rewrite them before trying it.

## What Continuum reads natively

Continuum reads **project-level** configuration from Claude Code, Codex, and OpenCode, plus shared `.agent/` and `.agents/` directories. It does **not** read other agents' home-directory folders (`~/.claude`, `~/.codex`, `~/.config/opencode`, or `~/.pi`). User-level configuration in Continuum lives in `~/.continuum/agent` (or `~/.continuum/profiles/<name>/agent` when using profiles) and `~/.agent` / `~/.agents`.

| Source | Project files Continuum reads | Scope and notes |
|---|---|---|
| **Claude Code** | `CLAUDE.md` (root and ancestors up to repo root), `<cwd>/.claude/CLAUDE.md`, `.claude/skills/*/SKILL.md` (walked up to repo root), `.claude/commands/*.md`, `.claude/.mcp.json` / `.claude/mcp.json`, root `.mcp.json` | `@path` imports inside `CLAUDE.md` are expanded recursively (up to 5 hops). Nested commands under `.claude/commands/dir/name.md` also register as `dir:name`. Claude-format `.claude-plugin/` packages load when installed via Continuum's marketplace or passed with `--plugin-dir`. |
| **OpenAI Codex** | `AGENTS.md` (root and ancestors up to repo root), `<cwd>/.codex/config.toml` (`[mcp_servers.*]` sections), `<cwd>/.codex/skills/` | Only `[mcp_servers.*]` is read from `.codex/config.toml`; other Codex settings are ignored. |
| **OpenCode** | `opencode.json` and `opencode.jsonc` at project root and in `.opencode/` (`mcp` servers), `.opencode/skills/`, `.opencode/commands/` | Supports OpenCode's `{env:VAR}` and `{file:path}` substitutions inside MCP configs, plus both flat `mcp` and nested `mcp.servers` layouts. |
| **Shared `.agent/` & `.agents/`** | `AGENTS.md`, `SYSTEM.md`, `skills/`, `rules/`, `prompts/`, `commands/` | Read at both user level (`~/.agent`, `~/.agents`) and project level (walking up from `cwd` to repo root). |
| **pi (pi-mono)** | Native Continuum paths are `.continuum/` and `~/.continuum/agent`, not `.pi/` or `~/.pi` | Extension packages with a `"pi"` field in `package.json` still load when placed in `.continuum/extensions` or `~/.continuum/agent/extensions`. `CONTINUUM_CONFIG_DIR` and `CONTINUUM_CODING_AGENT_DIR` continue to relocate Continuum's user config root. |

To also load local gitignored files such as `AGENTS.local.md` or `CLAUDE.local.md`, add those filenames to `contextFiles.extra` in `~/.continuum/agent/config.yml` or `/settings` → **Context** → **Extra Context Files**.

## First-launch migration offer

If you previously ran Continuum with home-directory discovery enabled for another tool (Claude Code, Codex, OpenCode, Cursor, Windsurf, or GitHub Copilot), your next interactive launch detects what you were inheriting from each tool's home folder — context files, skills, commands, prompts, rules, and MCP servers — and asks per tool how to proceed:

- **Keep, symlinked:** symlinks each file into `~/.continuum/agent` and copies MCP server entries into `~/.continuum/agent/mcp.json`.
- **Keep, copied:** copies each file and MCP server entry into `~/.continuum/agent`.
- **Don't keep:** leaves the files untouched and does not ask again.

Brand-new Continuum users who never opted into foreign home-directory providers do not see this prompt. To bring your personal files from another agent manually:

- Copy or symlink personal instructions into `~/.continuum/agent/AGENTS.md` (or `~/.agents/AGENTS.md` to share them across agents).
- Copy or symlink personal skills into `~/.continuum/agent/skills/` (or `~/.agents/skills/`).
- Add personal MCP servers to `~/.continuum/agent/mcp.json`.

### Import past sessions

You can import conversations directly from Claude Code or Codex:

```sh
# Open the Claude Code or Codex session picker on launch
continuum --from-claude
continuum --from-codex
```

Like `continuum --resume`, the picker lists the sessions recorded in the current folder; press Tab for every project's. The imported conversation uses Continuum's own tools: commands, file reads and edits, searches and plans show as Continuum's `bash`, `read`, `edit`, `grep`, `todo` and the rest, so the model picks up where it left off with the tools it has.

Or from inside an existing Continuum session:

```text
/resume @claude
/resume @codex
```

## Command and concept map

| Task | Claude Code | Codex | OpenCode | Continuum |
|---|---|---|---|---|
| Project instructions | `CLAUDE.md` | `AGENTS.md` | `AGENTS.md` | `.continuum/AGENTS.md` (also reads `AGENTS.md`, `CLAUDE.md`) |
| Always-enforced rules | `CLAUDE.md` | `AGENTS.md` | `AGENTS.md` | `.continuum/RULES.md` and [Stream rules](https://swcstudiospace.github.io/continuum/docs/ttsr) |
| Sign in | `/login` | `codex login` | `/connect` | `/login` or `continuum login` |
| Switch model | `/model` | `/model` | `/models` | `/model` (default) or `/switch` (this session) |
| Reasoning effort | Effort toggle | Reasoning effort | Variants | `/effort` or `Shift+Tab` |
| Plan before editing | Plan mode (`Shift+Tab`) | Plan mode | Plan agent (`Tab`) | `/plan` or `Alt+Shift+P` |
| Compact context | `/compact` | `/compact` | `/compact` | `/compact` or `/handoff` |
| Start fresh | `/clear` | `/new` | `/new` | `/new` (new session) or `/clear` (reset context in place) |
| Resume a session | `claude --resume` / `-c` | `codex resume` | `opencode -c` | `continuum --resume` (`-r`) / `continuum --continue` (`-c`) / `/resume` |
| Rewind or branch | `/rewind` (`Esc Esc`) | Fork / undo | `/undo` | `/tree` and `/fork` |
| Quick side question | — | — | — | `/btw` (or `?` prefix) and `/tan` |
| Headless / scripting | `claude -p` | `codex exec` | `opencode run` | `continuum -p` |
| Approval settings | Permission modes | Approval policy | Permissions | `tools.approvalMode` (`/settings` → **Approvals**) |
| MCP configuration | `.mcp.json` | `.codex/config.toml` | `opencode.json` | `.continuum/mcp.json` / `~/.continuum/agent/mcp.json` (plus project files above) |

## What does not carry over

- **Home-directory configs from other tools:** `~/.claude`, `~/.codex`, `~/.config/opencode`, and `~/.pi` are not read automatically, nor are Cursor, Windsurf, Copilot, Gemini CLI, or Cline directories.
- **Tool-specific settings files:** `~/.claude/settings.json`, `.claude/settings.local.json`, Codex model and sandbox keys in `config.toml`, and OpenCode themes, keybinds, or agent definitions in `opencode.json` are not imported. Configure equivalents in `/settings` or `~/.continuum/agent/config.yml`.
- **Login tokens and credentials:** Provider sign-ins are stored in Continuum's own credential database. Sign in with `/login` or export your provider API keys.
- **Claude Code permission rules and shell hooks in `settings.json`:** Recreate tool restrictions with [Tool approvals](https://swcstudiospace.github.io/continuum/docs/approvals) (including `toolInterceptor` and `tools.restrictedFolders`) and lifecycle hooks with [Authoring extensions](https://swcstudiospace.github.io/continuum/docs/extension-authoring).
- **pi `.pi/` paths and legacy renderer extensions:** Move `.pi/extensions` to `.continuum/extensions` (or `~/.continuum/agent/extensions`). Older pi extensions that customized the editor or rendering directly need updating to Continuum's current [extension API](https://swcstudiospace.github.io/continuum/docs/extension-authoring).

## Related

- [Context files](https://swcstudiospace.github.io/continuum/docs/context-files): discovery order, `RULES.md`, `@` imports, and `contextFiles.extra`.
- [Sessions](https://swcstudiospace.github.io/continuum/docs/sessions): resume across projects, pin, rename, move, and import sessions.
- [Tool approvals](https://swcstudiospace.github.io/continuum/docs/approvals): set approval modes, restricted folders, and interceptor rules.
- [Ways to extend Continuum](https://swcstudiospace.github.io/continuum/docs/extend): map hooks, skills, commands, and MCP servers to Continuum equivalents.
