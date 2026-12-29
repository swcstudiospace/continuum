# Overview

> Bring a real coding task to your terminal with an agent wired into your editor tools, shell, and models.

Continuum is a terminal coding agent that runs directly inside your repository. Describe an outcome in plain language and Continuum searches the codebase, edits files, runs shell commands, queries language servers, drives debuggers, and verifies its changes in a local, resumable session.

## Install from source

You need Git, Bun 1.4.4 or newer, and the Rust toolchain named in `rust-toolchain.toml`.

```sh
git clone https://github.com/swcstudiospace/continuum
cd continuum
bun setup      # workspaces, the native addon (needs Rust), and the `continuum` command
continuum
```

Run `continuum` inside a project folder to sign in, pick a default model, and start your first session. See [Install & update](https://swcstudiospace.github.io/continuum/docs/install) for requirements and updating, or follow the [Quickstart](https://swcstudiospace.github.io/continuum/docs/quickstart) for a guided first task.

## Find what you need

| You want to | Start with |
|---|---|
| Install, update, or learn how Continuum fits together | [Install & update](https://swcstudiospace.github.io/continuum/docs/install), [Quickstart](https://swcstudiospace.github.io/continuum/docs/quickstart), [How Continuum works](https://swcstudiospace.github.io/continuum/docs/how-it-works), [Coming from other agents](https://swcstudiospace.github.io/continuum/docs/coming-from), [Best practices](https://swcstudiospace.github.io/continuum/docs/best-practices) |
| Steer turns, plan changes, run autonomous loops, use Tern, or talk by voice | [Using Continuum](https://swcstudiospace.github.io/continuum/docs/using), [Plan mode](https://swcstudiospace.github.io/continuum/docs/plan), [Goals & loops](https://swcstudiospace.github.io/continuum/docs/goal), [Tern](https://swcstudiospace.github.io/continuum/docs/tern), [Voice](https://swcstudiospace.github.io/continuum/docs/voice) |
| Resume, branch, fork, compact, or keep memory across sessions | [Sessions](https://swcstudiospace.github.io/continuum/docs/sessions), [Session tree](https://swcstudiospace.github.io/continuum/docs/session-tree), [Context & compaction](https://swcstudiospace.github.io/continuum/docs/context), [Memory](https://swcstudiospace.github.io/continuum/docs/memory) |
| Connect accounts, assign model roles, tune speed, or run local models | [Providers](https://swcstudiospace.github.io/continuum/docs/providers), [Models & roles](https://swcstudiospace.github.io/continuum/docs/roles), [Speed, usage & cost](https://swcstudiospace.github.io/continuum/docs/usage), [Custom & local models](https://swcstudiospace.github.io/continuum/docs/custom-models), [Prewalk](https://swcstudiospace.github.io/continuum/docs/prewalk) |
| Read, edit, debug, browse, review code, commit, or work with GitHub and GitLab | [Files & shell](https://swcstudiospace.github.io/continuum/docs/files), [Editing code](https://swcstudiospace.github.io/continuum/docs/editing), [Code intelligence & debugging](https://swcstudiospace.github.io/continuum/docs/code-intelligence), [Web & browser](https://swcstudiospace.github.io/continuum/docs/web), [Desktop control](https://swcstudiospace.github.io/continuum/docs/computer), [Code review](https://swcstudiospace.github.io/continuum/docs/review), [Commits & git](https://swcstudiospace.github.io/continuum/docs/commit), [GitHub & GitLab](https://swcstudiospace.github.io/continuum/docs/github) |
| Delegate to parallel subagents, add a reviewer model, or share a live session | [Subagents](https://swcstudiospace.github.io/continuum/docs/subagents), [Advisor](https://swcstudiospace.github.io/continuum/docs/advisor), [Vibe mode](https://swcstudiospace.github.io/continuum/docs/vibe), [Collab & streaming](https://swcstudiospace.github.io/continuum/docs/collab) |
| Control approvals, secrets redaction, data flow, and security scans | [Tool approvals](https://swcstudiospace.github.io/continuum/docs/approvals), [What leaves your machine](https://swcstudiospace.github.io/continuum/docs/privacy), [Credentials & secrets](https://swcstudiospace.github.io/continuum/docs/secrets), [Security scans](https://swcstudiospace.github.io/continuum/docs/security) |
| Configure settings, project instructions, skills, templates, stream rules, MCP, plugins, or themes | [Settings](https://swcstudiospace.github.io/continuum/docs/settings), [Ways to extend Continuum](https://swcstudiospace.github.io/continuum/docs/extend), [Context files](https://swcstudiospace.github.io/continuum/docs/context-files), [Skills](https://swcstudiospace.github.io/continuum/docs/skills), [Prompt templates & keywords](https://swcstudiospace.github.io/continuum/docs/prompt-templates), [Stream rules](https://swcstudiospace.github.io/continuum/docs/ttsr), [MCP servers](https://swcstudiospace.github.io/continuum/docs/mcp), [Plugins & marketplaces](https://swcstudiospace.github.io/continuum/docs/plugins), [Themes & status line](https://swcstudiospace.github.io/continuum/docs/themes) |
| Write extensions, custom subagents, MCP servers, CI scripts, SDK apps, or editor integrations | [Authoring extensions](https://swcstudiospace.github.io/continuum/docs/extension-authoring), [Authoring subagents](https://swcstudiospace.github.io/continuum/docs/subagent-authoring), [Authoring MCP servers](https://swcstudiospace.github.io/continuum/docs/mcp-authoring), [Headless & CI](https://swcstudiospace.github.io/continuum/docs/headless), [SDK](https://swcstudiospace.github.io/continuum/docs/sdk), [RPC](https://swcstudiospace.github.io/continuum/docs/rpc), [Editors (ACP)](https://swcstudiospace.github.io/continuum/docs/acp) |
| Look up flags, slash commands, shortcuts, env vars, tools, session files, or fixes | [CLI reference](https://swcstudiospace.github.io/continuum/docs/cli), [Slash commands](https://swcstudiospace.github.io/continuum/docs/slash), [Keybindings](https://swcstudiospace.github.io/continuum/docs/keybindings), [Environment variables](https://swcstudiospace.github.io/continuum/docs/env), [Built-in tools](https://swcstudiospace.github.io/continuum/docs/tools), [Session format](https://swcstudiospace.github.io/continuum/docs/session-format), [Troubleshooting](https://swcstudiospace.github.io/continuum/docs/troubleshooting) |

## What sets Continuum apart

- **Every step a recorded transition:** Continuum is the Oh My Pi agent harness rebuilt on the Graph Phase Continuum. Every tool call passes **Wanda**, the tool gate (`continuum.rules`, `continuum.plan`, `continuum.tools`), and with `continuum.record` on, **Cosmo** records each call as a node in a phase graph that `/continuum` shows.
- **IDE capabilities built in:** Alongside file reading, search, editing, and shell execution, Continuum queries language servers over LSP, attaches debuggers over DAP (`lldb-dap`, `dlv`, `debugpy`, and more), runs persistent Python and JavaScript `eval` cells that can call agent tools directly, and controls browsers or desktop apps.
- **Provider freedom and model roles:** Connect subscription sign-ins, API keys, gateways, or local models, then assign separate models to roles such as default, fast (`smol`), deep reasoning (`slow`), planning (`plan`), subagents (`task`), commits (`commit`), and live review (`advisor`).
- **Tree-structured, resumable sessions:** Every turn is saved locally. Resume across projects, rewind or branch with `/tree`, fork into a new terminal pane or isolated worktree (`/wt`), compact long histories, or hand off cleanly to a fresh session.
- **Parallel subagents and live oversight:** Split independent work across in-process subagents, monitor and steer them in Agent Hub (`Alt+A`), attach a second reviewer model with [Advisor](https://swcstudiospace.github.io/continuum/docs/advisor), or share a live session with teammates using `/collab`.
- **Git-aware review and selective commits:** Inspect diffs and stage hunks in `/git`, review local changes or GitHub PRs and GitLab MRs with `/review`, and commit only the edits Continuum and its subagents made with `/commit`.
- **On-demand rules and deep extensibility:** Dormant [stream rules](https://swcstudiospace.github.io/continuum/docs/ttsr) interrupt and correct the model mid-stream only when it drifts. Extend Continuum with project context files, skills, Jinja prompt templates, MCP servers, plugins, TypeScript extensions, and native surface integration in [Tern](https://swcstudiospace.github.io/continuum/docs/tern).

## Related

- [Install & update](https://swcstudiospace.github.io/continuum/docs/install): installing from source, updating, and terminal requirements.
- [Quickstart](https://swcstudiospace.github.io/continuum/docs/quickstart): install Continuum, sign in, and finish a first coding task.
- [How Continuum works](https://swcstudiospace.github.io/continuum/docs/how-it-works): the full mental model in one page.
- [Coming from other agents](https://swcstudiospace.github.io/continuum/docs/coming-from): what Continuum reads from Claude Code, Codex, OpenCode, and pi.
