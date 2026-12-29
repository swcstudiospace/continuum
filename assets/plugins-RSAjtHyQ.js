import{t as e}from"./jsx-runtime-BHwPObl3.js";import{n as t}from"./lib-RSm_LT27.js";var n=e(),r={group:`Customize`,slug:`plugins`,title:`Plugins & marketplaces`,lede:`Install packaged skills, commands, agents, tools, and MCP servers, and keep them up to date.`};function i(e){let r={a:`a`,blockquote:`blockquote`,code:`code`,h2:`h2`,li:`li`,p:`p`,pre:`pre`,strong:`strong`,table:`table`,tbody:`tbody`,td:`td`,th:`th`,thead:`thead`,tr:`tr`,ul:`ul`,...t(),...e.components};return(0,n.jsxs)(n.Fragment,{children:[(0,n.jsx)(r.p,{children:`A plugin is a package that adds several things to Continuum at once: skills, slash commands, subagents, rules, hooks, tools, and MCP or language server configuration. Install one when you want a set of related behavior that someone else maintains.`}),`
`,(0,n.jsx)(r.p,{children:`A marketplace is a catalog of plugins, usually a Git repository. You add a marketplace once, then install its plugins by short name. Continuum reads the same catalog format as Claude Code, so Claude Code marketplaces work as they are.`}),`
`,(0,n.jsxs)(r.blockquote,{children:[`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.strong,{children:`Warning:`}),` Plugins are trusted code. A plugin can run commands, read files, and use the network with your permissions. Continuum does not review or sandbox them. Install only from publishers you trust.`]}),`
`]}),`
`,(0,n.jsx)(r.h2,{id:`install-your-first-plugin`,children:`Install your first plugin`}),`
`,(0,n.jsx)(r.p,{children:`Inside a session, add a marketplace, browse it, and install a plugin:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-text`,children:`/marketplace add anthropics/claude-plugins-official
/marketplace
`})}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`/marketplace`}),` opens a browser of every plugin in the catalogs you added. Select one to install it.`]}),`
`,(0,n.jsx)(r.p,{children:`To install by name instead:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-text`,children:`/marketplace install code-review@claude-plugins-official
/reload keep
`})}),`
`,(0,n.jsxs)(r.p,{children:[`Plugins are always named `,(0,n.jsx)(r.code,{children:`name@marketplace`}),`. After `,(0,n.jsx)(r.code,{children:`/reload keep`}),`, the plugin's skills and commands are available in the current session.`]}),`
`,(0,n.jsx)(r.p,{children:`The same steps work from your shell:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`continuum plugin marketplace add anthropics/claude-plugins-official
continuum plugin discover claude-plugins-official
continuum plugin install code-review@claude-plugins-official
`})}),`
`,(0,n.jsx)(r.h2,{id:`choose-where-a-plugin-applies`,children:`Choose where a plugin applies`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Scope`}),(0,n.jsx)(r.th,{children:`Flag`}),(0,n.jsx)(r.th,{children:`Applies to`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`User`}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`--scope user`})}),(0,n.jsx)(r.td,{children:`Every project. This is the default.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Project`}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`--scope project`})}),(0,n.jsx)(r.td,{children:`Only the current project.`})]})]})]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-text`,children:`/marketplace install --scope project code-review@claude-plugins-official
`})}),`
`,(0,n.jsxs)(r.p,{children:[`If a plugin is installed in both scopes, the project copy is the one Continuum loads. A disabled project copy does not hide the user copy. When both exist, pass `,(0,n.jsx)(r.code,{children:`--scope`}),` to say which copy you want to enable, disable, upgrade, or uninstall.`]}),`
`,(0,n.jsx)(r.p,{children:`Project scope controls where a plugin loads. It does not limit what the plugin can do.`}),`
`,(0,n.jsx)(r.h2,{id:`add-a-marketplace`,children:`Add a marketplace`}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`/marketplace add`}),` accepts these sources:`]}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Source`}),(0,n.jsx)(r.th,{children:`Example`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`GitHub repository`}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`anthropics/claude-plugins-official`})})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Git URL`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`https://github.com/org/repo`}),` or `,(0,n.jsx)(r.code,{children:`git@github.com:org/repo.git`})]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[`Catalog URL ending in `,(0,n.jsx)(r.code,{children:`.json`})]}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`https://plugins.example.com/marketplace.json`})})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Local directory`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`./my-marketplace`}),`, `,(0,n.jsx)(r.code,{children:`~/my-marketplace`}),`, or an absolute path`]})]})]})]}),`
`,(0,n.jsx)(r.p,{children:`Adding a marketplace only fetches its catalog. Nothing is installed until you install a plugin.`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Command`}),(0,n.jsx)(r.th,{children:`What it does`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`/marketplace list`})}),(0,n.jsx)(r.td,{children:`List the marketplaces you added.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`/marketplace discover [marketplace]`})}),(0,n.jsx)(r.td,{children:`List available plugins, optionally from one marketplace.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`/marketplace update [name]`})}),(0,n.jsx)(r.td,{children:`Fetch the latest catalog for one marketplace, or all of them.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`/marketplace remove <name>`})}),(0,n.jsx)(r.td,{children:`Remove a marketplace. Plugins you installed from it stay installed.`})]})]})]}),`
`,(0,n.jsxs)(r.p,{children:[`Continuum has no central store. `,(0,n.jsx)(r.code,{children:`/marketplace discover`}),` searches only the catalogs you added. Get a marketplace source from the publisher's own site or repository.`]}),`
`,(0,n.jsx)(r.h2,{id:`install-from-npm-git-or-a-local-folder`,children:`Install from npm, Git, or a local folder`}),`
`,(0,n.jsx)(r.p,{children:`A plugin does not have to come from a marketplace. From your shell:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`continuum plugin install @scope/plugin@1.2.3
continuum plugin install 'github:org/repo#v1.4.0'
continuum plugin install 'https://github.com/org/repo.git#v1.4.0'
continuum plugin install ./path/to/plugin
`})}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`gitlab:`}),`, `,(0,n.jsx)(r.code,{children:`bitbucket:`}),`, `,(0,n.jsx)(r.code,{children:`codeberg:`}),`, and `,(0,n.jsx)(r.code,{children:`sourcehut:`}),` prefixes work like `,(0,n.jsx)(r.code,{children:`github:`}),`. A local path is linked, not copied, so your edits to the folder take effect on the next reload. `,(0,n.jsx)(r.code,{children:`continuum plugin link <path>`}),` does the same thing.`]}),`
`,(0,n.jsxs)(r.p,{children:[`These plugins are always installed for every project. `,(0,n.jsx)(r.code,{children:`--scope`}),` applies only to marketplace plugins.`]}),`
`,(0,n.jsxs)(r.p,{children:[`Add `,(0,n.jsx)(r.code,{children:`--dry-run`}),` to see what an install would do without changing anything. `,(0,n.jsx)(r.code,{children:`continuum install <source>`}),` is a shorter form of `,(0,n.jsx)(r.code,{children:`continuum plugin install`}),`.`]}),`
`,(0,n.jsx)(r.h2,{id:`see-what-is-installed`,children:`See what is installed`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-text`,children:`/plugins
`})}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`/plugins`}),` lists every installed plugin with its version, scope, and whether it is disabled. `,(0,n.jsx)(r.code,{children:`/extensions`}),` opens a dashboard of what Continuum discovered, such as skills, hooks, MCP servers, and context files, with the source of each one and a switch to turn it off.`]}),`
`,(0,n.jsxs)(r.p,{children:[`From your shell, `,(0,n.jsx)(r.code,{children:`continuum plugin list`}),` prints the same list. Add `,(0,n.jsx)(r.code,{children:`--json`}),` for scripts.`]}),`
`,(0,n.jsx)(r.h2,{id:`turn-a-plugin-off-and-on`,children:`Turn a plugin off and on`}),`
`,(0,n.jsx)(r.p,{children:`Disable a plugin to stop loading it without removing its files or settings:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-text`,children:`/plugins disable code-review@claude-plugins-official
/plugins enable code-review@claude-plugins-official
`})}),`
`,(0,n.jsxs)(r.p,{children:[`Both commands refresh the current session. From your shell, use `,(0,n.jsx)(r.code,{children:`continuum plugin disable <plugin>`}),` and `,(0,n.jsx)(r.code,{children:`continuum plugin enable <plugin>`}),`.`]}),`
`,(0,n.jsx)(r.p,{children:`Some npm plugins have optional features you can switch separately:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`continuum plugin features @scope/plugin
continuum plugin features @scope/plugin --enable search,web
continuum plugin features @scope/plugin --disable web
`})}),`
`,(0,n.jsxs)(r.p,{children:[`To pick features at install time, put them in brackets and quote the argument: `,(0,n.jsx)(r.code,{children:`continuum plugin install '@scope/plugin[search,web]'`}),`. Use `,(0,n.jsx)(r.code,{children:`[*]`}),` for all features and `,(0,n.jsx)(r.code,{children:`[]`}),` for none.`]}),`
`,(0,n.jsxs)(r.p,{children:[`Plugins that declare settings store them with `,(0,n.jsx)(r.code,{children:`continuum plugin config`}),`:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`continuum plugin config list @scope/plugin
continuum plugin config set @scope/plugin apiKey sk-example
`})}),`
`,(0,n.jsx)(r.h2,{id:`update-plugins`,children:`Update plugins`}),`
`,(0,n.jsx)(r.p,{children:`Updating a marketplace and upgrading a plugin are separate steps. The first fetches the catalog. The second replaces the installed code.`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-text`,children:`/marketplace update
/marketplace upgrade
/reload keep
`})}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`/marketplace upgrade`}),` upgrades every marketplace plugin with a newer version in its catalog. Pass `,(0,n.jsx)(r.code,{children:`name@marketplace`}),` to upgrade one. From your shell, `,(0,n.jsx)(r.code,{children:`continuum update --plugins`}),` does the same, and `,(0,n.jsx)(r.code,{children:`continuum update --plugins --check`}),` lists what would change.`]}),`
`,(0,n.jsx)(r.p,{children:`For npm and Git plugins, upgrade by package name, or install a specific version:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`continuum plugin upgrade @scope/plugin
continuum plugin install @scope/plugin@1.3.0
`})}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`upgrade`}),` moves an npm plugin to its latest published version and re-fetches a Git plugin at the ref you installed.`]}),`
`,(0,n.jsx)(r.p,{children:`Continuum also checks for plugin updates when it starts:`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Setting`}),(0,n.jsx)(r.th,{children:`Default`}),(0,n.jsx)(r.th,{children:`What it does`})]})}),(0,n.jsx)(r.tbody,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`marketplace.autoUpdate`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`notify`})}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`off`}),` does not check. `,(0,n.jsx)(r.code,{children:`notify`}),` refreshes catalogs at startup and installs nothing; run `,(0,n.jsx)(r.code,{children:`/marketplace upgrade`}),` to apply updates. `,(0,n.jsx)(r.code,{children:`auto`}),` checks and installs updates.`]})]})})]}),`
`,(0,n.jsxs)(r.p,{children:[`Use `,(0,n.jsx)(r.code,{children:`off`}),` when you want to read every change before it runs. `,(0,n.jsx)(r.code,{children:`auto`}),` lets a publisher ship new code to you without a prompt.`]}),`
`,(0,n.jsx)(r.h2,{id:`remove-a-plugin`,children:`Remove a plugin`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-text`,children:`/marketplace uninstall code-review@claude-plugins-official
`})}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`/marketplace uninstall`}),` with no name opens a picker. From your shell:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`continuum plugin uninstall code-review@claude-plugins-official
continuum plugin uninstall @scope/plugin
`})}),`
`,(0,n.jsx)(r.p,{children:`Removing a marketplace does not uninstall its plugins. Uninstall them first if you no longer trust the source.`}),`
`,(0,n.jsx)(r.h2,{id:`reload-or-restart`,children:`Reload or restart`}),`
`,(0,n.jsx)(r.p,{children:`Changes to plugins do not always reach a session that is already running.`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`You changed`}),(0,n.jsx)(r.th,{children:`Do this`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Skills, slash commands, subagents, or MCP servers`}),(0,n.jsxs)(r.td,{children:[`Run `,(0,n.jsx)(r.code,{children:`/reload keep`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Hooks, custom tools, or extension code`}),(0,n.jsx)(r.td,{children:`Restart Continuum.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Anything, from your shell`}),(0,n.jsxs)(r.td,{children:[`Run `,(0,n.jsx)(r.code,{children:`/reload keep`}),` in open sessions, or restart them.`]})]})]})]}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`/reload keep`}),` reloads skills, slash commands, task agents, and MCP servers without breaking the prompt cache; the model sees the changes at its next prompt refresh, or right away with `,(0,n.jsx)(r.code,{children:`/reload`}),`. Extension hooks and tools are unchanged until you restart Continuum. When in doubt, restart.`]}),`
`,(0,n.jsx)(r.h2,{id:`check-a-plugin-before-you-install-it`,children:`Check a plugin before you install it`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsx)(r.li,{children:`Confirm the repository or domain belongs to the publisher you expect.`}),`
`,(0,n.jsx)(r.li,{children:`Read the marketplace's catalog file and follow each plugin's source. A catalog you trust can point at someone else's repository.`}),`
`,(0,n.jsx)(r.li,{children:`Look at the plugin's hooks, server commands, and extension code.`}),`
`,(0,n.jsx)(r.li,{children:`Try it at project scope first.`}),`
`]}),`
`,(0,n.jsx)(r.h2,{id:`troubleshooting`,children:`Troubleshooting`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Symptom`}),(0,n.jsx)(r.th,{children:`Fix`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`A marketplace adds, but no plugins appear`}),(0,n.jsxs)(r.td,{children:[`Run `,(0,n.jsx)(r.code,{children:`/marketplace update <name>`}),`, then `,(0,n.jsx)(r.code,{children:`/marketplace discover <name>`}),`. Use the name the catalog declares, which can differ from the repository name.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`The catalog cannot be found`}),(0,n.jsxs)(r.td,{children:[`The repository needs `,(0,n.jsx)(r.code,{children:`.continuum-plugin/marketplace.json`}),` or `,(0,n.jsx)(r.code,{children:`.claude-plugin/marketplace.json`}),` at its root. Start a relative local path with `,(0,n.jsx)(r.code,{children:`./`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`An installed plugin does nothing`}),(0,n.jsxs)(r.td,{children:[`Run `,(0,n.jsx)(r.code,{children:`/marketplace installed`}),` to confirm the name and scope, then `,(0,n.jsx)(r.code,{children:`/reload keep`}),`. Restart Continuum if the plugin adds hooks or tools.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`/marketplace update`}),` did not change the plugin`]}),(0,n.jsxs)(r.td,{children:[`It only fetches the catalog. Run `,(0,n.jsx)(r.code,{children:`/marketplace upgrade name@marketplace`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`continuum plugin install name@marketplace`}),` looks for an npm package`]}),(0,n.jsxs)(r.td,{children:[`Add the marketplace first with `,(0,n.jsx)(r.code,{children:`continuum plugin marketplace add`}),`. Check the name with `,(0,n.jsx)(r.code,{children:`continuum plugin marketplace list`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`An npm plugin fails to load`}),(0,n.jsxs)(r.td,{children:[`Run `,(0,n.jsx)(r.code,{children:`continuum plugin doctor`}),` to check the plugin directory and installed packages. Add `,(0,n.jsx)(r.code,{children:`--fix`}),` to let it repair what it can.`]})]})]})]}),`
`,(0,n.jsx)(r.h2,{id:`related`,children:`Related`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/extend`,children:`Ways to extend Continuum`}),`: decide between a plugin, a skill, an MCP server, and an extension.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/skills`,children:`Skills`}),`: the playbooks most plugins ship.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/mcp`,children:`MCP servers`}),`: servers a plugin can add.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/extension-authoring`,children:`Authoring extensions`}),`: build and publish your own plugin or marketplace.`]}),`
`]})]})}function a(e={}){let{wrapper:r}={...t(),...e.components};return r?(0,n.jsx)(r,{...e,children:(0,n.jsx)(i,{...e})}):i(e)}export{a as default,r as meta};