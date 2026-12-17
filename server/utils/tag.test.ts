import { readdir, readFile } from 'node:fs/promises'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { preparePhotoTagStatements, processPhotoTags, rollbackPhotoUpload, snapshotPhotoTagUpload } from './tag'

const context = await vi.hoisted(async () => {
  const { Miniflare } = await import('miniflare')
  const { drizzle } = await import('drizzle-orm/d1')
  const schema = await import('../db/schema')
  const miniflare = new Miniflare({
    workers: [
      {
        config: {
          name: 'tag-test',
          compatibilityDate: '2025-01-01',
          manifest: {
            mainModule: 'index.js',
            modulesRoot: '/',
            modules: {
              'index.js': {
                type: 'esm',
                contents: 'export default { fetch() { return new Response("ok") } }',
              },
            },
          },
          env: {
            DB: { type: 'd1' },
          },
        },
      },
    ],
    telemetry: { enabled: false },
  })
  const d1 = await miniflare.getD1Database('DB', 'tag-test')
  return {
    d1,
    db: drizzle(d1, { schema }),
    miniflare,
    schema,
  }
})

vi.mock('@nuxthub/db', () => ({
  db: context.db,
  schema: context.schema,
}))

beforeAll(async () => {
  const migrationsDirectory = new URL('../db/migrations/sqlite/', import.meta.url)
  const migrationFiles = (await readdir(migrationsDirectory))
    .filter(file => file.endsWith('.sql'))
    .sort()

  for (const file of migrationFiles) {
    const migration = await readFile(new URL(file, migrationsDirectory), 'utf8')
    for (const statement of migration.split('--> statement-breakpoint')) {
      if (statement.trim())
        await context.d1.prepare(statement).run()
    }
  }
})

beforeEach(async () => {
  await context.d1.batch([
    context.d1.prepare('delete from photo_tags'),
    context.d1.prepare('delete from tags'),
    context.d1.prepare('delete from photos'),
    context.d1.prepare('insert into photos (id, file_name) values (?, ?)').bind('photo1', 'photo.jpg'),
  ])
})

afterAll(async () => {
  await context.miniflare.dispose()
})

async function tagRows() {
  return context.db.select({
    name: context.schema.tag.name,
    photoCount: context.schema.tag.photoCount,
  }).from(context.schema.tag).orderBy(context.schema.tag.name)
}

async function relationRows(photoId = 'photo1') {
  return context.db.select({ tagId: context.schema.photoTag.tagId })
    .from(context.schema.photoTag)
    .where(eq(context.schema.photoTag.photoId, photoId))
}

async function updatePhotoAndTags(photoId: string, tags: string, fileName: string) {
  const tagStatements = await preparePhotoTagStatements(photoId, tags)
  const updateStatement = context.db.update(context.schema.photo)
    .set({ fileName })
    .where(eq(context.schema.photo.id, photoId))
    .returning()
  const statements = [updateStatement, ...tagStatements]
  const results = await context.db.batch(
    statements as unknown as Parameters<typeof context.db.batch>[0],
  )
  return results[0]
}

describe('processPhotoTags with D1', () => {
  it('creates tags and returns the photo update in one batch', async () => {
    const updated = await updatePhotoAndTags('photo1', 'Sunset, #Night', 'updated.jpg')

    expect(updated).toMatchObject([
      { id: 'photo1', fileName: 'updated.jpg' },
    ])
    expect(await tagRows()).toEqual([
      { name: 'night', photoCount: 1 },
      { name: 'sunset', photoCount: 1 },
    ])
    expect(await relationRows()).toHaveLength(2)
  })

  it('replaces relations and drops tags left empty', async () => {
    await processPhotoTags('photo1', 'sunset,night')
    await processPhotoTags('photo1', 'sunset')

    expect(await tagRows()).toEqual([
      { name: 'sunset', photoCount: 1 },
    ])
    expect(await relationRows()).toHaveLength(1)
  })

  it('clears relations and drops tags left empty', async () => {
    await processPhotoTags('photo1', 'sunset,night')
    await processPhotoTags('photo1', '')

    expect(await tagRows()).toEqual([])
    expect(await relationRows()).toEqual([])
  })

  it('rolls back only tag state created by an upload', async () => {
    await context.d1.batch([
      context.d1.prepare('insert into photos (id, file_name) values (?, ?)').bind('other1', 'other.jpg'),
      context.d1.prepare('insert into tags (id, name, photo_count) values (?, ?, ?), (?, ?, ?)')
        .bind('shared-id', 'shared', 1, 'empty-id', 'empty', 0),
      context.d1.prepare('insert into photo_tags (photo_id, tag_id) values (?, ?)')
        .bind('other1', 'shared-id'),
    ])
    const snapshot = await snapshotPhotoTagUpload('shared,empty,new')
    await processPhotoTags('photo1', 'shared,empty,new')

    expect(await tagRows()).toEqual([
      { name: 'empty', photoCount: 1 },
      { name: 'new', photoCount: 1 },
      { name: 'shared', photoCount: 2 },
    ])

    await rollbackPhotoUpload('photo1', snapshot)

    expect(await context.db.select({ id: context.schema.photo.id })
      .from(context.schema.photo)
      .where(eq(context.schema.photo.id, 'photo1'))).toEqual([])
    expect(await relationRows()).toEqual([])
    expect(await relationRows('other1')).toEqual([
      { tagId: 'shared-id' },
    ])
    expect(await tagRows()).toEqual([
      { name: 'empty', photoCount: 0 },
      { name: 'shared', photoCount: 1 },
    ])
  })

  it('makes a missing-photo update and its tag batch a no-op', async () => {
    const updated = await updatePhotoAndTags('missing', 'ghost', 'missing.jpg')

    expect(updated).toEqual([])
    expect(await tagRows()).toEqual([])
    expect(await relationRows('missing')).toEqual([])
  })
})
