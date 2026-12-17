# pi-read-definitions

Gives [Pi](https://pi.dev) the tool `definitions`, which reads the whole definitions of functions, methods, types, traits, classes and constants by name, with their doc comments and attributes.

An agent that explores code often searches for a name, reads a line range around the hit, then searches for the next name: each step is one more model request, and each request rereads the whole context. One `definitions` call takes several names and returns each whole definition, so a codemode script reads a feature in one step.

It covers Rust, TypeScript, TSX, JavaScript and Python, through the [ast-grep](https://ast-grep.github.io/) CLI, and follows `.gitignore`.

## Install

```sh
brew install ast-grep
pi install git:github.com/uael/pi-read-definitions
```

## Use

```js
const { definitions, missing } = await tools.definitions({ names: ['apply_rule', 'Rule'], path: 'crates/visuals' });
```

Each definition has its `name`, `file`, `start` and `end` lines and `text`. `missing` lists the names that have no definition under `path`.
