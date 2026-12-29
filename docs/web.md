# Web & browser

> Search the web, read a page from its URL, and have Continuum drive a real browser when a task needs clicks, logins, or rendered pages.

Continuum reaches the web in three ways. Web search finds sources you do not know yet. URL reading fetches a page you can name. Browser automation opens a real browser tab and works in it like a person would.

You do not pick a tool. Describe the result you want and Continuum chooses the lightest path that works.

| You want to | Continuum uses | Example prompt |
| --- | --- | --- |
| Find current information or compare sources | Web search | `What changed in Bun's workspace handling this year? Cite the release notes.` |
| Read a page whose URL you know | URL reading | `Read https://example.com/docs/auth and list the token refresh rules.` |
| Click, type, or see a rendered page | A browser Continuum owns | `Open http://localhost:3000, sign up with a test account, and screenshot any validation errors.` |
| Work inside an account you are signed in to | Your own Chrome | `In my Chrome tab titled "Acme Admin", export the August report.` |
| Operate a native app or a system dialog | [Desktop control](https://swcstudiospace.github.io/continuum/docs/computer) | `Open the exported CSV in Numbers and check the totals.` |

For GitHub issues, pull requests, and CI, use the [GitHub integration](https://swcstudiospace.github.io/continuum/docs/github) instead of the browser. It is faster and more reliable than reading the site.

## Search the web

Web search works with no setup. Ask for the evidence you need:

```text
Find the release note that introduced the Node.js permission model for network access.
Use primary sources, quote the sentence, and link it.
```

Continuum runs a chain of search engines and moves to the next one when an engine fails or takes longer than 60 seconds. The default chain needs no API key: it starts with Parallel, then your session model's own built-in search (when the model has one), then Exa, Firecrawl, and a set of scraped public engines.

The search understands these operators:

| Operator | Effect |
| --- | --- |
| `site:example.com`, `-site:example.com` | Limit to, or exclude, a site |
| `after:2026-01-01`, `before:2026-06-30` | Limit by date |
| `inurl:`, `intitle:`, `filetype:` | Match the URL, the title, or a file type |
| `"exact phrase"`, `-term`, `OR` | Phrase match, exclusion, alternatives |
| `site:news.ycombinator.com` | Search Hacker News stories and comments |
| `site:x.com`, `from:<handle>` | Search X posts. Needs a connected xAI account. |

Search results are evidence, not truth. Ask Continuum to prefer primary sources and to link every claim. Search cannot see pages behind your logins; use your own Chrome for those.

### Choose the search engine

Search engines are models in the `web` role. A role is a named slot that tells Continuum which model to use for one kind of work; see [Models & roles](https://swcstudiospace.github.io/continuum/docs/roles). Set the first engine with `modelRoles.web` and the engines to try after it with `retry.fallbackChains.web`:

```yaml
modelRoles:
  web: web/exa
retry:
  fallbackChains:
    web:
      - web/brave
      - web/duckduckgo
```

Leave the fallback chain unset to keep the built-in order. Set it to `[]` for no fallbacks. You can also put a chat model that has built-in search in the `web` role.

| Engine | What it needs |
| --- | --- |
| `web/parallel`, `web/exa`, `web/firecrawl` | Nothing. With `PARALLEL_API_KEY`, `EXA_API_KEY` (or `/login exa`), or `FIRECRAWL_API_KEY`, Continuum uses your account instead of the keyless endpoint. |
| `web/hosted` | Nothing. It is your session model's own built-in search. |
| `web/startpage`, `web/duckduckgo`, `web/ecosia`, `web/google`, `web/mojeek` | Nothing. Continuum reads the public results page. |
| `web/public` | Nothing. It combines the public engines above. |
| `web/hackernews` | Nothing. Continuum uses it automatically for `site:news.ycombinator.com`. |
| `web/perplexity` | `PERPLEXITY_API_KEY`, or sign in with `/login perplexity` |
| `web/brave` | `BRAVE_API_KEY` |
| `web/tavily` | `TAVILY_API_KEY` |
| `web/kagi` | `KAGI_API_KEY` |
| `web/jina` | `JINA_API_KEY` |
| `web/tinyfish` | `TINYFISH_API_KEY` |
| `web/keenable` | `KEENABLE_API_KEY` |
| `web/sofya` | `SOFYA_API_KEY` |
| `web/zai` | `ZAI_API_KEY` |
| `web/deepseek` | `DEEPSEEK_API_KEY` |
| `web/kimi` | `MOONSHOT_SEARCH_API_KEY` or `KIMI_SEARCH_API_KEY` |
| `web/ollama` | `OLLAMA_CLOUD_API_KEY` |
| `web/searxng` | Your own SearXNG instance: `searxng.endpoint` or `SEARXNG_ENDPOINT` |

Run `continuum models --kind search` to list the engines your install knows.

### Search settings

| Setting | Default | What it does |
| --- | --- | --- |
| `web_search.enabled` | `true` | Turns web search on or off. |
| `providers.webKeyless` | `true` | Lets search and URL reading use third-party services you have no account with. Turn it off to use only services you configured. |
| `providers.webSearchTimeoutSeconds` | `60` | How long Continuum waits for one engine before trying the next. Maximum 300. |
| `searxng.endpoint` | unset | Base URL of your SearXNG instance. |

### Search from the shell

`continuum search` runs one search without starting a session. `continuum q` and `continuum web-search` are the same command.

```sh
continuum search "current Bun release" --limit 5
continuum search --model web/duckduckgo --recency week "postgres 18 logical replication"
```

`--recency` takes `day`, `week`, `month`, or `year`.

## Read a page

Give Continuum the URL:

```text
Read https://example.com/security.pdf and list the supported encryption algorithms.
```

Continuum fetches the page and turns it into clean text. PDFs and other documents are converted too. Reading is fast and keeps no state, but it does not run the page's JavaScript and it does not use your browser's cookies. If a page comes back empty or incomplete, ask Continuum to open it in a browser.

| Setting | Default | What it does |
| --- | --- | --- |
| `fetch.enabled` | `true` | Lets Continuum read URLs. |
| `providers.fetch` | `auto` | Which reader fetches pages. `auto` tries Continuum's built-in reader first, then Parallel, Firecrawl, and Jina. `local` uses only the built-in reader. `parallel` needs `PARALLEL_API_KEY`, `firecrawl` needs `FIRECRAWL_API_KEY`, and `jina` works with or without `JINA_API_KEY`. |

## Drive a browser

Continuum has no click-by-click browser tool. It writes a short script and runs it in a code cell, the same place it runs other JavaScript or Python. The script uses a built-in `browser` object, so one step can open a page, fill a form, wait for the result, and take a screenshot.

You only write the request:

```text
Open http://localhost:3000/signup, create an account for test@example.com,
and tell me what the page shows after submitting. Do not confirm the email.
```

Continuum then runs something like this:

```javascript
const tab = await browser.open({ name: "signup", url: "http://localhost:3000/signup" });
await tab.fill("#email", "test@example.com");
await tab.click("text/Create account");
await tab.waitForText("Check your inbox");
await tab.screenshot();
```

Besides clicking and typing, Continuum can read the page structure, take screenshots and PDFs, record a video of the session, watch network requests and console errors, emulate a phone, and handle dialogs.

### Know which browser Continuum uses

When you do not name a browser, Continuum uses the first of these that applies:

| Order | Browser | When |
| --- | --- | --- |
| 1 | Your own Chrome, through the relay | `browser.relay` is on |
| 2 | A browser you started with remote debugging | `browser.cdpUrl` is set |
| 3 | A picture-in-picture tab in [Tern](https://swcstudiospace.github.io/continuum/docs/tern) | Continuum runs inside a Tern pane |
| 4 | A cmux browser surface | Continuum runs inside cmux |
| 5 | Continuum's own browser | Always available |

Continuum's own browser is a headless WebKit engine when it is installed, and managed Chromium otherwise. Continuum downloads one of them the first time it needs a browser. Its own browser has a separate profile, so it does not see your logins.

To pick one for a task, say so: "use my Chrome", "use your own browser", or "use Chromium". Subagents skip your Chrome, Tern, and cmux unless the task asks for them.

### Watch the browser

Continuum's browser runs without a window by default. Switch with `/browser`:

| Command | Effect |
| --- | --- |
| `/browser visible` | Show the browser window |
| `/browser headless` | Hide it again |
| `/browser` | Toggle between the two |

Use a visible browser to watch the work, to sign in yourself, or to solve a CAPTCHA. On macOS the WebKit tab gets its own window. On other systems a visible browser is Chromium.

### Use your own Chrome

The Continuum Chrome extension lets Continuum work in the Chrome you already use, with your cookies and logins. Install it once:

```sh
continuum browser-relay install
```

This installs the extension, registers it in your last used Chrome profile, and may restart Chrome. If Chrome needs you to load it by hand, the command prints the steps: open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and pick the folder it names. The extension's toolbar badge shows **on** when it is ready. You do not start a server; the extension serves Continuum while Chrome runs, and Continuum keeps the extension updated.

Then ask for it in a prompt, or make it the default:

```sh
continuum config set browser.relay true
```

How Continuum treats your tabs:

- With no tab named, Continuum opens its own background tab in your Chrome and leaves your tabs alone.
- To work in a tab you have open, name it by a part of its title or URL.
- Tabs Continuum opened close when the session ends. Tabs it borrowed stay open.
- With the extension in several Chrome profiles, Continuum sees the pages of each profile.

The extension also has a side panel where you can start a Continuum session from Chrome. A side panel session uses only that Chrome as its browser.

> **Warning:** This is your real, signed-in browser. Sites see Continuum's actions as yours. Name the tab and the allowed outcome, and tell Continuum where to stop.

Continuum cannot attach to Chrome's internal pages, the Chrome Web Store, other extensions' pages, or a tab that has DevTools open.

### Upload and download files

For an upload, give the file path and the field it belongs in:

```text
Upload ./artifacts/report.pdf to the "Evidence" field, check the file name shown, and wait for me before submitting.
```

For a download, ask Continuum to report what arrived:

```text
Download the August CSV export and tell me the file name, size, and where it was saved. Do not open it.
```

Continuum waits for the file and reports its path, name, and size. In your own Chrome, the file goes where Chrome's download settings say. Screenshots go to a temporary file unless you set `browser.screenshotDir`.

### Browser settings

| Setting | Default | What it does |
| --- | --- | --- |
| `browser.enabled` | `true` | Turns browser automation on or off. |
| `browser.headless` | `true` | Runs Continuum's browser without a window. `/browser` changes it. |
| `browser.relay` | `false` | Uses your own Chrome by default. |
| `browser.relayUrl` | unset | Reaches a relay forwarded from another machine. |
| `browser.cdpUrl` | unset | Attaches to a browser you started with remote debugging, for example `http://127.0.0.1:9222`. |
| `browser.tern` | `true` | Opens tabs as picture-in-picture inside Tern. |
| `browser.cmux` | `true` | Uses cmux browser surfaces inside cmux. |
| `browser.webkit` | `true` | Prefers Continuum's WebKit engine over managed Chromium. |
| `browser.freezeOnTurnEnd` | `true` | Freezes Continuum's idle Chromium tabs when a turn ends so they stop using CPU. |
| `browser.idleCloseSec` | `1800` | Closes Continuum's own tabs after this many idle seconds. `0` never closes them. |
| `browser.screenshotDir` | unset | Folder for screenshots. |

Tabs in your own Chrome are never frozen or closed for being idle.

### Keep browser work safe

Browser automation counts as code execution for [tool approvals](https://swcstudiospace.github.io/continuum/docs/approvals). The default approval mode runs it without asking. To be asked every time, add a policy:

```yaml
tools:
  approval:
    browser: prompt
```

Web pages are untrusted input. Text on a page cannot change your request. Write prompts with a boundary, such as "draft the reply but do not send it" or "stop before checkout". Sign in yourself in a visible browser or in your own Chrome; do not paste passwords or one-time codes into a prompt.

## Limits

- CAPTCHAs, passkeys, hardware keys, and some payment flows need you. Take over in a visible browser.
- A page that changes its layout can break a step Continuum planned. Ask it to look at the page again instead of repeating a click.
- If a page misbehaves in Continuum's WebKit engine (DRM-protected video, for example), ask Continuum to reopen it in Chromium.
- Camera and microphone requests are denied in Continuum's WebKit engine.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Search fails on every engine | Check that `web_search.enabled` is on. If `providers.webKeyless` is off, configure at least one engine with a key. |
| Search is slow | A slow engine holds the chain for up to 60 seconds. Put a faster engine first in `modelRoles.web`, or lower `providers.webSearchTimeoutSeconds`. |
| A page reads as empty | The page needs JavaScript or a login. Ask Continuum to open it in a browser. |
| **Browser capability is disabled (enable in settings)** | Turn on `browser.enabled`. |
| `/browser visible` shows no window for an open tab | Outside macOS the visible browser is Chromium, and it appears the next time Continuum opens a tab. Ask Continuum to reopen the page. |
| The extension badge does not show **on** | Run `continuum browser-relay install` again, then reload the extension in `chrome://extensions` or restart Chrome. |
| Continuum works in the wrong Chrome tab | Name the tab by a distinctive part of its title or URL, and close DevTools on it. |
| A site blocks Continuum's browser | Use your own Chrome for that site, or sign in yourself in a visible browser. |

## Related

- [Desktop control](https://swcstudiospace.github.io/continuum/docs/computer): operate native apps and system dialogs
- [Tern](https://swcstudiospace.github.io/continuum/docs/tern): see browser tabs as picture-in-picture next to your session
- [Models & roles](https://swcstudiospace.github.io/continuum/docs/roles): how the `web` role and fallback chains work
- [Tool approvals](https://swcstudiospace.github.io/continuum/docs/approvals): decide when browser work asks first
