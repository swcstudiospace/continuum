import{t as e}from"./jsx-runtime-BHwPObl3.js";import{n as t}from"./lib-RSm_LT27.js";var n=e(),r={group:`Models & accounts`,slug:`custom-models`,title:`Custom & local models`,lede:`Run Continuum on a local model server, a company gateway, or any endpoint that speaks a supported API.`};function i(e){let r={a:`a`,blockquote:`blockquote`,code:`code`,h2:`h2`,h3:`h3`,li:`li`,ol:`ol`,p:`p`,pre:`pre`,strong:`strong`,table:`table`,tbody:`tbody`,td:`td`,th:`th`,thead:`thead`,tr:`tr`,ul:`ul`,...t(),...e.components};return(0,n.jsxs)(n.Fragment,{children:[(0,n.jsx)(r.p,{children:`Continuum ships with a catalog of hosted providers. This page is for everything outside it: a model running on your own machine, an OpenAI-compatible server on your network, a company gateway in front of a hosted provider, or a model Continuum does not list.`}),`
`,(0,n.jsxs)(r.p,{children:[`For local engines you usually need no configuration. For everything else you describe the endpoint once in a file named `,(0,n.jsx)(r.code,{children:`models.yml`}),`. To sign in to a built-in provider, see `,(0,n.jsx)(r.a,{href:`/docs/providers`,children:`Providers`}),` instead.`]}),`
`,(0,n.jsx)(r.h2,{id:`use-a-local-engine`,children:`Use a local engine`}),`
`,(0,n.jsxs)(r.p,{children:[`Start the server, then open `,(0,n.jsx)(r.code,{children:`/model`}),` in Continuum. Continuum looks for these engines on their default ports and lists the models they serve:`]}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Engine`}),(0,n.jsx)(r.th,{children:`Where Continuum looks`}),(0,n.jsx)(r.th,{children:`Change the address with`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Ollama`}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`http://127.0.0.1:11434`})}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`OLLAMA_BASE_URL`}),` or `,(0,n.jsx)(r.code,{children:`OLLAMA_HOST`})]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`llama.cpp`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`http://127.0.0.1:8080`}),`, then `,(0,n.jsx)(r.code,{children:`http://127.0.0.1:9931`})]}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`LLAMA_CPP_BASE_URL`})})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`LM Studio`}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`http://127.0.0.1:1234/v1`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`LM_STUDIO_BASE_URL`})})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Apple Foundation Models`}),(0,n.jsx)(r.td,{children:`On-device, on Apple silicon Macs with Apple Intelligence enabled`}),(0,n.jsx)(r.td,{children:`Not applicable`})]})]})]}),`
`,(0,n.jsxs)(r.p,{children:[`No key is needed. Pick a model in `,(0,n.jsx)(r.code,{children:`/model`}),`, or start Continuum on one directly:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`continuum --model ollama/qwen3-coder:30b
`})}),`
`,(0,n.jsx)(r.p,{children:`From a shell, check what Continuum found:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`continuum models ollama
`})}),`
`,(0,n.jsx)(r.p,{children:`Notes on each engine:`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Ollama.`}),` Continuum reads each model's context size from Ollama. Set `,(0,n.jsx)(r.code,{children:`OLLAMA_CONTEXT_LENGTH`}),` to tell Continuum a different size. This does not change the context Ollama actually loads the model with; configure that in Ollama.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`LM Studio and llama.cpp.`}),` Continuum reads the context size the model was loaded with, and refreshes it after the first response loads the model.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Apple Foundation Models.`}),` The model appears as `,(0,n.jsx)(r.code,{children:`apple/on-device`}),`. Continuum never selects it for you, because its context window can be smaller than Continuum's own instructions. Choose it deliberately.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Other OpenAI-compatible local servers.`}),` A server that is not LM Studio but serves `,(0,n.jsx)(r.code,{children:`/v1/models`}),` can use the LM Studio slot: set `,(0,n.jsx)(r.code,{children:`LM_STUDIO_BASE_URL`}),` to its address.`]}),`
`]}),`
`,(0,n.jsxs)(r.p,{children:[`If your server needs a key, run `,(0,n.jsx)(r.code,{children:`/login`}),` and pick the engine, for example `,(0,n.jsx)(r.strong,{children:`Ollama (Local OpenAI-compatible)`}),`, then paste the key.`]}),`
`,(0,n.jsx)(r.h3,{id:`vllm`,children:`vLLM`}),`
`,(0,n.jsx)(r.p,{children:`vLLM is not probed automatically. Use one of these:`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[`Run `,(0,n.jsx)(r.code,{children:`/login`}),`, choose `,(0,n.jsx)(r.strong,{children:`vLLM (Local OpenAI-compatible)`}),`, and leave the key empty for a server without authentication. Continuum uses `,(0,n.jsx)(r.code,{children:`http://127.0.0.1:8000/v1`}),`.`]}),`
`,(0,n.jsxs)(r.li,{children:[`For a server at another address, add it to `,(0,n.jsx)(r.code,{children:`models.yml`}),`:`]}),`
`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-yaml`,children:`providers:
  vllm:
    baseUrl: http://192.168.5.3:8085/v1
    auth: none
`})}),`
`,(0,n.jsx)(r.p,{children:`Continuum lists the models the server reports and uses the context size vLLM advertises.`}),`
`,(0,n.jsxs)(r.blockquote,{children:[`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.strong,{children:`Note:`}),` Small local models often struggle with Continuum's tools and long instructions. If a model answers in chat but fails at coding tasks, try a larger model before changing configuration.`]}),`
`]}),`
`,(0,n.jsx)(r.h2,{id:`add-a-custom-provider`,children:`Add a custom provider`}),`
`,(0,n.jsxs)(r.p,{children:[`Create `,(0,n.jsx)(r.code,{children:`~/.continuum/agent/models.yml`}),`. This is the smallest setup for a server that implements the OpenAI Chat Completions API and needs no key:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-yaml`,children:`providers:
  lab:
    baseUrl: http://127.0.0.1:8000/v1
    api: openai-completions
    auth: none
    models:
      - id: Qwen/Qwen2.5-Coder-32B-Instruct
`})}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.code,{children:`lab`}),` is the provider name. You choose it.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.code,{children:`id`}),` is the exact model ID the server expects.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.code,{children:`api`}),` says which protocol the server speaks. See `,(0,n.jsx)(r.a,{href:`#api-types`,children:`API types`}),`.`]}),`
`]}),`
`,(0,n.jsx)(r.p,{children:`Check that Continuum loaded it, then send one prompt:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`continuum models lab
continuum -p --model lab/Qwen/Qwen2.5-Coder-32B-Instruct "Reply with only OK"
`})}),`
`,(0,n.jsxs)(r.p,{children:[`To use the model every day, open `,(0,n.jsx)(r.code,{children:`/model`}),` and assign it to a role. See `,(0,n.jsx)(r.a,{href:`/docs/roles`,children:`Models & roles`}),`.`]}),`
`,(0,n.jsx)(r.h3,{id:`let-continuum-discover-the-model-list`,children:`Let Continuum discover the model list`}),`
`,(0,n.jsxs)(r.p,{children:[`If the server lists its models, skip the `,(0,n.jsx)(r.code,{children:`models`}),` section and ask Continuum to fetch the list:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-yaml`,children:`providers:
  lab:
    baseUrl: http://127.0.0.1:8000/v1
    api: openai-completions
    auth: none
    discovery:
      type: openai-models-list
`})}),`
`,(0,n.jsxs)(r.p,{children:[`Run `,(0,n.jsx)(r.code,{children:`continuum models refresh lab`}),` to fetch the list now.`]}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:(0,n.jsx)(r.code,{children:`discovery.type`})}),(0,n.jsx)(r.th,{children:`Use it for`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`openai-models-list`})}),(0,n.jsxs)(r.td,{children:[`Any OpenAI-compatible server with a `,(0,n.jsx)(r.code,{children:`/v1/models`}),` endpoint.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`ollama`})}),(0,n.jsx)(r.td,{children:`An Ollama server at a non-default address.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`llama.cpp`})}),(0,n.jsx)(r.td,{children:`A llama.cpp server at a non-default address.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`lm-studio`})}),(0,n.jsx)(r.td,{children:`An LM Studio server at a non-default address.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`litellm`})}),(0,n.jsx)(r.td,{children:`A LiteLLM gateway.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`openrouter`})}),(0,n.jsx)(r.td,{children:`A gateway that serves OpenRouter's API under its own URL.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`proxy`})}),(0,n.jsx)(r.td,{children:`A proxy that serves both OpenAI-style and Anthropic-style models.`})]})]})]}),`
`,(0,n.jsxs)(r.p,{children:[`Do not use `,(0,n.jsx)(r.code,{children:`ollama`}),` for a generic OpenAI-compatible server. Ollama discovery calls Ollama's own endpoints.`]}),`
`,(0,n.jsxs)(r.p,{children:[`A slow or remote server may need more time. Set `,(0,n.jsx)(r.code,{children:`discovery.timeoutMs`}),` to a larger number of milliseconds.`]}),`
`,(0,n.jsx)(r.h3,{id:`add-a-key`,children:`Add a key`}),`
`,(0,n.jsxs)(r.p,{children:[`Point `,(0,n.jsx)(r.code,{children:`apiKey`}),` at an environment variable:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-yaml`,children:`providers:
  myco:
    baseUrl: https://llm.internal.example/v1
    api: openai-completions
    apiKey: MYCO_LLM_API_KEY
    models:
      - id: myco-large
        name: MyCo Large
        reasoning: true
        input: [text, image]
        contextWindow: 200000
        maxTokens: 32000
`})}),`
`,(0,n.jsxs)(r.p,{children:[`Continuum reads `,(0,n.jsx)(r.code,{children:`apiKey`}),` in this order:`]}),`
`,(0,n.jsxs)(r.ol,{children:[`
`,(0,n.jsxs)(r.li,{children:[`A value that starts with `,(0,n.jsx)(r.code,{children:`!`}),` is a shell command. Its output is the key, for example `,(0,n.jsx)(r.code,{children:`apiKey: "!op read op://team/llm/key"`}),`.`]}),`
`,(0,n.jsx)(r.li,{children:`Otherwise Continuum looks for an environment variable with that name.`}),`
`,(0,n.jsx)(r.li,{children:`If no such variable is set, Continuum uses the text itself as the key.`}),`
`]}),`
`,(0,n.jsxs)(r.blockquote,{children:[`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.strong,{children:`Warning:`}),` Because of rule 3, a misspelled or unset variable name is sent to the server as the key. If you get a 401, check that the variable is exported in the shell that starts Continuum.`]}),`
`]}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:(0,n.jsx)(r.code,{children:`auth`})}),(0,n.jsx)(r.th,{children:`Meaning`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`apiKey`}),` (default)`]}),(0,n.jsxs)(r.td,{children:[`The provider needs `,(0,n.jsx)(r.code,{children:`apiKey`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`none`})}),(0,n.jsx)(r.td,{children:`No key. Use this for local servers without authentication.`})]})]})]}),`
`,(0,n.jsxs)(r.p,{children:[`Some gateways want the key in an `,(0,n.jsx)(r.code,{children:`Authorization: Bearer`}),` header no matter which API they speak. Add `,(0,n.jsx)(r.code,{children:`authHeader: true`}),` for those. Add any other fixed headers under `,(0,n.jsx)(r.code,{children:`headers`}),`.`]}),`
`,(0,n.jsx)(r.h3,{id:`describe-the-model`,children:`Describe the model`}),`
`,(0,n.jsxs)(r.p,{children:[`Only `,(0,n.jsx)(r.code,{children:`id`}),` is required. Continuum fills in defaults for the rest, but the defaults are guesses. Set the real values so the context meter, compaction, and cost display are right.`]}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Field`}),(0,n.jsx)(r.th,{children:`What it does`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`id`})}),(0,n.jsx)(r.td,{children:`The model ID the server expects. Required.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`name`})}),(0,n.jsxs)(r.td,{children:[`Label shown in `,(0,n.jsx)(r.code,{children:`/model`}),`. Defaults to the ID.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`contextWindow`})}),(0,n.jsx)(r.td,{children:`Total tokens the model accepts.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`maxTokens`})}),(0,n.jsx)(r.td,{children:`Most tokens the model may output in one reply.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`input`})}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`[text]`}),` or `,(0,n.jsx)(r.code,{children:`[text, image]`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`reasoning`})}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`true`}),` if the model supports thinking levels.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`cost`})}),(0,n.jsxs)(r.td,{children:[`Price per million tokens: `,(0,n.jsx)(r.code,{children:`input`}),`, `,(0,n.jsx)(r.code,{children:`output`}),`, `,(0,n.jsx)(r.code,{children:`cacheRead`}),`, `,(0,n.jsx)(r.code,{children:`cacheWrite`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`maxContextWindow`})}),(0,n.jsxs)(r.td,{children:[`A larger window the endpoint also accepts. `,(0,n.jsx)(r.code,{children:`/extended-context on`}),` switches to it.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`api`}),`, `,(0,n.jsx)(r.code,{children:`baseUrl`}),`, `,(0,n.jsx)(r.code,{children:`headers`})]}),(0,n.jsx)(r.td,{children:`Override the provider's values for this model.`})]})]})]}),`
`,(0,n.jsx)(r.p,{children:`If you do not say whether a model supports thinking and Continuum cannot tell from the model's name, Continuum finds out the first time you use a thinking level. It sends a few small test requests, which contain a fixed arithmetic question and nothing from your conversation, and remembers the result.`}),`
`,(0,n.jsx)(r.h2,{id:`change-a-built-in-provider`,children:`Change a built-in provider`}),`
`,(0,n.jsxs)(r.p,{children:[`A provider entry without `,(0,n.jsx)(r.code,{children:`models`}),` adjusts a provider Continuum already knows. Use it to route a built-in provider through a company gateway, or to correct one model's details:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-yaml`,children:`providers:
  openai:
    baseUrl: https://gateway.internal.example/v1
    apiKey: COMPANY_OPENAI_KEY
    headers:
      X-Team: coding
    modelOverrides:
      gpt-5.4:
        contextWindow: 400000
`})}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`modelOverrides`}),` takes the same fields as a model entry, except `,(0,n.jsx)(r.code,{children:`id`}),`, and changes only the fields you list.`]}),`
`,(0,n.jsx)(r.h2,{id:`api-types`,children:`API types`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:(0,n.jsx)(r.code,{children:`api`})}),(0,n.jsx)(r.th,{children:`The endpoint speaks`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`openai-completions`})}),(0,n.jsxs)(r.td,{children:[`OpenAI Chat Completions (`,(0,n.jsx)(r.code,{children:`/v1/chat/completions`}),`). The most common choice for local and third-party servers.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`openai-responses`})}),(0,n.jsxs)(r.td,{children:[`OpenAI Responses (`,(0,n.jsx)(r.code,{children:`/v1/responses`}),`).`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`azure-openai-responses`})}),(0,n.jsx)(r.td,{children:`Azure OpenAI Responses.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`anthropic-messages`})}),(0,n.jsxs)(r.td,{children:[`Anthropic Messages (`,(0,n.jsx)(r.code,{children:`/v1/messages`}),`).`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`google-generative-ai`})}),(0,n.jsx)(r.td,{children:`Google Gemini API.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`google-vertex`})}),(0,n.jsx)(r.td,{children:`Gemini on Vertex AI.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`bedrock-converse-stream`})}),(0,n.jsx)(r.td,{children:`Amazon Bedrock Converse.`})]})]})]}),`
`,(0,n.jsxs)(r.p,{children:[`Set `,(0,n.jsx)(r.code,{children:`api`}),` on the provider, or on each model when one provider mixes protocols. An endpoint that speaks none of these needs an extension; see `,(0,n.jsx)(r.a,{href:`/docs/extension-authoring`,children:`Authoring extensions`}),`.`]}),`
`,(0,n.jsx)(r.h2,{id:`fix-compatibility-problems`,children:`Fix compatibility problems`}),`
`,(0,n.jsxs)(r.p,{children:[`"OpenAI-compatible" servers differ in small ways. Continuum detects most differences on its own. When a request fails with a 400, find the matching row and add the option under `,(0,n.jsx)(r.code,{children:`compat`}),`, on the provider or on one model:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-yaml`,children:`providers:
  lab:
    baseUrl: http://127.0.0.1:8000/v1
    api: openai-completions
    auth: none
    compat:
      maxTokensField: max_tokens
      supportsDeveloperRole: false
    models:
      - id: my-model
`})}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`The server`}),(0,n.jsx)(r.th,{children:`Set`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[`Rejects `,(0,n.jsx)(r.code,{children:`max_completion_tokens`})]}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`compat.maxTokensField: max_tokens`})})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[`Rejects the `,(0,n.jsx)(r.code,{children:`developer`}),` role`]}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`compat.supportsDeveloperRole: false`})})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[`Rejects `,(0,n.jsx)(r.code,{children:`tool_choice`})]}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`compat.supportsToolChoice: false`})})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[`Rejects `,(0,n.jsx)(r.code,{children:`store`})]}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`compat.supportsStore: false`})})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[`Rejects `,(0,n.jsx)(r.code,{children:`stream_options`}),`, or reports no token usage`]}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`compat.supportsUsageInStreaming: false`})})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[`Rejects `,(0,n.jsx)(r.code,{children:`reasoning_effort`})]}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`compat.supportsReasoningEffort: false`})})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Expects thinking in another shape`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`compat.thinkingFormat`}),`: `,(0,n.jsx)(r.code,{children:`openai`}),`, `,(0,n.jsx)(r.code,{children:`openrouter`}),`, `,(0,n.jsx)(r.code,{children:`zai`}),`, `,(0,n.jsx)(r.code,{children:`qwen`}),`, or `,(0,n.jsx)(r.code,{children:`qwen-chat-template`})]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Returns thinking in another field`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`compat.reasoningContentField`}),`: `,(0,n.jsx)(r.code,{children:`reasoning_content`}),`, `,(0,n.jsx)(r.code,{children:`reasoning`}),`, or `,(0,n.jsx)(r.code,{children:`reasoning_text`})]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Needs extra fields in every request`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`compat.extraBody`}),`, a map merged into the request body`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[`Speaks the Anthropic API but rejects `,(0,n.jsx)(r.code,{children:`strict`}),` on tools`]}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`disableStrictTools: true`}),` on the provider (not under `,(0,n.jsx)(r.code,{children:`compat`}),`)`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Runs locally and cannot decode WebP images`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`imageInputDecoder: stb`}),` on the model (not under `,(0,n.jsx)(r.code,{children:`compat`}),`)`]})]})]})]}),`
`,(0,n.jsxs)(r.p,{children:[`Change one option at a time, and only for an error you have seen. A `,(0,n.jsx)(r.code,{children:`compat`}),` block copied from somewhere else can turn off features your server supports.`]}),`
`,(0,n.jsxs)(r.p,{children:[`A model's `,(0,n.jsx)(r.code,{children:`compat`}),` is merged over its provider's. A key Continuum does not know produces a warning that names the key, and the rest of the file still loads.`]}),`
`,(0,n.jsx)(r.h2,{id:`limits`,children:`Limits`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.code,{children:`models.yml`}),` is a per-user file. There is no project-level `,(0,n.jsx)(r.code,{children:`models.yml`}),`.`]}),`
`,(0,n.jsx)(r.li,{children:`It configures endpoints, not sign-in flows. A provider that needs a browser sign-in must be built in or come from an extension.`}),`
`,(0,n.jsxs)(r.li,{children:[`Role assignments and other settings do not belong here. They go in `,(0,n.jsx)(r.code,{children:`config.yml`}),`; see `,(0,n.jsx)(r.a,{href:`/docs/settings`,children:`Settings`}),`.`]}),`
`,(0,n.jsxs)(r.li,{children:[`Discovered details are only as good as what the server reports. If the context meter looks wrong, set `,(0,n.jsx)(r.code,{children:`contextWindow`}),` and `,(0,n.jsx)(r.code,{children:`maxTokens`}),` yourself, in the model entry or in `,(0,n.jsx)(r.code,{children:`modelOverrides`}),`.`]}),`
`]}),`
`,(0,n.jsx)(r.h2,{id:`troubleshooting`,children:`Troubleshooting`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Symptom`}),(0,n.jsx)(r.th,{children:`Fix`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.strong,{children:`Warning: models.yml validation failed — custom providers disabled`})}),(0,n.jsxs)(r.td,{children:[`The file has an error. Built-in providers keep working. Run `,(0,n.jsx)(r.code,{children:`continuum models`}),` to see which field failed. A provider with `,(0,n.jsx)(r.code,{children:`models`}),` needs `,(0,n.jsx)(r.code,{children:`baseUrl`}),`, an `,(0,n.jsx)(r.code,{children:`api`}),`, and either `,(0,n.jsx)(r.code,{children:`apiKey`}),` or `,(0,n.jsx)(r.code,{children:`auth: none`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[`A local engine's models are missing from `,(0,n.jsx)(r.code,{children:`/model`}),`.`]}),(0,n.jsxs)(r.td,{children:[`Check the server is running on the default port, or set the address variable from the table above. Then run `,(0,n.jsx)(r.code,{children:`continuum models refresh`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Your provider does not appear.`}),(0,n.jsxs)(r.td,{children:[`Run `,(0,n.jsx)(r.code,{children:`continuum models <provider>`}),`. Check that the top-level key is `,(0,n.jsx)(r.code,{children:`providers`}),` and the file is `,(0,n.jsx)(r.code,{children:`~/.continuum/agent/models.yml`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Requests return 401 or 403.`}),(0,n.jsxs)(r.td,{children:[`The key did not resolve. Check that the variable named in `,(0,n.jsx)(r.code,{children:`apiKey`}),` is exported. If the gateway expects a Bearer header, add `,(0,n.jsx)(r.code,{children:`authHeader: true`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Requests return 404.`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`api`}),` and `,(0,n.jsx)(r.code,{children:`baseUrl`}),` do not match the server. `,(0,n.jsx)(r.code,{children:`openai-completions`}),` needs a Chat Completions endpoint, and the base URL usually ends in `,(0,n.jsx)(r.code,{children:`/v1`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Discovery returns no models.`}),(0,n.jsxs)(r.td,{children:[`Confirm the server is up and the `,(0,n.jsx)(r.code,{children:`discovery.type`}),` matches it, then run `,(0,n.jsx)(r.code,{children:`continuum models refresh <provider>`}),`. Raise `,(0,n.jsx)(r.code,{children:`discovery.timeoutMs`}),` for a slow server.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Tool calls or thinking fail with a 400.`}),(0,n.jsxs)(r.td,{children:[`See `,(0,n.jsx)(r.a,{href:`#fix-compatibility-problems`,children:`Fix compatibility problems`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`The model runs out of context early, or the meter is wrong.`}),(0,n.jsxs)(r.td,{children:[`Set the real `,(0,n.jsx)(r.code,{children:`contextWindow`}),` and `,(0,n.jsx)(r.code,{children:`maxTokens`}),`. For Ollama, also raise the context size in Ollama itself.`]})]})]})]}),`
`,(0,n.jsx)(r.h2,{id:`related`,children:`Related`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/providers`,children:`Providers`}),`: sign in to built-in providers and gateways`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/roles`,children:`Models & roles`}),`: assign your custom model to `,(0,n.jsx)(r.code,{children:`default`}),`, `,(0,n.jsx)(r.code,{children:`smol`}),`, and other roles`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/env`,children:`Environment variables`}),`: every variable Continuum reads, including the local engine addresses`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/privacy`,children:`What leaves your machine`}),`: what a local model keeps on your machine and what still goes out`]}),`
`]})]})}function a(e={}){let{wrapper:r}={...t(),...e.components};return r?(0,n.jsx)(r,{...e,children:(0,n.jsx)(i,{...e})}):i(e)}export{a as default,r as meta};