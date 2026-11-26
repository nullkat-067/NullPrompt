# NullPrompt

**Aris — The Digital Prompt Assistant**

NullPrompt is a terminal tool that helps you think through a project idea and turn it into a prompt an AI coding assistant (Claude, for example) can build from. You talk to **Aris**, a prompt engineer that asks only what it needs to, makes sensible technical decisions, and saves the result as a Markdown file you can paste anywhere.

Made by **NullKat Development** · MIT License

```
 NULL
 PROMPT      ← the real logo adapts to your terminal width, including narrow phone screens
```

## Features

- Persistent terminal chat with conversation context, with replies streamed as they are written
- Startup sequence: a step-by-step loading checklist (3.5 s), a one-second `ascii.live/rick` rickroll, then the logo blinks three times and the chat opens
- `/prompt` turns a rough idea into a complete prompt and saves it to `project/`
- `/refine` edits a saved prompt in place while preserving everything you didn't ask to change
- Works with any OpenAI-compatible provider (hosted or local)
- Aris's personality and method live in `config/prompt.txt`, so you can change how it works
- No runtime dependencies: just Node.js
- Atomic file writes, so Ctrl+C never leaves a broken config or half-written prompt
- API keys are never printed, logged or written into generated prompts

## Requirements

- Node.js 18 or newer
- An API key for an OpenAI-compatible provider (or a local server such as Ollama)

## Install

```bash
git clone <your-repository-url> nullprompt
cd nullprompt
npm install
npm start
```

`npm install` has nothing to download (there are no dependencies), but it keeps the usual workflow working. You can also run `node main.js` directly.

**Termux (Android):**

```bash
pkg install nodejs git
git clone <your-repository-url> nullprompt
cd nullprompt && npm start
```

## First run

If `config/config.json` doesn't exist, NullPrompt walks you through setup:

| Question | Notes |
| --- | --- |
| Provider name | Free text. Known names (`openai`, `openrouter`, `groq`, `together`, `deepseek`, `mistral`, `gemini`, `ollama`, `lmstudio`) pre-fill a base URL |
| API key | Typed hidden. Can stay empty for local servers |
| Base URL | e.g. `https://api.openai.com/v1`. Required for providers without a preset |
| API format | `openai` (default, works for almost every provider) or `anthropic` |
| Model name | The model ID your provider expects |
| Assistant name | Defaults to `Aris` |
| Your display name | Optional. Defaults to `User` |

Settings are saved to `config/config.json` (permissions `600`), which is ignored by Git. See `config/config.example.json` for the format.

You can supply the key through the environment instead of the file. `NULLPROMPT_API_KEY` takes priority and is never written to disk.

```bash
NULLPROMPT_API_KEY=your-key npm start
```

## Using it

Type normally to talk to Aris:

```
<User>: Halo
<Aris>: Halo! Ada ide project yang ingin kamu kembangkan?
```

When the idea is ready, generate a prompt:

```
/prompt Buat sebuah website portfolio developer dengan terminal interaktif, desain cyberpunk merah hitam, dan animasi yang halus.
```

Aris writes the prompt, saves it as `project/developer-portfolio.md` (or a similar name), and shows the file name and location. The prompt isn't printed unless you ask for it with `/show`. If something critical is missing, Aris asks one short question first. Your next message is treated as the answer.

Then adjust it:

```
/refine developer-portfolio.md Tambahkan sistem dark mode dan pastikan semua komponen responsif.
```

Only the parts affected by your change are touched. If the update comes back much shorter than the original, NullPrompt asks before saving it.

## Commands

| Command | What it does |
| --- | --- |
| `/prompt <idea>` | Generate a prompt and save it to `project/`. If the file name exists, you choose: overwrite, save under a new name, or cancel |
| `/refine <file.md> <edit>` | Apply a focused edit to `project/<file.md>`. Quote names with spaces: `/refine "my file.md" edit` |
| `/show <file.md>` | Print a saved prompt |
| `/history` | List saved prompts, newest first |
| `/config` | Show settings. `/config setup` re-runs setup, `/config test` checks the connection, `/config set <key> <value>` changes one value |
| `/clear` | Clear the conversation context |
| `/help` | Show the command list |
| `/exit` | Quit (Ctrl+D also works) |

