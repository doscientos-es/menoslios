import { readFileSync } from 'node:fs'

import { PGlite } from '@electric-sql/pglite'
import { expect, it } from 'vitest'

import { projectProgressPercent } from '../domain/project-progress'

const original = readFileSync(
  'supabase/migrations/20261209111544_project_progress_reports.sql',
  'utf8',
)
const fix = readFileSync(
  'supabase/migrations/20261209160354_fix_project_work_report_confirmation.sql',
  'utf8',
)
const id = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`
const [tenant, estimate, line, actor] = [id(1), id(2), id(3), id(4)]

it('confirms an existing draft, advances its parts and keeps confirmed reports immutable', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create type public.app_role as enum ('owner', 'admin', 'editor');
      create schema auth;
      create function auth.uid() returns uuid language sql as $$ select '${actor}'::uuid $$;
      create function public.has_role(uuid, public.app_role[]) returns boolean language sql as $$ select true $$;
      create function public.can_access_assigned_visit(uuid, uuid) returns boolean language sql as $$ select false $$;
      create function public.tenant_can_write(uuid) returns boolean language sql as $$ select true $$;
      create table public.estimates (id uuid, tenant_id uuid, client_id uuid, status text, primary key (id, tenant_id));
      create table public.work_orders (id uuid, tenant_id uuid, origin_estimate_id uuid, primary key (id, tenant_id));
      create table public.service_visits (id uuid, tenant_id uuid, client_id uuid, work_order_id uuid, primary key (id, tenant_id));
      create table public.estimate_lines (
        id uuid, tenant_id uuid, estimate_id uuid, position integer, description text,
        kind text, unit text, quantity numeric, primary key (id, tenant_id, estimate_id)
      );
      insert into public.estimates values ('${estimate}', '${tenant}', null, 'accepted');
      insert into public.estimate_lines values ('${line}', '${tenant}', '${estimate}', 1, 'Montaje', 'labor', 'h', 1);
    `)
    // The opening read view needs unrelated planning tables. Load the reports, view and RPC as written.
    await db.exec(original.slice(original.indexOf('create table public.project_work_reports (')))
    async function save(
      status: 'draft' | 'confirmed',
      operation: number,
      reportId: string | null,
      revision: number,
      percent: number,
    ) {
      const { rows } = await db.query<{
        report: { id: string; status: string; revision: number; progressSequence: number | null }
      }>(
        `select public.save_project_work_report(
          $1, $2, $3, null, null, '2026-12-09', $4, 0, $5, $6, 2, '', 'Montaje', '', '', $7
        ) as report`,
        [
          tenant,
          estimate,
          reportId,
          revision,
          status,
          JSON.stringify([{ lineId: line, progressPercent: percent }]),
          id(operation),
        ],
      )
      const saved = rows[0]?.report
      if (!saved) throw new Error('El parte no devolvió un resultado.')
      return saved
    }

    const before = await save('confirmed', 10, null, 0, 25)
    expect(before.status).toBe('draft')
    expect((await db.query('select * from public.project_progress_summary')).rows).toEqual([])

    await db.exec(fix)
    const draft = await save('draft', 11, before.id, before.revision, 40)
    expect(draft).toMatchObject({ status: 'draft', revision: before.revision + 1 })
    expect((await db.query('select * from public.project_progress_summary')).rows).toEqual([])

    const confirmed = await save('confirmed', 12, draft.id, draft.revision, 60)
    expect(confirmed).toMatchObject({ id: draft.id, status: 'confirmed', progressSequence: 1 })
    const { rows } = await db.query<{
      lines: { estimate_line_id: string; progress_percent: number }[]
    }>(
      'select lines from public.project_progress_summary where tenant_id = $1 and estimate_id = $2',
      [tenant, estimate],
    )
    expect(rows[0]?.lines).toEqual([{ estimate_line_id: line, progress_percent: 60 }])
    const estimateLine = {
      id: line,
      catalogItemId: null,
      description: 'Montaje',
      kind: 'labor' as const,
      unit: 'h',
      quantity: 1,
      unitPriceCents: 5000,
      discountPercent: 0,
    }
    expect(
      projectProgressPercent(
        [estimateLine],
        (rows[0]?.lines ?? []).map((item) => ({
          estimateLineId: item.estimate_line_id,
          progressPercent: item.progress_percent,
        })),
      ),
    ).toBe(60)
    await expect(
      db.query('update public.project_work_reports set hours = 10 where id = $1', [confirmed.id]),
    ).rejects.toThrow('Los partes confirmados son inmutables')
    await expect(
      db.query('delete from public.project_work_reports where id = $1', [confirmed.id]),
    ).rejects.toThrow('Los partes confirmados son inmutables')
  } finally {
    await db.close()
  }
})
