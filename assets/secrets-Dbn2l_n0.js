import{t as e}from"./jsx-runtime-BHwPObl3.js";import{n as t}from"./lib-RSm_LT27.js";var n=e(),r={group:`Safety & privacy`,slug:`secrets`,title:`Credentials & secrets`,lede:`Understand how Continuum stores and encrypts credentials, resolves precedence, loads .env files, and shares auth across machines.`};function i(e){let r={a:`a`,blockquote:`blockquote`,code:`code`,h2:`h2`,h3:`h3`,li:`li`,ol:`ol`,p:`p`,pre:`pre`,strong:`strong`,table:`table`,tbody:`tbody`,td:`td`,th:`th`,thead:`thead`,tr:`tr`,ul:`ul`,...t(),...e.components};return(0,n.jsxs)(n.Fragment,{children:[(0,n.jsxs)(r.p,{children:[`This page covers how Continuum stores, encrypts, selects, transfers, and proxies `,(0,n.jsx)(r.strong,{children:`provider credentials`}),` (OAuth sign-ins and API keys). If you want to redact secrets inside prompts and tool results before they reach a model provider, see `,(0,n.jsx)(r.a,{href:`/docs/privacy#redact-secrets-before-they-leave-your-machine`,children:`What leaves your machine`}),`.`]}),`
`,(0,n.jsxs)(r.p,{children:[`The recommended way to sign in is `,(0,n.jsx)(r.code,{children:`/login`}),` inside a session (or `,(0,n.jsx)(r.code,{children:`continuum login`}),` from the shell). It avoids putting keys in shell history, refreshes OAuth tokens automatically, and lets you inspect or remove accounts from the same menu:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-text`,children:`/login
/login anthropic
/logout anthropic
`})}),`
`,(0,n.jsxs)(r.p,{children:[`Paste API keys or callback URLs only into Continuum's login prompt—never into a chat message. Continuum excludes `,(0,n.jsx)(r.code,{children:`/login <callback-or-code>`}),` commands from composer history.`]}),`
`,(0,n.jsx)(r.h2,{id:`where-credentials-live-and-encryption-at-rest`,children:`Where credentials live and encryption at rest`}),`
`,(0,n.jsx)(r.p,{children:`Without an auth broker, stored credentials live in SQLite at:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-text`,children:`~/.continuum/agent/agent.db
`})}),`
`,(0,n.jsxs)(r.p,{children:[`Named profiles (`,(0,n.jsx)(r.code,{children:`--profile`}),`), `,(0,n.jsx)(r.code,{children:`CONTINUUM_CODING_AGENT_DIR`}),`, and XDG data directories can relocate this file; `,(0,n.jsx)(r.code,{children:`/login`}),` prints the active path after saving. On POSIX systems, Continuum creates the directory with mode `,(0,n.jsx)(r.code,{children:`0700`}),` and the database with mode `,(0,n.jsx)(r.code,{children:`0600`}),`. Protect `,(0,n.jsx)(r.code,{children:`agent.db-wal`}),`, `,(0,n.jsx)(r.code,{children:`agent.db-shm`}),`, and backups with the same permissions.`]}),`
`,(0,n.jsxs)(r.h3,{id:`encrypt-credentials-with-your-os-vault-authencrypt`,children:[`Encrypt credentials with your OS vault (`,(0,n.jsx)(r.code,{children:`auth.encrypt`}),`)`]}),`
`,(0,n.jsxs)(r.p,{children:[`Continuum can encrypt credential rows in `,(0,n.jsx)(r.code,{children:`agent.db`}),` (AES-256-GCM) under a 32-byte master key kept in your OS credential vault: macOS Keychain, Windows Credential Manager, or a Linux Secret Service keyring.`]}),`
`,(0,n.jsxs)(r.p,{children:[`When `,(0,n.jsx)(r.code,{children:`auth.encrypt`}),` is unset (the default):`]}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsx)(r.li,{children:`an existing unencrypted store stays unencrypted;`}),`
`,(0,n.jsx)(r.li,{children:`an existing encrypted store stays encrypted; and`}),`
`,(0,n.jsx)(r.li,{children:`a fresh store encrypts automatically if your OS vault answers without prompting. Headless hosts (SSH sessions, CI, Linux without a display) never touch the vault automatically.`}),`
`]}),`
`,(0,n.jsxs)(r.p,{children:[`To control encryption explicitly, set `,(0,n.jsx)(r.code,{children:`auth.encrypt`}),` in global `,(0,n.jsx)(r.code,{children:`~/.continuum/agent/config.yml`}),` (project config cannot change this) or export `,(0,n.jsx)(r.code,{children:`CONTINUUM_AUTH_ENCRYPT`}),`:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-yaml`,children:`# ~/.continuum/agent/config.yml
auth:
  encrypt: true   # or CONTINUUM_AUTH_ENCRYPT=1
`})}),`
`,(0,n.jsxs)(r.p,{children:[`Setting `,(0,n.jsx)(r.code,{children:`auth.encrypt: false`}),` (or `,(0,n.jsx)(r.code,{children:`CONTINUUM_AUTH_ENCRYPT=0`}),`) decrypts already-encrypted rows on the next start (one final vault read) and stops using the OS vault afterward.`]}),`
`,(0,n.jsx)(r.p,{children:`To back up or copy the master key to another machine:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`continuum auth key                           # print the base64 master key (keep secret)
continuum auth key | ssh host continuum auth key - # install on another machine and re-encrypt its agent.db
`})}),`
`,(0,n.jsxs)(r.blockquote,{children:[`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.strong,{children:`Note:`}),` Google AI Ultra sign-ins bind to a device-specific key and stay in that machine's `,(0,n.jsx)(r.code,{children:`agent.db`}),`, even if you copy the database or configure an auth broker. Sign in on each machine separately.`]}),`
`]}),`
`,(0,n.jsx)(r.h2,{id:`which-credential-wins`,children:`Which credential wins`}),`
`,(0,n.jsx)(r.p,{children:`When more than one credential exists for the same provider, Continuum picks the first match in this order:`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Priority`}),(0,n.jsx)(r.th,{children:`Source`}),(0,n.jsx)(r.th,{children:`Notes`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`1`}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`continuum --api-key <key>`})}),(0,n.jsx)(r.td,{children:`One-run override for the selected model's provider. Avoid on shared hosts (visible in shell history and process lists).`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`2`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`providers.<id>.apiKey`}),` in `,(0,n.jsx)(r.code,{children:`models.yml`})]}),(0,n.jsxs)(r.td,{children:[`Explicit provider override, typically for a custom `,(0,n.jsx)(r.code,{children:`baseUrl`}),` or gateway. Intentionally beats stored OAuth.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`3`}),(0,n.jsx)(r.td,{children:`Stored OAuth login`}),(0,n.jsx)(r.td,{children:`Refreshed and rotated across multiple accounts automatically.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`4`}),(0,n.jsxs)(r.td,{children:[`API key saved via `,(0,n.jsx)(r.code,{children:`/login`})]}),(0,n.jsxs)(r.td,{children:[`An interactive `,(0,n.jsx)(r.code,{children:`/login`}),` key beats environment variables.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`5`}),(0,n.jsxs)(r.td,{children:[`Extension provider `,(0,n.jsx)(r.code,{children:`apiKey`}),` fallback`]}),(0,n.jsxs)(r.td,{children:[`Used when an extension registers both an `,(0,n.jsx)(r.code,{children:`apiKey`}),` reference and a login flow.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`6`}),(0,n.jsx)(r.td,{children:`Provider environment variable`}),(0,n.jsxs)(r.td,{children:[`Includes values loaded from `,(0,n.jsx)(r.code,{children:`.env`}),` files (for example `,(0,n.jsx)(r.code,{children:`ANTHROPIC_API_KEY`}),`, `,(0,n.jsx)(r.code,{children:`OPENAI_API_KEY`}),`, `,(0,n.jsx)(r.code,{children:`GEMINI_API_KEY`}),`).`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`7`}),(0,n.jsx)(r.td,{children:`Other stored static API key`}),(0,n.jsx)(r.td,{children:`For example a key migrated to a broker.`})]})]})]}),`
`,(0,n.jsxs)(r.p,{children:[`Because stored `,(0,n.jsx)(r.code,{children:`/login`}),` credentials outrank environment variables, exporting `,(0,n.jsx)(r.code,{children:`ANTHROPIC_API_KEY`}),` will `,(0,n.jsx)(r.strong,{children:`not`}),` override an existing `,(0,n.jsx)(r.code,{children:`/login anthropic`}),` session. Run `,(0,n.jsx)(r.code,{children:`/logout anthropic`}),` first, or pin the key in `,(0,n.jsx)(r.code,{children:`models.yml`}),`.`]}),`
`,(0,n.jsxs)(r.h2,{id:`how-env-files-are-loaded`,children:[`How `,(0,n.jsx)(r.code,{children:`.env`}),` files are loaded`]}),`
`,(0,n.jsxs)(r.p,{children:[`Before looking up provider environment variables, Continuum loads `,(0,n.jsx)(r.code,{children:`.env`}),` files in this order. For each variable, the first `,(0,n.jsx)(r.strong,{children:`non-empty`}),` value wins:`]}),`
`,(0,n.jsxs)(r.ol,{children:[`
`,(0,n.jsx)(r.li,{children:`Non-empty value already in the process environment`}),`
`,(0,n.jsx)(r.li,{children:(0,n.jsx)(r.code,{children:`<project>/.env`})}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.code,{children:`~/.continuum/agent/.env`}),` (active agent directory)`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.code,{children:`~/.continuum/.env`}),` (active config root)`]}),`
`,(0,n.jsx)(r.li,{children:(0,n.jsx)(r.code,{children:`~/.env`})}),`
`]}),`
`,(0,n.jsxs)(r.p,{children:[`An empty process variable can be filled by a `,(0,n.jsx)(r.code,{children:`.env`}),` file. Within the same file, an `,(0,n.jsx)(r.code,{children:`CONTINUUM_*`}),` key also mirrors to the matching `,(0,n.jsx)(r.code,{children:`CONTINUUM_*`}),` name. Never commit a `,(0,n.jsx)(r.code,{children:`.env`}),` file containing secrets to source control.`]}),`
`,(0,n.jsx)(r.h2,{id:`manage-multiple-accounts-and-sign-out`,children:`Manage multiple accounts and sign out`}),`
`,(0,n.jsxs)(r.p,{children:[`Run `,(0,n.jsx)(r.code,{children:`/login <provider>`}),` again to add another account, organization, or workspace (for example a personal Claude Max plan and a Team seat, or multiple ChatGPT workspaces). Continuum rotates across stored accounts automatically; see `,(0,n.jsx)(r.a,{href:`/docs/usage#rotate-across-multiple-accounts`,children:`Speed, usage & cost`}),`.`]}),`
`,(0,n.jsxs)(r.p,{children:[`Run `,(0,n.jsx)(r.code,{children:`/logout`}),` (or `,(0,n.jsx)(r.code,{children:`/logout <provider>`}),`) to remove `,(0,n.jsx)(r.strong,{children:`one`}),` selected stored account. `,(0,n.jsx)(r.code,{children:`/logout`}),` does not unset environment variables, remove `,(0,n.jsx)(r.code,{children:`models.yml`}),` keys, or clear `,(0,n.jsx)(r.code,{children:`--api-key`}),`; after removing a credential, Continuum tells you if another source is still active.`]}),`
`,(0,n.jsx)(r.p,{children:`Removing a local row does not revoke the token at the provider. If a machine is lost or a key leaks:`}),`
`,(0,n.jsxs)(r.ol,{children:[`
`,(0,n.jsxs)(r.li,{children:[`Revoke the OAuth grant or API key in the provider's security console (for Google AI Ultra, `,(0,n.jsx)(r.code,{children:`/logout google-ai-ultra`}),` also offers `,(0,n.jsx)(r.strong,{children:`Disconnect Google Account`}),` on `,(0,n.jsx)(r.code,{children:`F5`}),`).`]}),`
`,(0,n.jsxs)(r.li,{children:[`Remove the local entry with `,(0,n.jsx)(r.code,{children:`/logout`}),`.`]}),`
`,(0,n.jsxs)(r.li,{children:[`Sign in again or replace the key, and verify in `,(0,n.jsx)(r.code,{children:`/login`}),`.`]}),`
`]}),`
`,(0,n.jsxs)(r.h2,{id:`copy-credentials-between-machines-continuum-auth`,children:[`Copy credentials between machines (`,(0,n.jsx)(r.code,{children:`continuum auth`}),`)`]}),`
`,(0,n.jsxs)(r.p,{children:[`Use `,(0,n.jsx)(r.code,{children:`continuum auth export`}),` and `,(0,n.jsx)(r.code,{children:`continuum auth import`}),` to move stored local credentials from one machine's `,(0,n.jsx)(r.code,{children:`agent.db`}),` to another:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`# Export to a file (keep it secret and delete after import)
continuum auth export > credentials.json
continuum auth import credentials.json

# Or copy directly over SSH without writing a file
continuum auth export | ssh devbox continuum auth import -
`})}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`continuum auth import`}),` merges into the target store: an imported OAuth login replaces an existing login for the same account, an imported API key replaces that provider's stored API key, and all other credentials stay untouched. Both commands operate on local `,(0,n.jsx)(r.code,{children:`agent.db`}),` only and refuse to run when an auth broker is configured.`]}),`
`,(0,n.jsxs)(r.blockquote,{children:[`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.strong,{children:`Warning:`}),` `,(0,n.jsx)(r.code,{children:`continuum auth export`}),` outputs live secrets, including OAuth refresh tokens. Providers that rotate refresh tokens on use accept only the newest token—once the second machine refreshes, the original machine may be signed out. To share live OAuth accounts across machines without token collisions, use an auth broker instead.`]}),`
`]}),`
`,(0,n.jsxs)(r.h2,{id:`share-credentials-across-machines-continuum-auth-broker`,children:[`Share credentials across machines (`,(0,n.jsx)(r.code,{children:`continuum auth-broker`}),`)`]}),`
`,(0,n.jsxs)(r.p,{children:[`Use `,(0,n.jsx)(r.code,{children:`continuum auth-broker`}),` when several trusted machines should share one pool of accounts and keep OAuth refresh tokens on one host.`]}),`
`,(0,n.jsx)(r.p,{children:`On the broker host:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`continuum auth-broker login anthropic
continuum auth-broker serve                # default bind: 127.0.0.1:8765
continuum auth-broker token                # print the bearer token
`})}),`
`,(0,n.jsx)(r.p,{children:`For a remote broker host where the OAuth browser callback must reach your laptop, tunnel the callback over SSH:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`continuum auth-broker login anthropic --via=user@broker
`})}),`
`,(0,n.jsx)(r.p,{children:`Expose the broker only over a private network (such as Tailscale or WireGuard) or behind a TLS-terminating reverse proxy—the broker speaks plain HTTP.`}),`
`,(0,n.jsxs)(r.p,{children:[`On each client machine, point Continuum at the broker via environment variables or global `,(0,n.jsx)(r.code,{children:`~/.continuum/agent/config.yml`}),` (project config can never redirect credentials):`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`export CONTINUUM_AUTH_BROKER_URL="https://auth.example.internal"
export CONTINUUM_AUTH_BROKER_TOKEN="<broker-token>"
continuum auth-broker status
`})}),`
`,(0,n.jsx)(r.p,{children:`Key broker behaviors:`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Trust boundary:`}),` clients receive API keys and OAuth `,(0,n.jsx)(r.strong,{children:`access`}),` tokens so they call providers directly; OAuth `,(0,n.jsx)(r.strong,{children:`refresh`}),` tokens stay on the broker. Clients cache a short-lived encrypted snapshot at `,(0,n.jsx)(r.code,{children:`~/.continuum/cache/auth-broker-snapshot.enc`}),`.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Fail closed:`}),` if `,(0,n.jsx)(r.code,{children:`auth.broker.url`}),` is set without a token, startup fails instead of silently falling back to local `,(0,n.jsx)(r.code,{children:`agent.db`}),`.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Migration & rotation:`}),` upload existing local credentials with `,(0,n.jsx)(r.code,{children:`continuum auth-broker migrate --from-local`}),` (add `,(0,n.jsx)(r.code,{children:`--include-oauth`}),` or `,(0,n.jsx)(r.code,{children:`--include-env`}),` as needed). Rotate the broker bearer with `,(0,n.jsx)(r.code,{children:`continuum auth-broker token --regenerate`}),`, then restart the broker and update clients.`]}),`
`]}),`
`,(0,n.jsxs)(r.h2,{id:`proxy-requests-without-sharing-tokens-continuum-auth-gateway`,children:[`Proxy requests without sharing tokens (`,(0,n.jsx)(r.code,{children:`continuum auth-gateway`}),`)`]}),`
`,(0,n.jsxs)(r.p,{children:[`Use `,(0,n.jsx)(r.code,{children:`continuum auth-gateway`}),` when less-trusted clients (containers, CI runners, helper tools) need to call models without ever receiving provider API keys or OAuth tokens.`]}),`
`,(0,n.jsxs)(r.h3,{id:`network-gateway-serve`,children:[`Network gateway (`,(0,n.jsx)(r.code,{children:`serve`}),`)`]}),`
`,(0,n.jsx)(r.p,{children:`The network gateway sits in front of an auth broker and serves OpenAI, Anthropic, Responses, pi-native, image, speech, transcription, embedding, rerank, and Spotlight routes:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`continuum auth-gateway serve               # default bind: 127.0.0.1:4000
continuum auth-gateway token               # print or --regenerate the gateway bearer
continuum auth-gateway check               # verify broker credentials
`})}),`
`,(0,n.jsxs)(r.p,{children:[`To issue restricted tokens for specific tools or CI jobs, pass `,(0,n.jsx)(r.code,{children:`--clients=<file>`}),` with SHA-256 token digests (`,(0,n.jsx)(r.code,{children:`tokenSha256`}),`), allowed `,(0,n.jsx)(r.code,{children:`models`}),`, and optional `,(0,n.jsx)(r.code,{children:`accounts`}),` (identity keys from `,(0,n.jsx)(r.code,{children:`continuum usage accounts`}),`):`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-json`,children:`{
  "ci": {
    "tokenSha256": "<hex-sha256-of-client-token>",
    "models": ["anthropic/claude-opus-5-5", "openai-codex/*"],
    "accounts": {
      "anthropic": ["email:ci@example.com|org:org-team"]
    }
  }
}
`})}),`
`,(0,n.jsxs)(r.p,{children:[`Client tokens cannot query `,(0,n.jsx)(r.code,{children:`/v1/usage`}),`, cannot use unlisted models or accounts, and are reloaded every 10 seconds without restarting the gateway.`]}),`
`,(0,n.jsxs)(r.h3,{id:`local-parent-process-gateway-stdio`,children:[`Local parent-process gateway (`,(0,n.jsx)(r.code,{children:`stdio`}),`)`]}),`
`,(0,n.jsx)(r.p,{children:`For a single trusted local parent process (an editor, script, or helper tool), run:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`continuum auth-gateway stdio
`})}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`stdio`}),` needs no port, no bearer token, and no auth broker—it reads JSON-line requests from `,(0,n.jsx)(r.code,{children:`stdin`}),` and uses Continuum's own credentials, `,(0,n.jsx)(r.code,{children:`models.yml`}),`, and model roles (including `,(0,n.jsx)(r.code,{children:`@role`}),` selectors and `,(0,n.jsx)(r.code,{children:`retry.fallbackChains`}),`).`]}),`
`,(0,n.jsx)(r.h2,{id:`settings`,children:`Settings`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Setting`}),(0,n.jsx)(r.th,{children:`Default`}),(0,n.jsx)(r.th,{children:`What it does`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`auth.encrypt`})}),(0,n.jsx)(r.td,{children:`unset`}),(0,n.jsxs)(r.td,{children:[`Force AES-256-GCM encryption of `,(0,n.jsx)(r.code,{children:`agent.db`}),` credentials using your OS vault (`,(0,n.jsx)(r.code,{children:`true`}),`, `,(0,n.jsx)(r.code,{children:`false`}),`, or `,(0,n.jsx)(r.code,{children:`CONTINUUM_AUTH_ENCRYPT`}),`). Global only.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`auth.broker.url`})}),(0,n.jsx)(r.td,{children:`unset`}),(0,n.jsxs)(r.td,{children:[`URL of a shared `,(0,n.jsx)(r.code,{children:`continuum auth-broker serve`}),` instance (`,(0,n.jsx)(r.code,{children:`CONTINUUM_AUTH_BROKER_URL`}),`). Global only.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`auth.broker.token`})}),(0,n.jsx)(r.td,{children:`unset`}),(0,n.jsxs)(r.td,{children:[`Bearer token for the auth broker (`,(0,n.jsx)(r.code,{children:`CONTINUUM_AUTH_BROKER_TOKEN`}),`). Global only.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`auth.unpausedProviders`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`[]`})}),(0,n.jsx)(r.td,{children:`Opt back into providers paused for account risk. Global only.`})]})]})]}),`
`,(0,n.jsx)(r.h2,{id:`troubleshooting`,children:`Troubleshooting`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Symptom`}),(0,n.jsx)(r.th,{children:`Fix`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Exported API key is ignored`}),(0,n.jsxs)(r.td,{children:[`A stored `,(0,n.jsx)(r.code,{children:`/login`}),` account, `,(0,n.jsx)(r.code,{children:`models.yml`}),` key, or `,(0,n.jsx)(r.code,{children:`--api-key`}),` outranks environment variables. Run `,(0,n.jsx)(r.code,{children:`/logout <provider>`}),` or inspect `,(0,n.jsx)(r.code,{children:`/login`}),` to see which source is active.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`/logout`}),` left the provider still authenticated`]}),(0,n.jsxs)(r.td,{children:[`You have another stored account, an exported environment variable, a `,(0,n.jsx)(r.code,{children:`.env`}),` entry, or a `,(0,n.jsx)(r.code,{children:`models.yml`}),` key. Check the message after `,(0,n.jsx)(r.code,{children:`/logout`}),` to see the remaining source.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`continuum auth export`}),` refuses to run`]}),(0,n.jsxs)(r.td,{children:[`An auth broker is configured; credentials live on the broker host, not in local `,(0,n.jsx)(r.code,{children:`agent.db`}),`. Run `,(0,n.jsx)(r.code,{children:`continuum auth export`}),` on the broker host or clear `,(0,n.jsx)(r.code,{children:`auth.broker.url`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Browser OAuth callback fails on a remote machine`}),(0,n.jsxs)(r.td,{children:[`Use the provider's device flow (for example `,(0,n.jsx)(r.code,{children:`/login openai-codex-device`}),`), paste the callback URL or code back when prompted, or use `,(0,n.jsx)(r.code,{children:`continuum auth-broker login <provider> --via=user@host`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Broker clients fail to start`}),(0,n.jsxs)(r.td,{children:[`Run `,(0,n.jsx)(r.code,{children:`continuum auth-broker status`}),`. Verify URL reachability and that `,(0,n.jsx)(r.code,{children:`CONTINUUM_AUTH_BROKER_TOKEN`}),` matches the running broker (restart the broker after `,(0,n.jsx)(r.code,{children:`--regenerate`}),`).`]})]})]})]}),`
`,(0,n.jsx)(r.h2,{id:`related`,children:`Related`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/providers`,children:`Providers`}),`: provider-specific sign-in steps, plan routes, and caveats.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/privacy`,children:`What leaves your machine`}),`: secret redaction (`,(0,n.jsx)(r.code,{children:`secrets.yml`}),`) and outbound network flows.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/env`,children:`Environment variables`}),`: exact environment variable names for every provider and auth setting.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/usage`,children:`Speed, usage & cost`}),`: account rotation, usage limits, and `,(0,n.jsx)(r.code,{children:`continuum usage accounts`}),`.`]}),`
`]})]})}function a(e={}){let{wrapper:r}={...t(),...e.components};return r?(0,n.jsx)(r,{...e,children:(0,n.jsx)(i,{...e})}):i(e)}export{a as default,r as meta};