# Ways to extend Continuum

> Pick the right way to customize Continuum for what you want to change.

Continuum has several ways to change how it behaves, from a Markdown file of instructions to TypeScript that runs inside the agent. They differ in who triggers them, how much context they use, and how much work they take to write. Start with the simplest one that does the job.

## Choose a mechanism

| You want to | Use | Page |
|---|---|---|
| Tell Continuum how your project builds, tests, and is laid out | A context file (`AGENTS.md`) | [Context files](https://swcstudiospace.github.io/continuum/docs/context-files) |
| Keep a few hard rules in force for the whole session | `RULES.md` | [Context files](https://swcstudiospace.github.io/continuum/docs/context-files) |
| Teach a workflow that loads only when a task needs it | A skill | [Skills](https://swcstudiospace.github.io/continuum/docs/skills) |
| Save a prompt you type often as a `/command` | A prompt template | [Prompt templates & keywords](https://swcstudiospace.github.io/continuum/docs/prompt-templates) |
| Ask for deeper thinking or parallel work in one message | A magic keyword | [Prompt templates & keywords](https://swcstudiospace.github.io/continuum/docs/prompt-templates#magic-keywords) |
| Stop a specific mistake the moment the model writes it | A stream rule | [Stream rules](https://swcstudiospace.github.io/continuum/docs/ttsr) |
| Give Continuum access to an external service or data source | An MCP server | [MCP servers](https://swcstudiospace.github.io/continuum/docs/mcp) |
| Install something another person packaged | A plugin | [Plugins & marketplaces](https://swcstudiospace.github.io/continuum/docs/plugins) |
| Run your own code on agent events, or add tools and commands | An extension | [Authoring extensions](https://swcstudiospace.github.io/continuum/docs/extension-authoring) |
| Hand a kind of work to a specialist with its own model and tools | A subagent | [Subagents](https://swcstudiospace.github.io/continuum/docs/subagents) |
| Change colors, icons, or the status line | A theme | [Themes & status line](https://swcstudiospace.github.io/continuum/docs/themes) |
| Change a built-in behavior | A setting | [Settings](https://swcstudiospace.github.io/continuum/docs/settings) |

## Compare how they load

The main cost of a customization is context: text that the model reads on every request leaves less room for your work.

| Mechanism | Who triggers it | In context |
|---|---|---|
| Context file | Nobody; loaded at session start | Always, in full |
| `RULES.md` | Nobody; loaded at session start | Always, in full |
| Skill | The model, or you with `/skill:<name>` | Name and description always; the body only when used |
| Prompt template | You, by typing its command | Only when you run it |
| Magic keyword | You, by typing the word | Only for that message |
| Stream rule | The model's own output | Only when the rule fires |
| MCP server | The model, by calling its tools | Its tool descriptions; results when called |
| Subagent | The model, by delegating | A short description; the work happens in a separate context |
| Extension | Events inside Continuum | Whatever its tools and hooks add |

## When to pick each one

### Context files

Use a context file for facts that apply to nearly every task in a project: the build command, the test command, directory layout, and conventions. It is the first thing to write for a new repository. Keep it short, because all of it is sent on every request. If a section only matters for one kind of task, move it to a skill.

### Skills

Use a skill for a procedure that matters sometimes: how to cut a release, how to review a migration, how to write tests in one package. Continuum shows the model each skill's name and description, and the model reads the full playbook only when the task matches. Skills can carry scripts and reference files next to their instructions.

### Prompt templates

Use a prompt template when you keep typing the same request. A template is a Markdown file that becomes a slash command and accepts arguments. It adds nothing to the session until you run it. Choose a skill instead when the model should decide for itself that the instructions apply.

### Magic keywords

Use a magic keyword when you want a different way of working for one message without changing a setting. Typing `ultrathink` or `orchestrate` in a prompt adds hidden instructions for that turn only. The keywords are built in; you cannot define your own.

### Stream rules

Use a stream rule for a mistake you can describe with a pattern: a banned API, an unsafe shell fragment, a phrase the model keeps repeating. The rule stays out of context until the model produces a match, then Continuum stops the output and supplies the correction. Choose a context file instead for guidance that applies before any mistake is made.

### MCP servers

Use an MCP server when Continuum needs to reach something outside your repository: an issue tracker, a database, a design tool. MCP is an open protocol, so a server written for another agent works with Continuum. Choose a skill instead when a few shell commands and instructions already cover the job.

### Plugins

Use a plugin when you want to install a ready-made bundle. A plugin can package skills, commands, subagents, MCP servers, and extensions as one unit that you install, update, and remove together. Plugins come from marketplaces, which are catalogs you add with `/marketplace add`.

### Extensions

Use an extension when Markdown is not enough. An extension is TypeScript that runs inside Continuum. It can react to events such as a tool call starting, block or change that call, add tools the model can use, and add slash commands with their own logic. Extensions take the most work and have the most power, so reach for them last.

### Subagents

Use a subagent to give a kind of work its own context, model, and tool list. Continuum ships with several, and you can define more as Markdown files. Delegated work does not fill the main conversation; only the result comes back.

### Themes

Use a theme to change how Continuum looks. Themes are JSON files that set colors and symbols. They do not change what the model sees or does.

## Where the files go

Most customizations are files in one of two places: your user directory, which applies everywhere, or a project's `.continuum` directory, which applies in that project and can be committed.

| Mechanism | Project | User |
|---|---|---|
| Context file | `AGENTS.md` in the repository | `~/.continuum/agent/AGENTS.md` |
| Skill | `.continuum/skills/<name>/SKILL.md` | `~/.continuum/agent/skills/<name>/SKILL.md` |
| Prompt template | `.continuum/prompts/<name>.md` | `~/.continuum/agent/prompts/<name>.md` |
| Stream rule | `.continuum/rules/<name>.md` | `~/.continuum/agent/rules/<name>.md` |
| MCP server | `.continuum/mcp.json` | `~/.continuum/agent/mcp.json` |
| Subagent | `.continuum/agents/<name>.md` | `~/.continuum/agent/agents/<name>.md` |
| Extension | `.continuum/extensions/` | `~/.continuum/agent/extensions/` |
| Theme | none | `~/.continuum/agent/themes/<name>.json` |

Continuum also reads some project files written for other agents, such as `CLAUDE.md` and `.claude/skills/`. It never reads another agent's files from your home directory. See [Coming from other agents](https://swcstudiospace.github.io/continuum/docs/coming-from).

## See what is loaded

Run `/extensions` in a session. The dashboard lists what Continuum found: context files, skills, rules, commands, MCP servers, and extensions, each with its source and whether it is active, disabled, or shadowed by another item of the same name. You can turn items off from there.

Run `/context` to see how much of the context window each loaded file and skill uses.

After you install or edit a plugin, run `/reload keep`. Extension code needs a restart.

## Related

- [Settings](https://swcstudiospace.github.io/continuum/docs/settings): change built-in behavior before writing anything new
- [Context files](https://swcstudiospace.github.io/continuum/docs/context-files): the first customization most projects need
- [Plugins & marketplaces](https://swcstudiospace.github.io/continuum/docs/plugins): install packaged customizations
- [Authoring extensions](https://swcstudiospace.github.io/continuum/docs/extension-authoring): write hooks, tools, and commands in TypeScript
