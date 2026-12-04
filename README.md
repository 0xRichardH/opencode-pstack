# pstack for OpenCode

Use the official pstack Claude harness's skills, named agents, playbooks, scripts and guides in OpenCode V2. The parent session runs `/poteto-mode` and delegates work to `poteto-agent` or `comment-sicko` through OpenCode's `subagent` tool.

## Load a local checkout

Use OpenCode 2.4.4 and Node.js 22.18 or newer. Run `npm ci` in this repository. Add the absolute path to the checkout to `plugins` in your project's `opencode.jsonc`.

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["/absolute/path/to/opencode-pstack"]
}
```

Open the project and invoke `/poteto-mode`. Use `/setup-pstack` to select models for your installation. The `model` on a native subagent call is a chat model ID in `provider/model#variant` form. Configure roles for models available in your provider's catalog. The agent receives the installed skill path so it can open the worker instructions and linked resources.

By default, `pstack_models` reads `~/.agents/pstack-models.md` and follows its `read <path>` pointer or symbolic link. To supply your own paths, use the object form of a plugin entry. `modelSettingsPath` selects the role settings and `modelRoutingPath` selects the operator's routing instructions. Paths can be absolute, project-relative, or begin with `~/`.

```jsonc
{
  "plugins": [{
    "package": "/absolute/path/to/opencode-pstack",
    "options": {
      "modelSettingsPath": "~/.agents/pstack-models.md",
      "modelRoutingPath": "~/dotfiles/grok/.grok/rules/subagent-model-routing.md"
    }
  }]
}
```

## Verify a checkout

```sh
npm ci
npm run typecheck
npm test
node scripts/inventory.mjs
```

The inventory lists the pinned commit, upstream directory, content digest, public skills, agents, playbooks and every distribution path. The package test installs an npm tarball into a temporary project and runs OpenCode against that installation. Model routing tests use a local test provider. Live workflows require their respective services.

## Update the bundle

`npm run sync` imports the complete `harness/pstack/claude-code` directory from one commit on the `main` branch of `cursor/plugins`. Each changed snapshot updates [pstack.lock.json](pstack.lock.json). The importer preserves upstream bytes and executable bits, including the Claude manifest. Changes elsewhere in the monorepo leave the pin in place. The OpenCode adapter lives under `src/`.

In GitHub, enable Actions and the repository setting that allows Actions to create pull requests. **Sync pstack** runs daily at 04:17 UTC or on manual dispatch from the default branch. A validated update opens or refreshes the `sync/pstack` PR. Review the upstream comparison and changed paths there. If a new feature needs a host-specific behavior change, agree on that change before implementing it.

[Official Claude harness](https://github.com/cursor/plugins/tree/main/harness/pstack/claude-code) · [Upstream license](vendor/pstack/LICENSE)
