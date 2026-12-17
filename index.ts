import { Type } from '@earendil-works/pi-ai'
import { defineTool, type ExtensionAPI } from '@earendil-works/pi-coding-agent'
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

// The kinds of each ast-grep language that define a name in their name field.
const TS = ['function_declaration', 'generator_function_declaration', 'class_declaration', 'abstract_class_declaration', 'interface_declaration', 'type_alias_declaration', 'enum_declaration', 'method_definition', 'method_signature']
const KINDS: Record<string, string[]> = {
  rust: ['function_item', 'function_signature_item', 'struct_item', 'enum_item', 'union_item', 'trait_item', 'type_item', 'const_item', 'static_item', 'macro_definition', 'mod_item'],
  typescript: TS,
  tsx: TS,
  javascript: ['function_declaration', 'generator_function_declaration', 'class_declaration', 'method_definition'],
  python: ['function_definition', 'class_definition'],
}
// A function or class that a variable holds, such as export const useItems = () => {}.
const HELD = ['typescript', 'tsx', 'javascript']
// Lines above a definition that belong to it: doc comments, attributes and decorators.
const ABOVE = /^\s*(\/\/|\/\*|\*|#\[|@)/
const NAME = /^[A-Za-z_$][\w$]*$/
const escape = (name: string) => name.replace(/\$/g, '\\$')

// ast-grep reads its rules as YAML, of which JSON is a part.
function rules(names: string[]): string {
  const name = { field: 'name', regex: '^(' + names.map(escape).join('|') + ')$' }
  const docs: object[] = Object.entries(KINDS).map(([language, kinds]) => ({ id: 'def', language, rule: { any: kinds.map(kind => ({ kind })), has: name } }))
  for (const language of HELD) {
    const value = { field: 'value', any: ['arrow_function', 'function_expression', 'class'].map(kind => ({ kind })) }
    docs.push({ id: 'held', language, rule: { kind: 'variable_declarator', all: [{ has: name }, { has: value }] } })
  }
  return docs.map(doc => JSON.stringify(doc)).join('\n---\n')
}

interface Match {
  file: string
  text: string
  range: { start: { line: number }; end: { line: number } }
}

const definitions = defineTool({
  name: 'definitions',
  label: 'Definitions',
  description:
    'Read the whole definitions of functions, methods, types, traits, classes and constants by name, with their doc comments and attributes, in Rust, TypeScript, JavaScript and Python. One call takes several names, so it replaces a search for each name and a read of its line range.',
  parameters: Type.Object({
    names: Type.Array(Type.String({ description: 'An exact identifier, such as apply_rule or useItems' }), { minItems: 1, maxItems: 50 }),
    path: Type.Optional(Type.String({ description: 'A folder or file to search, relative to the working folder (default: the working folder)' })),
  }),
  outputSchema: Type.Object({
    definitions: Type.Array(Type.Object({ name: Type.String(), file: Type.String(), start: Type.Number(), end: Type.Number(), text: Type.String() })),
    missing: Type.Array(Type.String()),
  }),
  async execute(_id, params, signal, _update, ctx) {
    const bad = params.names.filter(n => !NAME.test(n))
    if (bad.length) throw new Error('Not an identifier: ' + bad.join(', '))
    const out = await new Promise<string>((done, fail) =>
      execFile('ast-grep', ['scan', '--inline-rules', rules(params.names), '--json=stream', params.path ?? '.'], { cwd: ctx.cwd, maxBuffer: 256 * 1024 * 1024, signal }, (error, stdout, stderr) => {
        if ((error as NodeJS.ErrnoException | null)?.code === 'ENOENT') fail(new Error('ast-grep is not installed: brew install ast-grep, or npm install -g @ast-grep/cli'))
        else if (error && !stdout) fail(new Error(stderr.trim() || error.message))
        else done(stdout)
      }),
    )
    const files = new Map<string, Promise<string[]>>()
    const lines = (file: string) => {
      if (!files.has(file)) files.set(file, readFile(resolve(ctx.cwd, file), 'utf8').then(text => text.split('\n')))
      return files.get(file)!
    }
    const found = await Promise.all(
      out.split('\n').filter(Boolean).map(async line => {
        const match = JSON.parse(line) as Match
        const all = await lines(match.file)
        let start = match.range.start.line
        while (start > 0 && ABOVE.test(all[start - 1])) start--
        const end = match.range.end.line
        const head = match.text.split('\n')[0]
        const name = params.names.find(n => new RegExp('\\b' + escape(n) + '\\b').test(head)) ?? ''
        return { name, file: match.file, start: start + 1, end: end + 1, text: all.slice(start, end + 1).join('\n') }
      }),
    )
    found.sort((a, b) => a.file.localeCompare(b.file) || a.start - b.start)
    const missing = params.names.filter(n => !found.some(d => d.name === n))
    const listed = found.map(d => d.file + ':' + d.start + '-' + d.end + '\n' + d.text).join('\n\n')
    const text = (listed || 'no definition found') + (missing.length ? '\n\nno definition: ' + missing.join(', ') : '')
    return { content: [{ type: 'text', text }], structuredContent: { definitions: found, missing }, details: {} }
  },
})

export default function (pi: ExtensionAPI) {
  pi.registerTool(definitions)
}
