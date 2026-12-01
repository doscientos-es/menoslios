import { readFileSync } from 'node:fs'

import { PGlite } from '@electric-sql/pglite'
import { describe, expect, it } from 'vitest'

import { catalogFromRow, catalogToRow } from '@/shared/store/supabase-mappers'

import { catalogImportSchema } from './catalog-import'

describe('optional catalog sale prices', () => {
  it('imports blank and zero prices distinctly and rejects invalid text', () => {
    const common = { Nombre: 'Material' }
    expect(catalogImportSchema.parse(common)).toMatchObject({
      ok: true,
      value: { unitPriceCents: null },
    })
    expect(catalogImportSchema.parse({ ...common, Precio: '0,00' })).toMatchObject({
      ok: true,
      value: { unitPriceCents: 0 },
    })
    expect(catalogImportSchema.parse({ ...common, Precio: '12,5,0' }).ok).toBe(false)
    expect(catalogImportSchema.parse({ ...common, Precio: '-4' }).ok).toBe(false)
  })

  it('round-trips an absent price through the data mapper without treating it as zero', () => {
    const unknown = catalogFromRow({ id: 'id-1', unit_price_cents: null })
    const free = catalogFromRow({ id: 'id-2', unit_price_cents: 0 })
    expect(unknown.unitPriceCents).toBeNull()
    expect(catalogToRow(unknown).unit_price_cents).toBeNull()
    expect(free.unitPriceCents).toBe(0)
  })

  it('permits a null catalog price but keeps existing zeroes and estimate rules', async () => {
    const db = new PGlite()
    try {
      await db.exec(`
        create table public.catalog_items (id int primary key, unit_price_cents bigint not null default 0 check (unit_price_cents >= 0));
        create table public.estimate_lines (id int primary key, unit_price_cents bigint not null default 0);
        insert into public.catalog_items values (1, 0), (2, 100);
      `)
      const migration = new URL(
        '../../../../supabase/migrations/20261201085047_catalog_optional_unit_price.sql',
        import.meta.url,
      )
      await db.exec(readFileSync(migration, 'utf8'))
      await db.exec('insert into public.catalog_items (id) values (3);')
      expect(
        (await db.query('select unit_price_cents from public.catalog_items order by id;')).rows,
      ).toEqual([{ unit_price_cents: 0 }, { unit_price_cents: 100 }, { unit_price_cents: null }])
      await expect(db.exec('insert into public.catalog_items values (4, -1)')).rejects.toThrow()
      await expect(db.exec('insert into public.estimate_lines values (1, null)')).rejects.toThrow()
    } finally {
      await db.close()
    }
  })
})
