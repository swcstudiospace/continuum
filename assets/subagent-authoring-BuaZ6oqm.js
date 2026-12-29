import{t as e}from"./jsx-runtime-BHwPObl3.js";import{n as t}from"./lib-RSm_LT27.js";var n=e(),r={group:`Build & integrate`,slug:`subagent-authoring`,title:`Authoring subagents`,lede:`Define a named specialist in one Markdown file, give it the tools and model it needs, and have Continuum delegate to it by name.`};function i(e){let r={a:`a`,blockquote:`blockquote`,code:`code`,h2:`h2`,li:`li`,ol:`ol`,p:`p`,pre:`pre`,strong:`strong`,table:`table`,tbody:`tbody`,td:`td`,th:`th`,thead:`thead`,tr:`tr`,ul:`ul`,...t(),...e.components};return(0,n.jsxs)(n.Fragment,{children:[(0,n.jsx)(r.p,{children:`A subagent definition is a Markdown file: frontmatter that names the agent and sets its tools and model, and a body that becomes its system prompt. Write one when you keep delegating the same kind of work, such as reviewing API changes or checking migrations.`}),`
`,(0,n.jsxs)(r.p,{children:[`A definition gives the work a name, fixed instructions, and a fixed set of tools. For instructions that the main session should follow itself, write a `,(0,n.jsx)(r.a,{href:`/docs/skills`,children:`skill`}),` instead. For how delegation works and how to watch running agents, see `,(0,n.jsx)(r.a,{href:`/docs/subagents`,children:`Subagents`}),`.`]}),`
`,(0,n.jsx)(r.h2,{id:`create-your-first-agent`,children:`Create your first agent`}),`
`,(0,n.jsxs)(r.p,{children:[`Save this as `,(0,n.jsx)(r.code,{children:`.continuum/agents/api-reviewer.md`}),` in your project:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-md`,children:`---
name: api-reviewer
description: Review API changes for compatibility, missing tests, and contract drift.
tools: read, grep, glob
---

Review the assigned API change.

Check exported types, HTTP behavior, tests, and documented contracts.
Report only concrete findings with file and line references. Do not edit files.
`})}),`
`,(0,n.jsx)(r.p,{children:`Then ask for it by name:`}),`
`,(0,n.jsxs)(r.blockquote,{children:[`
`,(0,n.jsx)(r.p,{children:`Use the api-reviewer subagent to review the current branch.`}),`
`]}),`
`,(0,n.jsx)(r.p,{children:`Continuum reads agent files again before each delegation. You do not need to restart after you add or edit one.`}),`
`,(0,n.jsxs)(r.p,{children:[`To check that Continuum found the file, run `,(0,n.jsx)(r.code,{children:`/agents`}),`. Press `,(0,n.jsx)(r.code,{children:`Ctrl+R`}),` there to reload the list, and `,(0,n.jsx)(r.code,{children:`Space`}),` to enable or disable the selected agent.`]}),`
`,(0,n.jsx)(r.h2,{id:`choose-where-it-lives`,children:`Choose where it lives`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Scope`}),(0,n.jsx)(r.th,{children:`Location`}),(0,n.jsx)(r.th,{children:`Use it for`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Project`}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`.continuum/agents/<name>.md`})}),(0,n.jsx)(r.td,{children:`Agents that belong to the repository and travel with it.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`User`}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`~/.continuum/agent/agents/<name>.md`})}),(0,n.jsx)(r.td,{children:`Your own agents, in every project.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Plugin`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`agents/<name>.md`}),` inside the plugin`]}),(0,n.jsxs)(r.td,{children:[`Agents you distribute. See `,(0,n.jsx)(r.a,{href:`/docs/extension-authoring#package-an-extension-as-a-plugin`,children:`Authoring extensions`}),`.`]})]})]})]}),`
`,(0,n.jsxs)(r.p,{children:[`With a named profile, the user folder is `,(0,n.jsx)(r.code,{children:`~/.continuum/profiles/<name>/agent/agents/`}),`. For the project folder, Continuum uses the nearest `,(0,n.jsx)(r.code,{children:`.continuum/agents`}),` directory at or above the current directory.`]}),`
`,(0,n.jsx)(r.p,{children:`When two definitions share a name, the first one in this order wins:`}),`
`,(0,n.jsxs)(r.ol,{children:[`
`,(0,n.jsx)(r.li,{children:`Project`}),`
`,(0,n.jsx)(r.li,{children:`User`}),`
`,(0,n.jsx)(r.li,{children:`Extension packages, then marketplace plugins`}),`
`,(0,n.jsx)(r.li,{children:`The agents that ship with Continuum`}),`
`]}),`
`,(0,n.jsx)(r.p,{children:`Names are case-sensitive. A project or user agent with the same name as a bundled one replaces it.`}),`
`,(0,n.jsxs)(r.p,{children:[`Continuum does not read `,(0,n.jsx)(r.code,{children:`.claude/agents`}),` or `,(0,n.jsx)(r.code,{children:`.codex/agents`}),`. Their file formats differ.`]}),`
`,(0,n.jsx)(r.h2,{id:`frontmatter-fields`,children:`Frontmatter fields`}),`
`,(0,n.jsxs)(r.p,{children:[`Only `,(0,n.jsx)(r.code,{children:`name`}),` and `,(0,n.jsx)(r.code,{children:`description`}),` are required. Keys can be written in kebab-case or camelCase.`]}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Field`}),(0,n.jsx)(r.th,{children:`Default`}),(0,n.jsx)(r.th,{children:`What it does`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`name`})}),(0,n.jsx)(r.td,{children:`required`}),(0,n.jsxs)(r.td,{children:[`The name you and the model use to pick the agent. `,(0,n.jsx)(r.code,{children:`main`}),` and `,(0,n.jsx)(r.code,{children:`sub`}),` are reserved.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`description`})}),(0,n.jsx)(r.td,{children:`required`}),(0,n.jsx)(r.td,{children:`When to use the agent. The main model reads this to decide whether to delegate.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`tools`})}),(0,n.jsx)(r.td,{children:`Continuum's default tools`}),(0,n.jsx)(r.td,{children:`The built-in tools the agent may use, as a comma-separated string or a list.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`model`})}),(0,n.jsx)(r.td,{children:`the parent session's model`}),(0,n.jsxs)(r.td,{children:[`One model, or several tried in order. A value such as `,(0,n.jsx)(r.code,{children:`"@smol"`}),` points at a `,(0,n.jsx)(r.a,{href:`/docs/roles`,children:`model role`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`thinking-level`})}),(0,n.jsx)(r.td,{children:`the model's own setting`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`off`}),`, `,(0,n.jsx)(r.code,{children:`auto`}),`, `,(0,n.jsx)(r.code,{children:`minimal`}),`, `,(0,n.jsx)(r.code,{children:`low`}),`, `,(0,n.jsx)(r.code,{children:`medium`}),`, `,(0,n.jsx)(r.code,{children:`high`}),`, `,(0,n.jsx)(r.code,{children:`xhigh`}),`, `,(0,n.jsx)(r.code,{children:`max`}),`, or `,(0,n.jsx)(r.code,{children:`persistent`}),`, subject to the model and task effort cap.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`spawns`})}),(0,n.jsx)(r.td,{children:`none`}),(0,n.jsxs)(r.td,{children:[`Agents this agent may delegate to: names, or `,(0,n.jsx)(r.code,{children:`*`}),` for any.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`autoload-skills`})}),(0,n.jsx)(r.td,{children:`none`}),(0,n.jsxs)(r.td,{children:[`Names of `,(0,n.jsx)(r.a,{href:`/docs/skills`,children:`skills`}),` to load before the first prompt. Unknown names are ignored.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`blocking`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`false`})}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`true`}),` makes the parent wait for this agent even when delegation runs in the background.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`output`})}),(0,n.jsx)(r.td,{children:`none`}),(0,n.jsxs)(r.td,{children:[`A schema for a structured result. Needs `,(0,n.jsx)(r.code,{children:`structured: true`}),` or the `,(0,n.jsx)(r.code,{children:`task.structured`}),` setting.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`structured`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`false`})}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`true`}),` makes the agent return a result checked against `,(0,n.jsx)(r.code,{children:`output`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`read-summarize`})}),(0,n.jsx)(r.td,{children:`inherited`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`false`}),` makes the `,(0,n.jsx)(r.code,{children:`read`}),` tool return files verbatim instead of structural summaries.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`prewalk`})}),(0,n.jsx)(r.td,{children:`off`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`true`}),` starts on the agent's model and hands off to a cheaper one at the first edit. A string picks the target. See `,(0,n.jsx)(r.a,{href:`/docs/prewalk`,children:`Prewalk`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`advisor`})}),(0,n.jsx)(r.td,{children:`off`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`true`}),` pairs the agent with the model in the `,(0,n.jsx)(r.code,{children:`advisor`}),` role. A string picks the model. See `,(0,n.jsx)(r.a,{href:`/docs/advisor`,children:`Advisor`}),`.`]})]})]})]}),`
`,(0,n.jsx)(r.h2,{id:`write-the-instructions`,children:`Write the instructions`}),`
`,(0,n.jsx)(r.p,{children:`The Markdown body is the agent's system prompt. Keep it about the role, and put the changing work in your request. "Review API compatibility" belongs in the file. "Review the pagination change on this branch" belongs in the prompt.`}),`
`,(0,n.jsx)(r.p,{children:`State these things:`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsx)(r.li,{children:`What the agent owns, and what it must not do.`}),`
`,(0,n.jsx)(r.li,{children:`The checks or steps to follow.`}),`
`,(0,n.jsx)(r.li,{children:`What its answer must contain, such as file and line references.`}),`
`,(0,n.jsx)(r.li,{children:`Whether it may edit files.`}),`
`]}),`
`,(0,n.jsxs)(r.p,{children:[`Write the `,(0,n.jsx)(r.code,{children:`description`}),` for the model that decides when to delegate. "Review database migrations for unsafe locks and missing rollbacks" works. "A helpful database expert" does not.`]}),`
`,(0,n.jsx)(r.h2,{id:`give-it-the-right-tools`,children:`Give it the right tools`}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`tools`}),` is an allowlist of built-in tools. Start with the smallest set that does the job:`]}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`The agent needs to`}),(0,n.jsx)(r.th,{children:`Give it`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Read and search code`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`read`}),`, `,(0,n.jsx)(r.code,{children:`grep`}),`, `,(0,n.jsx)(r.code,{children:`glob`}),`, `,(0,n.jsx)(r.code,{children:`find`})]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Navigate by symbol`}),(0,n.jsxs)(r.td,{children:[`add `,(0,n.jsx)(r.code,{children:`lsp`}),` or `,(0,n.jsx)(r.code,{children:`ast_grep`})]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Change files`}),(0,n.jsxs)(r.td,{children:[`add `,(0,n.jsx)(r.code,{children:`edit`}),` and `,(0,n.jsx)(r.code,{children:`write`})]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Run commands`}),(0,n.jsxs)(r.td,{children:[`add `,(0,n.jsx)(r.code,{children:`bash`}),`. A shell can also change files.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Look things up online`}),(0,n.jsxs)(r.td,{children:[`add `,(0,n.jsx)(r.code,{children:`web_search`})]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Delegate further`}),(0,n.jsxs)(r.td,{children:[`set `,(0,n.jsx)(r.code,{children:`spawns`})]})]})]})]}),`
`,(0,n.jsx)(r.p,{children:`Things to know:`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[`Leave `,(0,n.jsx)(r.code,{children:`tools`}),` out and the agent gets Continuum's default tools. That suits a general worker, not a reviewer.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.code,{children:`tools: []`}),` gives the agent no built-in tools.`]}),`
`,(0,n.jsx)(r.li,{children:`Tools from MCP servers and extensions are added on top of the list.`}),`
`,(0,n.jsx)(r.li,{children:`You do not list the tool an agent uses to hand back a structured result. Continuum adds it.`}),`
`]}),`
`,(0,n.jsxs)(r.p,{children:[`For the exact tool names, see `,(0,n.jsx)(r.a,{href:`/docs/tools`,children:`Built-in tools`}),`.`]}),`
`,(0,n.jsx)(r.h2,{id:`pick-the-model`,children:`Pick the model`}),`
`,(0,n.jsxs)(r.p,{children:[`Point `,(0,n.jsx)(r.code,{children:`model`}),` at a role, and map the role in your settings. The agent file stays the same when you change models:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-md`,children:`---
name: api-reviewer
description: Review API changes for compatibility, missing tests, and contract drift.
tools: read, grep, glob
model: "@review"
thinking-level: high
---
`})}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-yaml`,children:`modelRoles:
  review: openai/gpt-5.4:high
`})}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`model`}),` also accepts a concrete model such as `,(0,n.jsx)(r.code,{children:`openai/gpt-5-mini`}),`, or a list. Continuum tries the entries in order and uses the first one that is available.`]}),`
`,(0,n.jsxs)(r.p,{children:[`You can override an agent's model without editing its file. In `,(0,n.jsx)(r.code,{children:`/agents`}),`, select the agent and set its model, prewalk, or advisor. These choices are stored in `,(0,n.jsx)(r.code,{children:`task.agentModelOverrides`}),`, `,(0,n.jsx)(r.code,{children:`task.agentPrewalk`}),`, and `,(0,n.jsx)(r.code,{children:`task.agentAdvisor`}),`, and they win over the frontmatter.`]}),`
`,(0,n.jsx)(r.h2,{id:`let-an-agent-delegate`,children:`Let an agent delegate`}),`
`,(0,n.jsxs)(r.p,{children:[`An agent can start other agents only when `,(0,n.jsx)(r.code,{children:`spawns`}),` names them:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-md`,children:`---
name: release-lead
description: Coordinate a release check across reviewers.
spawns: api-reviewer, scout
---
`})}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`spawns: "*"`}),` allows any agent. How deep delegation can go is a setting:`]}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Setting`}),(0,n.jsx)(r.th,{children:`Default`}),(0,n.jsx)(r.th,{children:`What it does`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`task.maxRecursionDepth`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`1`})}),(0,n.jsxs)(r.td,{children:[`Generations of subagents allowed. `,(0,n.jsx)(r.code,{children:`1`}),` lets the main session delegate, but not its subagents. `,(0,n.jsx)(r.code,{children:`0`}),` turns subagents off. `,(0,n.jsx)(r.code,{children:`-1`}),` is unlimited.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`task.disabledAgents`})}),(0,n.jsx)(r.td,{children:`none`}),(0,n.jsx)(r.td,{children:`Agent names Continuum refuses to start.`})]})]})]}),`
`,(0,n.jsxs)(r.p,{children:[`With the default depth, an agent's `,(0,n.jsx)(r.code,{children:`spawns`}),` has no effect. Raise `,(0,n.jsx)(r.code,{children:`task.maxRecursionDepth`}),` to `,(0,n.jsx)(r.code,{children:`2`}),` to let your agents delegate.`]}),`
`,(0,n.jsx)(r.h2,{id:`return-a-structured-result`,children:`Return a structured result`}),`
`,(0,n.jsxs)(r.p,{children:[`Give the agent an `,(0,n.jsx)(r.code,{children:`output`}),` schema when a script or another agent consumes its answer:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-md`,children:`---
name: api-reviewer
description: Review API changes for compatibility, missing tests, and contract drift.
tools: read, grep, glob
structured: true
output:
  properties:
    verdict:
      enum: [compatible, breaking]
    summary:
      type: string
  optionalProperties:
    findings:
      elements:
        properties:
          file_path:
            type: string
          body:
            type: string
---
`})}),`
`,(0,n.jsxs)(r.p,{children:[`The agent then returns an object that Continuum checks against the schema, instead of a prose message. Without `,(0,n.jsx)(r.code,{children:`structured: true`}),`, the schema applies only when the `,(0,n.jsx)(r.code,{children:`task.structured`}),` setting is on.`]}),`
`,(0,n.jsx)(r.h2,{id:`start-from-a-bundled-agent`,children:`Start from a bundled agent`}),`
`,(0,n.jsxs)(r.p,{children:[`Continuum ships with `,(0,n.jsx)(r.code,{children:`task`}),`, `,(0,n.jsx)(r.code,{children:`sonic`}),`, `,(0,n.jsx)(r.code,{children:`scout`}),`, `,(0,n.jsx)(r.code,{children:`reviewer`}),`, and `,(0,n.jsx)(r.code,{children:`security-reviewer`}),`. To copy their definitions to disk as a starting point:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`continuum agents unpack            # into ~/.continuum/agent/agents
continuum agents unpack --project  # into .continuum/agents
`})}),`
`,(0,n.jsxs)(r.p,{children:[`Add `,(0,n.jsx)(r.code,{children:`--force`}),` to overwrite files that exist. Delete the copies you do not change. Each one you keep replaces the bundled agent of the same name, and stops receiving updates.`]}),`
`,(0,n.jsx)(r.h2,{id:`troubleshooting`,children:`Troubleshooting`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Symptom`}),(0,n.jsx)(r.th,{children:`Fix`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[`The agent is missing from `,(0,n.jsx)(r.code,{children:`/agents`})]}),(0,n.jsxs)(r.td,{children:[`Press `,(0,n.jsx)(r.code,{children:`Ctrl+R`}),`. Check that the file ends in `,(0,n.jsx)(r.code,{children:`.md`}),`, sits directly in an `,(0,n.jsx)(r.code,{children:`agents`}),` folder, and has both `,(0,n.jsx)(r.code,{children:`name`}),` and `,(0,n.jsx)(r.code,{children:`description`}),`. A file with broken frontmatter is skipped.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.strong,{children:`Unknown agent "name". Available: ...`})}),(0,n.jsx)(r.td,{children:`The name does not match exactly. Names are case-sensitive.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`The wrong definition runs`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`/agents`}),` shows the file that won. Look for the same `,(0,n.jsx)(r.code,{children:`name`}),` in a project or user folder.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Continuum does not pick the agent on its own`}),(0,n.jsxs)(r.td,{children:[`Ask for it by name, and make the `,(0,n.jsx)(r.code,{children:`description`}),` say what sets it apart. Check that it is enabled in `,(0,n.jsx)(r.code,{children:`/agents`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`The model does not resolve`}),(0,n.jsxs)(r.td,{children:[`Check that the model or the role in `,(0,n.jsx)(r.code,{children:`model`}),` is set up and signed in. List more than one model for a fallback.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`The agent cannot use a tool`}),(0,n.jsxs)(r.td,{children:[`Add the tool's exact name to `,(0,n.jsx)(r.code,{children:`tools`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`The agent cannot delegate`}),(0,n.jsxs)(r.td,{children:[`Set `,(0,n.jsx)(r.code,{children:`spawns`}),`, and raise `,(0,n.jsx)(r.code,{children:`task.maxRecursionDepth`}),` above `,(0,n.jsx)(r.code,{children:`1`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`A plugin's agent does not appear`}),(0,n.jsxs)(r.td,{children:[`Run `,(0,n.jsx)(r.code,{children:`/reload keep`}),`.`]})]})]})]}),`
`,(0,n.jsx)(r.h2,{id:`related`,children:`Related`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/subagents`,children:`Subagents`}),`: delegate work and watch agents run.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/roles`,children:`Models & roles`}),`: define the roles that `,(0,n.jsx)(r.code,{children:`model`}),` points at.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/skills`,children:`Skills`}),`: instructions an agent can load with `,(0,n.jsx)(r.code,{children:`autoload-skills`}),`.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/tools`,children:`Built-in tools`}),`: the names you can put in `,(0,n.jsx)(r.code,{children:`tools`}),`.`]}),`
`]})]})}function a(e={}){let{wrapper:r}={...t(),...e.components};return r?(0,n.jsx)(r,{...e,children:(0,n.jsx)(i,{...e})}):i(e)}export{a as default,r as meta};