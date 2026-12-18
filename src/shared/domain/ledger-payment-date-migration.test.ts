import { readFile } from 'node:fs/promises'

import { PGlite } from '@electric-sql/pglite'
import { expect, it } from 'vitest'

it('records manual expense payments without changing document dates or backfilling history', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      create table public.ledger_entries (id int primary key, kind text not null, entry_date date not null);
      insert into public.ledger_entries values (1, 'expense', '2026-11-25'), (2, 'income', '2026-11-26');
    `)
    await db.exec(
      await readFile(
        new URL(
          '../../../supabase/migrations/20261214110531_ledger_manual_expense_paid_on.sql',
          import.meta.url,
        ),
        'utf8',
      ),
    )
    const lookup = async (id: number) =>
      (
        await db.query(
          'select entry_date::text, paid_on::text from public.ledger_entries where id = $1',
          [id],
        )
      ).rows[0]
    expect(await lookup(1)).toEqual({ entry_date: '2026-11-25', paid_on: null })
    expect(await lookup(2)).toEqual({ entry_date: '2026-11-26', paid_on: null })
    await db.exec("update public.ledger_entries set paid_on = '2099-12-01' where id = 1")
    expect(await lookup(1)).toEqual({ entry_date: '2026-11-25', paid_on: '2099-12-01' })
    await expect(
      db.exec("update public.ledger_entries set paid_on = '2099-12-01' where id = 2"),
    ).rejects.toMatchObject({ code: '23514' })
    await expect(
      db.exec("update public.ledger_entries set paid_on = 'infinity' where id = 1"),
    ).rejects.toMatchObject({ code: '23514' })
    await db.exec('update public.ledger_entries set paid_on = null where id = 1')
    expect(await lookup(1)).toEqual({ entry_date: '2026-11-25', paid_on: null })
  } finally {
    await db.close()
  }
}, 30_000)
