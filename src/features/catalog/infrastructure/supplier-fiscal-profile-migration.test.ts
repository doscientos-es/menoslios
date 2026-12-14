import { readFileSync } from 'node:fs'

import { PGlite } from '@electric-sql/pglite'
import { expect, it } from 'vitest'

it('preserves existing suppliers and enforces fiscal field lengths in Postgres', async () => {
  const migration = new URL(
    '../../../../supabase/migrations/20261214122842_supplier_fiscal_profile.sql',
    import.meta.url,
  )

  const db = new PGlite()
  try {
    await db.exec(`
      create table public.suppliers (id int primary key, name text not null);
      insert into public.suppliers (id, name) values (1, 'Ferretería');
    `)
    await db.exec(readFileSync(migration, 'utf8'))
    expect((await db.query('select name, legal_name, tax_id from public.suppliers')).rows).toEqual([
      { name: 'Ferretería', legal_name: '', tax_id: '' },
    ])

    await db.exec(
      "update public.suppliers set legal_name = 'Ferretería SL', tax_id = 'ESB12345678', fiscal_postcode = '08001' where id = 1",
    )
    expect(
      (await db.query('select legal_name, tax_id, fiscal_postcode from public.suppliers')).rows,
    ).toEqual([{ legal_name: 'Ferretería SL', tax_id: 'ESB12345678', fiscal_postcode: '08001' }])
    await expect(
      db.exec("update public.suppliers set tax_id = repeat('X', 33)"),
    ).rejects.toMatchObject({
      code: '23514',
    })
  } finally {
    await db.close()
  }
})