Settable keys: `provider`, `baseUrl`, `apiType`, `stream` (`on`/`off`), `model`, `apiKey` (prompted hidden if you omit the value), `assistantName`, `userName`, `maxTokens`, `temperature`. Use `default` as the value to clear `maxTokens`, `temperature` or `userName`.

**Ctrl+C:** cancels a running request. At an empty prompt, press it twice to quit. Files are written atomically, so nothing is corrupted either way.

## Provider compatibility

NullPrompt sends standard `POST {baseUrl}/chat/completions` requests with a Bearer token, so any provider, gateway or local server that speaks the OpenAI chat completions format works, including ones not listed below: pick any provider name and enter its base URL. Anthropic's native Messages API is supported through the `anthropic` API format. Typical base URLs:

| Provider | Base URL |
| --- | --- |
| OpenAI | `https://api.openai.com/v1` |
| OpenRouter | `https://openrouter.ai/api/v1` |
| Groq | `https://api.groq.com/openai/v1` |
| Together | `https://api.together.xyz/v1` |
| DeepSeek | `https://api.deepseek.com/v1` |
| Mistral | `https://api.mistral.ai/v1` |
| Google Gemini (OpenAI-compatible) | `https://generativelanguage.googleapis.com/v1beta/openai` |
| Anthropic (set API format to `anthropic`) | `https://api.anthropic.com/v1` |
| Ollama (local) | `http://localhost:11434/v1` |
| LM Studio (local) | `http://localhost:1234/v1` |

Providers change endpoints and model names over time, so check your provider's documentation. If a model produces long prompts that get cut off, raise the limit with `/config set maxTokens 8192`.

Set `NULLPROMPT_NO_ANIM=1` to skip the whole startup sequence, rickroll included. The rickroll needs internet; if `ascii.live` is unreachable it is skipped silently.

## Customizing Aris

`config/prompt.txt` is the system instruction Aris loads on every request. It covers identity, tone, and how prompts are engineered. Edit it freely; changes apply immediately, with no restart. Two placeholders are available: `{{assistant_name}}` and `{{user_name}}`.

The machine-readable parts of `/prompt` and `/refine` (file name line, clarifying questions, output rules) are handled in `lib/prompt.js`, so customizing the persona can't break saving.

## Project layout

```
nullprompt/
├── main.js              # chat loop, commands, setup wizard
├── package.json
├── lib/
│   ├── ai.js            # config storage, OpenAI-compatible client, secret redaction
│   ├── prompt.js        # system prompt, task templates, safe project/ file access
│   └── terminal.js      # logo, Markdown rendering, spinner, input, command parsing
├── config/
│   ├── prompt.txt       # Aris's instructions
│   ├── config.example.json
│   └── config.json      # created on first run (git-ignored)
└── project/             # generated prompts (git-ignored)
```

## Security notes

- `config/config.json`, `.env` files and everything in `project/` are git-ignored.
- Error messages are scrubbed of anything that looks like a key or bearer token.
- `/refine` and `/show` only accept plain file names inside `project/`. Paths, `..`, hidden files and symlinks that point elsewhere are rejected.
- Your conversation and prompts are sent to the provider you configure. Use a local model if that matters.

## Troubleshooting

| Problem | Try |
| --- | --- |
| `Authentication failed` | `/config set apiKey` and enter the key again |
| `Not found (404)` | Check the base URL (usually ends in `/v1`) and the model name |
| `Could not reach …` | Check your connection, or that the local server is running |
| Replies arrive all at once, or garbled | Some providers don't support streaming: `/config set stream off` |
| Replies feel slow | Streaming shows text immediately, but total time depends on the model. Pick a faster model, or `/config set maxTokens 1024` for shorter chat replies |
| Reply or prompt cut off | `/config set maxTokens 8192` |
| Garbled box characters | Use a terminal font with Unicode box-drawing support, or set `NO_COLOR=1` |

## License

MIT © 2026 NullKat Development. See [LICENSE](LICENSE).
