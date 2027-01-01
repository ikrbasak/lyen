import { parseSync } from 'oxc-parser';
import type { Comment, Node, Statement, TSSignature, TSType } from 'oxc-parser';

/** What a comment says about something. */
export type Doc = {
  readonly text: string;
  readonly params: ReadonlyMap<string, string>;
  readonly returns: string;
  readonly examples: readonly string[];
};

/** A property or a method of a type. */
export type Member = {
  readonly name: string;
  readonly type: string;
  readonly optional: boolean;
  readonly doc: Doc;
};

type Kind = 'function' | 'class' | 'type' | 'const';

/** Something that a package exports, or that its exports use. */
export type Item = {
  readonly name: string;
  readonly kind: Kind;
  readonly doc: Doc;
  /** The declaration, without the comment before it. */
  readonly code: string;
  readonly params: readonly { readonly name: string; readonly type: TSType | undefined }[];
  readonly returns: TSType | undefined;
  readonly type: TSType | undefined;
};

/** All that a file with types declares. */
export type Declared = {
  readonly items: ReadonlyMap<string, readonly Item[]>;
  /** The names that the package exports. */
  readonly exported: ReadonlySet<string>;
  /** The members of an object type, also of one with a name. */
  readonly members: (type: TSType | undefined) => readonly Member[];
  readonly source: (node: Node) => string;
};

const none: Doc = { text: '', params: new Map(), returns: '', examples: [] };

function plain(comment: string): string {
  return comment.replaceAll(/^[ \t]*\*? ?/gmu, '').trim();
}

/**
 * Reads a TSDoc comment.
 *
 * @param comment - What is between its marks.
 * @returns What it says.
 */
export function read(comment: string): Doc {
  const [text = '', ...tags] = plain(comment).split(/^@(?=(?:param|returns|example)\b)/mu);
  const params = new Map<string, string>();
  const examples: string[] = [];
  let returns = '';
  for (const tag of tags) {
    const { kind, rest = '' } = /^(?<kind>\w+)\s*(?<rest>[\s\S]*)$/u.exec(tag)?.groups ?? {};
    if (kind === 'param') {
      const { name = '', about = '' } =
        /^(?<name>\S+)\s+-\s+(?<about>[\s\S]*)$/u.exec(rest)?.groups ?? {};
      params.set(name, about.trim());
    } else if (kind === 'returns') {
      returns = rest.trim();
    } else {
      examples.push(rest.trim());
    }
  }
  return { text: text.trim(), params, returns, examples };
}

function finder(text: string, comments: readonly Comment[]): (start: number) => Doc {
  const ends = comments.filter(({ type, value }) => type === 'Block' && value.startsWith('*'));
  return (start) => {
    const found = ends.findLast(({ end }) => end <= start);
    return found && text.slice(found.end, start).trim() === '' ? read(found.value) : none;
  };
}

type Find = (start: number) => Doc;

function itemsof(from: Statement, doc: Doc, source: Declared['source']): readonly Item[] {
  const node = from.type === 'ExportNamedDeclaration' ? from.declaration : from;
  const base = { doc, code: source(from), params: [], returns: undefined, type: undefined };
  if (node?.type === 'TSTypeAliasDeclaration') {
    return [{ ...base, name: node.id.name, kind: 'type', type: node.typeAnnotation }];
  }
  if (node?.type === 'ClassDeclaration') {
    return [{ ...base, name: node.id?.name ?? '', kind: 'class' }];
  }
  if (node?.type === 'TSDeclareFunction') {
    const params = node.params.map((param) => ({
      name: 'name' in param ? param.name : 'input',
      type: 'typeAnnotation' in param ? param.typeAnnotation?.typeAnnotation : undefined,
    }));
    const returns = node.returnType?.typeAnnotation;
    return [{ ...base, name: node.id?.name ?? '', kind: 'function', params, returns }];
  }
  if (node?.type === 'VariableDeclaration') {
    return node.declarations.flatMap(({ id }) =>
      id.type === 'Identifier' ? [{ ...base, name: id.name, kind: 'const' as const }] : [],
    );
  }
  return [];
}

function memberof(node: TSSignature, find: Find, source: Declared['source']): readonly Member[] {
  const doc = find(node.start);
  if (node.type === 'TSPropertySignature' && node.key.type === 'Identifier') {
    const type = node.typeAnnotation ? source(node.typeAnnotation.typeAnnotation) : 'unknown';
    return [{ name: node.key.name, type, optional: node.optional, doc }];
  }
  if (node.type === 'TSMethodSignature' && node.key.type === 'Identifier') {
    const type = source(node)
      .slice(node.key.end - node.start)
      .replace(/;$/u, '');
    return [
      { name: `${node.key.name}()`, type: `${node.key.name}${type}`, optional: node.optional, doc },
    ];
  }
  return [];
}

// The bundler renames a type when another one has its name, and exports it as what it was.
function renamed(text: string): string {
  const pairs = text.matchAll(/(?<local>[\w$]+) as (?<name>\w+)(?=[,\s}])/gu);
  const last = text.lastIndexOf('export {');
  const names = new Map(
    [...pairs]
      .filter(({ index }) => index > last)
      .map(({ groups }) => [groups?.local ?? '', groups?.name ?? '']),
  );
  return (
    text
      .slice(0, last)
      // A comment is matched as a whole, since a word in it is not a name.
      .replaceAll(/\/\*[\s\S]*?\*\/|[\w$]+/gu, (word) => names.get(word) ?? word) +
    text.slice(last).replaceAll(/[\w$]+ as /gu, '')
  );
}

/**
 * Reads what a file with types declares.
 *
 * @param file - The text of an `index.d.mts`.
 * @returns Its functions, classes and types, with their comments.
 */
export function declared(file: string): Declared {
  const text = renamed(file);
  const { program, comments } = parseSync('index.d.ts', text);
  const find = finder(text, comments);
  const items = new Map<string, readonly Item[]>();
  const exported = new Set<string>();

  function source(node: Node): string {
    return text.slice(node.start, node.end);
  }
  for (const node of program.body) {
    for (const item of itemsof(node, find(node.start), source)) {
      // A function can have several signatures.
      items.set(item.name, [...(items.get(item.name) ?? []), item]);
      if (node.type === 'ExportNamedDeclaration') {
        exported.add(item.name);
      }
    }
    for (const one of node.type === 'ExportNamedDeclaration' ? node.specifiers : []) {
      if (one.local.type === 'Identifier') {
        exported.add(one.local.name);
      }
    }
  }
  function members(type: TSType | undefined, seen: readonly string[] = []): readonly Member[] {
    if (type?.type === 'TSTypeLiteral') {
      return type.members.flatMap((member) => memberof(member, find, source));
    }
    if (type?.type === 'TSIntersectionType') {
      return type.types.flatMap((one) => members(one, seen));
    }
    if (type?.type === 'TSParenthesizedType') {
      return members(type.typeAnnotation, seen);
    }
    if (type?.type === 'TSTypeReference' && type.typeName.type === 'Identifier') {
      const { name } = type.typeName;
      const [item] = items.get(name) ?? [];
      return seen.includes(name) ? [] : members(item?.type, [...seen, name]);
    }
    return [];
  }
  return { items, exported, members, source };
}
