import type { Store } from '@lyen/core';
import { describe, expectTypeOf, test } from 'vitest';
import { createKnowledge } from '#src/index';
import type { Entry, Found, Knowledge, KnowledgeBase, Search, Written } from '#src/index';

declare const store: Store;
declare const search: Search;
declare const team: Knowledge;
declare const maybe: string | undefined;

const about = { id: 'a', name: 'a', description: 'a', store, search };

describe('knowledge types', () => {
  test('a scope has every name, and no other', () => {
    const base = createKnowledge({ ...about, scope: ['team', 'customer'] });

    expectTypeOf(base).toEqualTypeOf<KnowledgeBase<'team' | 'customer'>>();
    expectTypeOf(base.within({ team: 'a', customer: 'b' })).toEqualTypeOf<Knowledge>();
    // @ts-expect-error the customer was forgotten
    expectTypeOf(base.within({ team: 'a' })).not.toBeAny();
    // @ts-expect-error there is no such part of the scope
    expectTypeOf(base.within({ team: 'a', customer: 'b', user: 'c' })).not.toBeAny();
    // @ts-expect-error the team may be missing
    expectTypeOf(base.within({ team: maybe, customer: 'b' })).not.toBeAny();
  });

  test('without a scope, nothing is asked for', () => {
    expectTypeOf(createKnowledge({ ...about, scope: [] }).within({})).toEqualTypeOf<Knowledge>();
    // @ts-expect-error whether everyone shares it must be said
    expectTypeOf(createKnowledge(about)).not.toBeAny();
  });

  test('entries can only be read and written within a scope', () => {
    const base = createKnowledge({ ...about, scope: ['team'] });

    // @ts-expect-error no scope was chosen
    expectTypeOf(base.find).not.toBeAny();
    expectTypeOf(team.find('a')).resolves.toEqualTypeOf<readonly Found[]>();
    expectTypeOf(team.get('a')).resolves.toEqualTypeOf<Entry | undefined>();
    expectTypeOf(team.add({ title: 'a', text: 'a' })).resolves.toEqualTypeOf<Written>();
    // @ts-expect-error `find` always stays in its scope
    expectTypeOf(team.find('a', { where: { team: 'b' } })).not.toBeAny();
  });

  test('a change names the version it was made for', () => {
    expectTypeOf(team.change('a', { version: 1, text: 'b' })).resolves.toEqualTypeOf<Written>();
    // @ts-expect-error someone else may have changed it
    expectTypeOf(team.change('a', { text: 'b' })).not.toBeAny();
    // @ts-expect-error someone else may have changed it
    expectTypeOf(team.delete('a')).not.toBeAny();
  });
});
