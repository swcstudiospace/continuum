# Environment variables

> Find the variable that supplies a key, moves a directory, routes traffic, or turns on debug output.

Environment variables are the right tool when a value comes from outside Continuum: an API key from a secret manager, a proxy on a corporate network, or a CI job that must not write to your home directory. For preferences you set once and keep, use [Settings](https://swcstudiospace.github.io/continuum/docs/settings). For one run, a [launch flag](https://swcstudiospace.github.io/continuum/docs/cli) is usually shorter.

```sh
# One run with a key and a proxy
ANTHROPIC_API_KEY=sk-ant-... CONTINUUM_PROXY=http://proxy.internal:8080 continuum -p "Summarize the last commit"
```

This page lists the variables most people need. It leaves out per-provider tuning knobs and internal switches.

## Where Continuum reads variables from

Continuum reads the shell environment first. For any variable the shell does not set, it then looks in these files, in order:

1. `.env` in the directory you start Continuum from
2. `~/.continuum/agent/.env`
3. `~/.continuum/.env`
4. `~/.env`

The first value found wins. A shell export always beats a file.

When a variable, a setting, and a flag control the same thing, the flag wins, then the variable, then the settings file.

## Provider keys

Set a key and the provider's models appear in `/model`. You do not need a variable for providers you sign in to with `/login`. Stored sign-ins and keys are covered in [Providers](https://swcstudiospace.github.io/continuum/docs/providers).

| Variable | Provider |
|---|---|
| `ANTHROPIC_API_KEY` | Anthropic (Claude). |
| `ANTHROPIC_OAUTH_TOKEN` | Anthropic, with an OAuth token. Wins over `ANTHROPIC_API_KEY`. |
| `OPENAI_API_KEY` | OpenAI. |
| `GEMINI_API_KEY` | Google Gemini. |
| `XAI_API_KEY` | xAI (Grok). |
| `OPENROUTER_API_KEY` | OpenRouter. |
| `GROQ_API_KEY` | Groq. |
| `MISTRAL_API_KEY` | Mistral. |
| `DEEPSEEK_API_KEY` | DeepSeek, for models and for DeepSeek web search. |
| `COPILOT_GITHUB_TOKEN` | GitHub Copilot. |
| `MOONSHOT_API_KEY` | Moonshot. |
| `KIMI_API_KEY` | Kimi Code, mainland China accounts. |
| `KIMI_CODE_GLOBAL_API_KEY` | Kimi Code, global accounts. |

Most other providers follow the same pattern with their own variable. `continuum --help` lists more of them.

### Cloud platforms

| Variable | What it does |
|---|---|
| `AZURE_OPENAI_API_KEY` | Key for Azure OpenAI. |
| `AZURE_OPENAI_RESOURCE_NAME` | Your Azure resource name. Continuum builds the endpoint address from it. |
| `AZURE_OPENAI_BASE_URL` | The full Azure endpoint address, instead of a resource name. |
| `AWS_PROFILE` | AWS profile for Amazon Bedrock. `AWS_ACCESS_KEY_ID` with `AWS_SECRET_ACCESS_KEY` also works. |
| `AWS_REGION` | AWS region for Bedrock. |
| `AWS_BEARER_TOKEN_BEDROCK` | Bedrock bearer token. Used instead of a profile when set. |
| `GOOGLE_CLOUD_PROJECT` | Google Cloud project for Vertex AI. |
| `GOOGLE_CLOUD_LOCATION` | Google Cloud region for Vertex AI. |
| `GOOGLE_APPLICATION_CREDENTIALS` | Path to a service account file for Vertex AI. |

### Web search and GitHub

| Variable | What it does |
|---|---|
| `EXA_API_KEY` | Exa web search. |
| `BRAVE_API_KEY` | Brave web search. |
| `TAVILY_API_KEY` | Tavily web search. |
| `PERPLEXITY_API_KEY` | Perplexity web search. |
| `FIRECRAWL_API_KEY` | Firecrawl web search and page reading. |
| `GITHUB_TOKEN`, `GH_TOKEN` | Token Continuum uses when it reads GitHub pages and repositories. `GITHUB_TOKEN` is checked first. |

See [Web & browser](https://swcstudiospace.github.io/continuum/docs/web) for how Continuum picks a search provider.

## Endpoints and local models

| Variable | Default | What it does |
|---|---|---|
| `OPENAI_BASE_URL` | none | Endpoint for OpenAI requests, such as a gateway. A base URL set on the model or provider wins. |
| `ANTHROPIC_BASE_URL` | `https://api.anthropic.com` | Endpoint for Anthropic requests, such as a gateway. |
| `OLLAMA_BASE_URL` | `http://127.0.0.1:11434` | Where Continuum looks for Ollama. `OLLAMA_HOST` is used when this is unset. |
| `LM_STUDIO_BASE_URL` | `http://127.0.0.1:1234/v1` | Where Continuum looks for LM Studio. |
| `LLAMA_CPP_BASE_URL` | `http://127.0.0.1:8080` | Where Continuum looks for a llama.cpp server. |
| `LITELLM_BASE_URL` | `http://localhost:4000/v1` | Address of a LiteLLM proxy. |

See [Custom & local models](https://swcstudiospace.github.io/continuum/docs/custom-models) to define endpoints and models in a file instead.

## Model roles

| Variable | What it does |
|---|---|
| `CONTINUUM_SMOL_MODEL` | Model for the `smol` role for this run. Same as `--smol`. |
| `CONTINUUM_SLOW_MODEL` | Model for the `slow` role for this run. Same as `--slow`. |
| `CONTINUUM_PLAN_MODEL` | Model for the `plan` role for this run. Same as `--plan`. |

## Profiles and directories

| Variable | Default | What it does |
|---|---|---|
| `CONTINUUM_PROFILE` | none | Named profile with its own sign-ins, sessions, settings, and caches. Same as `--profile`. |
| `CONTINUUM_CONFIG_DIR` | `.continuum` | Name of Continuum's folder in your home directory. |
| `CONTINUUM_CODING_AGENT_DIR` | `~/.continuum/agent` | Full path of the folder that holds settings, sign-ins, and sessions. Applies to the default profile only. |
| `CONTINUUM_CODING_AGENT_SESSION_DIR` | none | Folder for session files. Same as `--session-dir`. |
| `CONTINUUM_CONFIG_FILES` | none | Extra settings files to load, separated by `:` (`;` on Windows). Loaded before any `--config` files. |
| `CONTINUUM_WORKTREE_DIR` | `~/.continuum/wt` | Folder for git worktrees that Continuum creates. Must be an absolute path or start with `~`. |

## Network, proxies, and certificates

| Variable | What it does |
|---|---|
| `CONTINUUM_PROXY` | Proxy for everything Continuum sends to providers, including sign-in and usage checks. |
| `CONTINUUM_PROXY_<PROVIDER>` | Proxy for one provider. The provider ID is upper-cased with `_` for other characters: `CONTINUUM_PROXY_GITHUB_COPILOT`. Wins over `CONTINUUM_PROXY` for that provider's model requests. |
| `HTTPS_PROXY`, `HTTP_PROXY`, `ALL_PROXY` | Standard proxy variables, used when no `CONTINUUM_PROXY` variable applies. |
| `NO_PROXY` | Hosts that bypass the proxy. Local and private addresses always bypass it. |
| `NODE_EXTRA_CA_CERTS` | Path to an extra CA certificate bundle, for networks that inspect TLS. |

## Interface and behavior

| Variable | What it does |
|---|---|
| `VISUAL`, `EDITOR` | Editor that `Ctrl+G` and commands such as `/todo edit` open. `VISUAL` is preferred. |
| `CONTINUUM_NO_TITLE` | Any value turns off automatic session titles. Same as `--no-title`. |
| `CONTINUUM_NO_PTY` | `1` runs shell commands without a pseudo-terminal. Same as `--no-pty`. |
| `CONTINUUM_MOTION` | Animation preset: `full`, `reduced`, or `none`. Same as `--motion`. |
| `CONTINUUM_NOTIFICATIONS` | `off`, `0`, or `false` turns off desktop notifications. |
| `CONTINUUM_FORCE_IMAGE_PROTOCOL` | Force how images are drawn: `kitty`, `iterm2`, `sixel`, or `none`. |
| `CONTINUUM_SKIP_SETUP` | Any value except `0`, `false`, or `no` skips the first-run setup screens. |
| `CONTINUUM_AUTH_ENCRYPT` | `1` encrypts stored credentials; `0` stores them unencrypted. See [Credentials & secrets](https://swcstudiospace.github.io/continuum/docs/secrets). |

## MCP servers

| Variable | Default | What it does |
|---|---|---|
| `CONTINUUM_MCP_TIMEOUT_MS` | `30000` | Time limit for one request to an MCP server, in milliseconds. `0` removes the limit. |
| `CONTINUUM_MCP_STARTUP_TIMEOUT_MS` | `250` | How long interactive startup waits for MCP servers to connect, in milliseconds. `0` waits until every server has connected or failed. |
| `CONTINUUM_MCP_REQUIRE_READY` | off | `1` makes print mode exit with status 1 before the first turn when a configured MCP server is still pending or has failed. Without it, print mode warns and continues. |

See [MCP servers](https://swcstudiospace.github.io/continuum/docs/mcp).

## Install and update

| Variable | Default | What it does |
|---|---|---|
| `CONTINUUM_BUILD_URL` | `https://build.stencil.so` | Server that `continuum update` downloads upstream release binaries from. A source checkout updates with `git pull && bun setup` instead. |

See [Install & update](https://swcstudiospace.github.io/continuum/docs/install).

## Debugging

| Variable | What it does |
|---|---|
| `CONTINUUM_LOG_LEVEL` | Most detailed level written to the log file: `error`, `warn`, `info`, or `debug`. Default: `debug`. |
| `CONTINUUM_DEBUG_STARTUP` | Any value prints a line to standard error as each startup phase begins and ends. Use it when Continuum hangs before the prompt appears. |
| `CONTINUUM_TIMING` | Any value prints timing for Continuum's own work to standard error. |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | Send OpenTelemetry traces, logs, and metrics to this collector. |

Log files are in `~/.continuum/logs`. See [Troubleshooting](https://swcstudiospace.github.io/continuum/docs/troubleshooting) for how to collect a full report.

## Variables Continuum sets for commands it runs

Shell commands that Continuum runs can read these. Use them in hooks and scripts.

| Variable | Value |
|---|---|
| `CONTINUUM_SESSION_ID` | ID of the current session. |
| `CONTINUUM_SESSION_FILE` | Path of the session file. Empty when the session is not saved. |
| `CONTINUUM_TOOL_CALL_ID` | ID of the tool call that started the command. |

## Keep keys safe

- A key in your shell profile is visible to every program you start. A key in `~/.continuum/agent/.env` is read by Continuum without being exported in your shell.
- Continuum removes credentials that came from a project `.env` file from the shell commands it runs.
- Prefer `/login` where a provider supports it. The sign-in is stored by Continuum and refreshed for you.

## Related

- [Providers](https://swcstudiospace.github.io/continuum/docs/providers): every provider and how to connect it
- [Settings](https://swcstudiospace.github.io/continuum/docs/settings): the settings file and its precedence
- [CLI reference](https://swcstudiospace.github.io/continuum/docs/cli): flags that override these variables for one run
- [Credentials & secrets](https://swcstudiospace.github.io/continuum/docs/secrets): how keys and sign-ins are stored
