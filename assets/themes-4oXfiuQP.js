import{t as e}from"./jsx-runtime-BHwPObl3.js";import{n as t}from"./lib-RSm_LT27.js";var n=e(),r={group:`Customize`,slug:`themes`,title:`Themes & status line`,lede:`Pick a color theme, write your own palette, swap individual symbols, and choose what the status line shows.`};function i(e){let r={a:`a`,code:`code`,h2:`h2`,h3:`h3`,li:`li`,p:`p`,pre:`pre`,strong:`strong`,table:`table`,tbody:`tbody`,td:`td`,th:`th`,thead:`thead`,tr:`tr`,ul:`ul`,...t(),...e.components};return(0,n.jsxs)(n.Fragment,{children:[(0,n.jsx)(r.p,{children:`A theme sets the colors of everything Continuum draws: text, borders, Markdown, syntax highlighting, diffs, and the status line. It can also change the symbols Continuum uses for icons and key hints. The status line is the row of segments next to the prompt that shows the model, the path, git state, context use, and cost.`}),`
`,(0,n.jsx)(r.h2,{id:`choose-a-theme`,children:`Choose a theme`}),`
`,(0,n.jsxs)(r.p,{children:[`Run `,(0,n.jsx)(r.code,{children:`/settings`}),`, open `,(0,n.jsx)(r.strong,{children:`Appearance`}),`, and select `,(0,n.jsx)(r.strong,{children:`Dark Theme`}),` or `,(0,n.jsx)(r.strong,{children:`Light Theme`}),`. Moving through the list previews each theme. Press `,(0,n.jsx)(r.code,{children:`Enter`}),` to keep one or `,(0,n.jsx)(r.code,{children:`Esc`}),` to go back to the previous theme.`]}),`
`,(0,n.jsx)(r.p,{children:`Continuum keeps two theme slots and uses the one that matches your terminal background. When your terminal switches between dark and light, Continuum follows.`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Setting`}),(0,n.jsx)(r.th,{children:`Default`}),(0,n.jsx)(r.th,{children:`What it does`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`theme.dark`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`continuum`})}),(0,n.jsx)(r.td,{children:`Theme for dark terminal backgrounds.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`theme.light`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`continuum-light`})}),(0,n.jsx)(r.td,{children:`Theme for light terminal backgrounds.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`symbolPreset`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`unicode`})}),(0,n.jsxs)(r.td,{children:[`Symbol set: `,(0,n.jsx)(r.code,{children:`unicode`}),`, `,(0,n.jsx)(r.code,{children:`nerd`}),` (needs a Nerd Font), or `,(0,n.jsx)(r.code,{children:`ascii`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`colorBlindMode`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`false`})}),(0,n.jsx)(r.td,{children:`Show diff additions in blue instead of green.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`tui.colorfulMarkdown`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`true`})}),(0,n.jsx)(r.td,{children:`Color headings, bold, italics, and inline code from the terminal palette.`})]})]})]}),`
`,(0,n.jsxs)(r.p,{children:[`You can also set them in `,(0,n.jsx)(r.code,{children:`~/.continuum/agent/config.yml`}),`:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-yaml`,children:`theme:
  dark: dark-catppuccin
  light: light-solarized
`})}),`
`,(0,n.jsxs)(r.p,{children:[`Continuum ships about a hundred themes, including `,(0,n.jsx)(r.code,{children:`titanium`}),`, `,(0,n.jsx)(r.code,{children:`light`}),`, `,(0,n.jsx)(r.code,{children:`dark-dracula`}),`, `,(0,n.jsx)(r.code,{children:`dark-nord`}),`, `,(0,n.jsx)(r.code,{children:`dark-gruvbox`}),`, `,(0,n.jsx)(r.code,{children:`dark-tokyo-night`}),`, `,(0,n.jsx)(r.code,{children:`light-github`}),`, and `,(0,n.jsx)(r.code,{children:`dark-terminal`}),`, which uses your terminal's own colors. The list in `,(0,n.jsx)(r.code,{children:`/settings`}),` is the full catalog.`]}),`
`,(0,n.jsx)(r.p,{children:`If Continuum cannot tell whether your terminal is dark or light, it uses the dark slot.`}),`
`,(0,n.jsx)(r.h2,{id:`write-your-own-theme`,children:`Write your own theme`}),`
`,(0,n.jsxs)(r.p,{children:[`A custom theme is one JSON file in `,(0,n.jsx)(r.code,{children:`~/.continuum/agent/themes/`}),`. The file name without `,(0,n.jsx)(r.code,{children:`.json`}),` is the theme's name. With a named profile, the folder is `,(0,n.jsx)(r.code,{children:`~/.continuum/profiles/<name>/agent/themes/`}),`.`]}),`
`,(0,n.jsxs)(r.p,{children:[`Save this as `,(0,n.jsx)(r.code,{children:`~/.continuum/agent/themes/ink.json`}),`:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-json`,children:`{
  "name": "ink",
  "vars": {
    "fg": "#e6edf3",
    "muted": "#8b949e",
    "dim": "#6e7681",
    "accent": "#79c0ff",
    "green": "#56d364",
    "red": "#ff7b72",
    "yellow": "#e3b341",
    "purple": "#d2a8ff",
    "panel": "#161b22",
    "selected": "#26364a",
    "border": "#30363d"
  },
  "colors": {
    "accent": "accent",
    "border": "border",
    "borderAccent": "accent",
    "borderMuted": "border",
    "success": "green",
    "error": "red",
    "warning": "yellow",
    "muted": "muted",
    "dim": "dim",
    "text": "fg",
    "thinkingText": "muted",

    "selectedBg": "selected",
    "userMessageBg": "panel",
    "customMessageBg": "panel",
    "toolPendingBg": "panel",
    "toolSuccessBg": "#14251a",
    "toolErrorBg": "#2d1719",
    "statusLineBg": "panel",

    "userMessageText": "fg",
    "customMessageText": "fg",
    "customMessageLabel": "accent",
    "toolTitle": "fg",
    "toolOutput": "muted",

    "mdHeading": "accent",
    "mdLink": "accent",
    "mdLinkUrl": "muted",
    "mdCode": "yellow",
    "mdCodeBlock": "fg",
    "mdCodeBlockBorder": "border",
    "mdQuote": "muted",
    "mdQuoteBorder": "border",
    "mdHr": "border",
    "mdListBullet": "accent",

    "toolDiffAdded": "green",
    "toolDiffRemoved": "red",
    "toolDiffContext": "muted",

    "syntaxComment": "muted",
    "syntaxKeyword": "purple",
    "syntaxFunction": "accent",
    "syntaxVariable": "fg",
    "syntaxString": "green",
    "syntaxNumber": "yellow",
    "syntaxType": "accent",
    "syntaxOperator": "red",
    "syntaxPunctuation": "muted",

    "thinkingOff": "dim",
    "thinkingMinimal": "muted",
    "thinkingLow": "accent",
    "thinkingMedium": "green",
    "thinkingHigh": "yellow",
    "thinkingXhigh": "purple",
    "bashMode": "green",
    "pythonMode": "yellow",

    "statusLineSep": "dim",
    "statusLineModel": "purple",
    "statusLinePath": "accent",
    "statusLineGitClean": "green",
    "statusLineGitDirty": "yellow",
    "statusLineContext": "accent",
    "statusLineSpend": "muted",
    "statusLineStaged": "green",
    "statusLineDirty": "yellow",
    "statusLineUntracked": "red",
    "statusLineOutput": "fg",
    "statusLineCost": "yellow",
    "statusLineSubagents": "purple"
  }
}
`})}),`
`,(0,n.jsxs)(r.p,{children:[`Then open `,(0,n.jsx)(r.code,{children:`/settings`}),` and select `,(0,n.jsx)(r.code,{children:`ink`}),` under `,(0,n.jsx)(r.strong,{children:`Dark Theme`}),`.`]}),`
`,(0,n.jsx)(r.p,{children:`While a custom theme is active, Continuum watches its file. Save a valid change and the screen repaints. If you save a broken file, Continuum keeps the last version that loaded.`}),`
`,(0,n.jsx)(r.h3,{id:`color-values`,children:`Color values`}),`
`,(0,n.jsxs)(r.p,{children:[`Every key in `,(0,n.jsx)(r.code,{children:`colors`}),` above is required. Each value is one of:`]}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Value`}),(0,n.jsx)(r.th,{children:`Meaning`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`"#RRGGBB"`})}),(0,n.jsx)(r.td,{children:`An RGB color.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[`A number from `,(0,n.jsx)(r.code,{children:`0`}),` to `,(0,n.jsx)(r.code,{children:`255`})]}),(0,n.jsx)(r.td,{children:`A color from the terminal's 256-color palette.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[`A name from `,(0,n.jsx)(r.code,{children:`vars`})]}),(0,n.jsx)(r.td,{children:`The value of that variable. Variables can point at other variables.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`""`})}),(0,n.jsx)(r.td,{children:`The terminal's default foreground or background.`})]})]})]}),`
`,(0,n.jsx)(r.p,{children:`These keys are optional:`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Key`}),(0,n.jsx)(r.th,{children:`When you leave it out`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`assistantMessageText`})}),(0,n.jsx)(r.td,{children:`The assistant's prose uses the terminal's default text color.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`mdExtensionLink`})}),(0,n.jsxs)(r.td,{children:[`Continuum derives a muted version of `,(0,n.jsx)(r.code,{children:`mdLink`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`thinkingMax`})}),(0,n.jsxs)(r.td,{children:[`Uses `,(0,n.jsx)(r.code,{children:`thinkingXhigh`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`btwMode`})}),(0,n.jsxs)(r.td,{children:[`Uses `,(0,n.jsx)(r.code,{children:`accent`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`subagent1`}),` to `,(0,n.jsx)(r.code,{children:`subagent6`})]}),(0,n.jsx)(r.td,{children:`Continuum picks subagent name colors that contrast with the theme.`})]})]})]}),`
`,(0,n.jsx)(r.p,{children:`A custom theme cannot reuse the name of a bundled theme. The bundled one wins.`}),`
`,(0,n.jsx)(r.h2,{id:`override-symbols`,children:`Override symbols`}),`
`,(0,n.jsxs)(r.p,{children:[`A theme can pick a symbol preset and replace individual symbols. Add a `,(0,n.jsx)(r.code,{children:`symbols`}),` block next to `,(0,n.jsx)(r.code,{children:`colors`}),`:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-json`,children:`{
  "symbols": {
    "preset": "unicode",
    "overrides": {
      "key.esc": "esc",
      "key.enter": "↵",
      "mention.file": "▪",
      "status.success": "ok"
    },
    "spinnerFrames": [".", "o", "O", "o"]
  }
}
`})}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Key group`}),(0,n.jsx)(r.th,{children:`What it changes`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`key.*`})}),(0,n.jsxs)(r.td,{children:[`Glyphs in key hints: `,(0,n.jsx)(r.code,{children:`key.esc`}),`, `,(0,n.jsx)(r.code,{children:`key.enter`}),`, `,(0,n.jsx)(r.code,{children:`key.tab`}),`, `,(0,n.jsx)(r.code,{children:`key.space`}),`, `,(0,n.jsx)(r.code,{children:`key.backspace`}),`, `,(0,n.jsx)(r.code,{children:`key.delete`}),`, `,(0,n.jsx)(r.code,{children:`key.up`}),`, `,(0,n.jsx)(r.code,{children:`key.down`}),`, `,(0,n.jsx)(r.code,{children:`key.left`}),`, `,(0,n.jsx)(r.code,{children:`key.right`}),`, `,(0,n.jsx)(r.code,{children:`key.ctrl`}),`, `,(0,n.jsx)(r.code,{children:`key.alt`}),`, `,(0,n.jsx)(r.code,{children:`key.shift`}),`, `,(0,n.jsx)(r.code,{children:`key.super`}),`, and `,(0,n.jsx)(r.code,{children:`key.joiner`}),` between keys.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`mention.*`})}),(0,n.jsxs)(r.td,{children:[`Icons in the `,(0,n.jsx)(r.code,{children:`@`}),` mention menu and mention chips: `,(0,n.jsx)(r.code,{children:`mention.file`}),`, `,(0,n.jsx)(r.code,{children:`mention.folder`}),`, `,(0,n.jsx)(r.code,{children:`mention.model`}),`, `,(0,n.jsx)(r.code,{children:`mention.agent`}),`, `,(0,n.jsx)(r.code,{children:`mention.session`}),`, `,(0,n.jsx)(r.code,{children:`mention.git`}),`, `,(0,n.jsx)(r.code,{children:`mention.diff`}),`, `,(0,n.jsx)(r.code,{children:`mention.branch`}),`, `,(0,n.jsx)(r.code,{children:`mention.commit`}),`, `,(0,n.jsx)(r.code,{children:`mention.tag`}),`, `,(0,n.jsx)(r.code,{children:`mention.issue`}),`, `,(0,n.jsx)(r.code,{children:`mention.pr`}),`, `,(0,n.jsx)(r.code,{children:`mention.integration`}),`, `,(0,n.jsx)(r.code,{children:`mention.ssh`}),`, `,(0,n.jsx)(r.code,{children:`mention.peer`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`status.*`}),`, `,(0,n.jsx)(r.code,{children:`nav.*`}),`, `,(0,n.jsx)(r.code,{children:`tree.*`}),`, `,(0,n.jsx)(r.code,{children:`icon.*`}),`, `,(0,n.jsx)(r.code,{children:`tool.*`})]}),(0,n.jsx)(r.td,{children:`Status marks, cursors, tree lines, and icons.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`boxRound.*`}),`, `,(0,n.jsx)(r.code,{children:`boxSharp.*`})]}),(0,n.jsx)(r.td,{children:`Border corners, edges, and junctions.`})]})]})]}),`
`,(0,n.jsxs)(r.p,{children:[`Continuum ignores keys it does not know. The `,(0,n.jsx)(r.code,{children:`symbolPreset`}),` setting, when you set it, overrides the theme's `,(0,n.jsx)(r.code,{children:`preset`}),`.`]}),`
`,(0,n.jsx)(r.h2,{id:`configure-the-status-line`,children:`Configure the status line`}),`
`,(0,n.jsxs)(r.p,{children:[`Run `,(0,n.jsx)(r.code,{children:`/settings`}),`, open `,(0,n.jsx)(r.strong,{children:`Appearance`}),`, and choose a `,(0,n.jsx)(r.strong,{children:`Status Line Preset`}),`:`]}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Preset`}),(0,n.jsx)(r.th,{children:`Shows`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`default`})}),(0,n.jsx)(r.td,{children:`Model, path, git, context, and cost.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`minimal`})}),(0,n.jsx)(r.td,{children:`Path and git.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`compact`})}),(0,n.jsx)(r.td,{children:`Model, git, cost, and context.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`full`})}),(0,n.jsx)(r.td,{children:`Every common segment, including token counts, usage limits, and time.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`nerd`})}),(0,n.jsx)(r.td,{children:`The most detail, with Nerd Font icons.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`ascii`})}),(0,n.jsx)(r.td,{children:`No special characters.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`custom`})}),(0,n.jsx)(r.td,{children:`The segments you list.`})]})]})]}),`
`,(0,n.jsxs)(r.p,{children:[`To build your own, set the preset to `,(0,n.jsx)(r.code,{children:`custom`}),` and list the segments for each side:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-yaml`,children:`statusLine:
  preset: custom
  leftSegments: [model, path, git, pr]
  rightSegments: [session_name, usage, cost, context_pct]
  segmentOptions:
    model:
      showProvider: true
    path:
      abbreviate: false
`})}),`
`,(0,n.jsxs)(r.p,{children:[`Available segments: `,(0,n.jsx)(r.code,{children:`pi`}),`, `,(0,n.jsx)(r.code,{children:`status`}),`, `,(0,n.jsx)(r.code,{children:`model`}),`, `,(0,n.jsx)(r.code,{children:`mode`}),`, `,(0,n.jsx)(r.code,{children:`path`}),`, `,(0,n.jsx)(r.code,{children:`git`}),`, `,(0,n.jsx)(r.code,{children:`pr`}),`, `,(0,n.jsx)(r.code,{children:`subagents`}),`, `,(0,n.jsx)(r.code,{children:`token_in`}),`, `,(0,n.jsx)(r.code,{children:`token_out`}),`, `,(0,n.jsx)(r.code,{children:`token_total`}),`, `,(0,n.jsx)(r.code,{children:`token_rate`}),`, `,(0,n.jsx)(r.code,{children:`cost`}),`, `,(0,n.jsx)(r.code,{children:`context_pct`}),`, `,(0,n.jsx)(r.code,{children:`context_total`}),`, `,(0,n.jsx)(r.code,{children:`time_spent`}),`, `,(0,n.jsx)(r.code,{children:`time`}),`, `,(0,n.jsx)(r.code,{children:`session`}),`, `,(0,n.jsx)(r.code,{children:`session_name`}),`, `,(0,n.jsx)(r.code,{children:`hostname`}),`, `,(0,n.jsx)(r.code,{children:`cache_read`}),`, `,(0,n.jsx)(r.code,{children:`cache_write`}),`, `,(0,n.jsx)(r.code,{children:`cache_hit`}),`, `,(0,n.jsx)(r.code,{children:`cache`}),`, `,(0,n.jsx)(r.code,{children:`usage`}),`, `,(0,n.jsx)(r.code,{children:`collab`}),`, `,(0,n.jsx)(r.code,{children:`stream`}),`, `,(0,n.jsx)(r.code,{children:`vim`}),`, `,(0,n.jsx)(r.code,{children:`tree`}),`.`]}),`
`,(0,n.jsxs)(r.p,{children:[`A few segments take options under `,(0,n.jsx)(r.code,{children:`statusLine.segmentOptions`}),`:`]}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Option`}),(0,n.jsx)(r.th,{children:`Default`}),(0,n.jsx)(r.th,{children:`What it does`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`model.showProvider`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`false`})}),(0,n.jsxs)(r.td,{children:[`Prefix the model with its provider, such as `,(0,n.jsx)(r.code,{children:`anthropic/Opus 4.8`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`model.display`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`name`})}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`name`}),` shows the display name, `,(0,n.jsx)(r.code,{children:`id`}),` the exact model ID, `,(0,n.jsx)(r.code,{children:`full`}),` both.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`model.maxLength`})}),(0,n.jsx)(r.td,{children:`none`}),(0,n.jsx)(r.td,{children:`Cut longer model labels at this many columns.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`path.abbreviate`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`true`})}),(0,n.jsxs)(r.td,{children:[`Shorten your home directory to `,(0,n.jsx)(r.code,{children:`~`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`usage.showResetCredits`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`true`})}),(0,n.jsx)(r.td,{children:`Show the saved-resets badge next to your usage limits.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`pi.showProfile`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`true`})}),(0,n.jsx)(r.td,{children:`Tag the Continuum mark with the active profile name.`})]})]})]}),`
`,(0,n.jsx)(r.p,{children:`Other status line settings:`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Setting`}),(0,n.jsx)(r.th,{children:`Default`}),(0,n.jsx)(r.th,{children:`What it does`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`statusLine.separator`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`powerline-thin`})}),(0,n.jsxs)(r.td,{children:[`Separator between segments: `,(0,n.jsx)(r.code,{children:`powerline`}),`, `,(0,n.jsx)(r.code,{children:`powerline-thin`}),`, `,(0,n.jsx)(r.code,{children:`slash`}),`, `,(0,n.jsx)(r.code,{children:`pipe`}),`, `,(0,n.jsx)(r.code,{children:`block`}),`, `,(0,n.jsx)(r.code,{children:`none`}),`, or `,(0,n.jsx)(r.code,{children:`ascii`}),`. The powerline styles need a Nerd Font.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`statusLine.sessionAccent`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`true`})}),(0,n.jsx)(r.td,{children:`Tint the prompt border and status line with the session's color.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`statusLine.transparent`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`false`})}),(0,n.jsxs)(r.td,{children:[`Use the terminal's background instead of the theme's `,(0,n.jsx)(r.code,{children:`statusLineBg`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`statusLine.compactThinkingLevel`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`true`})}),(0,n.jsx)(r.td,{children:`Show the thinking level as an icon on the model name instead of text.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`statusLine.showHookStatus`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`true`})}),(0,n.jsx)(r.td,{children:`Show status messages from extensions below the status line.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`composer.shape`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`band`})}),(0,n.jsxs)(r.td,{children:[`Layout of the prompt and status line. Pick one under `,(0,n.jsx)(r.strong,{children:`Composer Shape`}),` in `,(0,n.jsx)(r.code,{children:`/settings`}),`.`]})]})]})]}),`
`,(0,n.jsx)(r.h2,{id:`when-a-theme-fails-to-load`,children:`When a theme fails to load`}),`
`,(0,n.jsxs)(r.p,{children:[`If the selected theme is missing or invalid, Continuum uses the built-in `,(0,n.jsx)(r.code,{children:`dark`}),` theme and shows a warning with the reason:`]}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.strong,{children:`Theme "ink" could not load; using "dark".`}),` followed by the error.`]}),`
`,(0,n.jsxs)(r.p,{children:[`Fix the file, or pick another theme in `,(0,n.jsx)(r.code,{children:`/settings`}),`.`]}),`
`,(0,n.jsx)(r.h2,{id:`troubleshooting`,children:`Troubleshooting`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Symptom`}),(0,n.jsx)(r.th,{children:`Fix`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Your theme is not in the list`}),(0,n.jsxs)(r.td,{children:[`Put the file directly in `,(0,n.jsx)(r.code,{children:`~/.continuum/agent/themes/`}),` with a `,(0,n.jsx)(r.code,{children:`.json`}),` extension, then close and reopen `,(0,n.jsx)(r.code,{children:`/settings`}),`. Continuum does not read themes from a project folder.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`A different theme shows than the one you picked`}),(0,n.jsxs)(r.td,{children:[`You set the slot your terminal is not using. Set both `,(0,n.jsx)(r.strong,{children:`Dark Theme`}),` and `,(0,n.jsx)(r.strong,{children:`Light Theme`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`The warning lists missing colors`}),(0,n.jsx)(r.td,{children:`Add every required key from the example above.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`The warning reports a bad color or variable`}),(0,n.jsxs)(r.td,{children:[`Use `,(0,n.jsx)(r.code,{children:`#RRGGBB`}),`, a number from `,(0,n.jsx)(r.code,{children:`0`}),` to `,(0,n.jsx)(r.code,{children:`255`}),`, `,(0,n.jsx)(r.code,{children:`""`}),`, or a name defined in `,(0,n.jsx)(r.code,{children:`vars`}),`. Check for variables that point at each other.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Saving the file does not repaint`}),(0,n.jsx)(r.td,{children:`Select the theme first. Continuum only watches the active custom theme.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Separators or icons show as boxes`}),(0,n.jsxs)(r.td,{children:[`Your font lacks the glyphs. Set `,(0,n.jsx)(r.code,{children:`symbolPreset`}),` to `,(0,n.jsx)(r.code,{children:`unicode`}),` or `,(0,n.jsx)(r.code,{children:`ascii`}),`, and `,(0,n.jsx)(r.code,{children:`statusLine.separator`}),` to `,(0,n.jsx)(r.code,{children:`slash`}),` or `,(0,n.jsx)(r.code,{children:`pipe`}),`.`]})]})]})]}),`
`,(0,n.jsx)(r.h2,{id:`related`,children:`Related`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/settings`,children:`Settings`}),`: where `,(0,n.jsx)(r.code,{children:`config.yml`}),` lives and how to edit it.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/using`,children:`Using Continuum`}),`: the prompt and transcript the theme colors.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/keybindings`,children:`Keybindings`}),`: change the keys the `,(0,n.jsx)(r.code,{children:`key.*`}),` symbols label.`]}),`
`]})]})}function a(e={}){let{wrapper:r}={...t(),...e.components};return r?(0,n.jsx)(r,{...e,children:(0,n.jsx)(i,{...e})}):i(e)}export{a as default,r as meta};