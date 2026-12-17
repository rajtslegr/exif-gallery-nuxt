import type { SQL } from 'drizzle-orm'
import { db, schema } from '@nuxthub/db'
import { and, eq, inArray, or, sql } from 'drizzle-orm'
import { unionAll } from 'drizzle-orm/sqlite-core'
import { parseTagNames } from './tag-names'
import { createCuid } from './utils'

type BatchStatement = Parameters<typeof db.batch>[0][number]

function photoExists(photoId: string) {
  return sql`exists (select 1 from ${schema.photo} where ${schema.photo.id} = ${photoId})`
}

function recountTagsWhere(where: SQL | undefined) {
  // Recompute instead of incrementing/decrementing so the counter self-heals
  return db.update(schema.tag)
    .set({
      photoCount: sql`(select count(*) from ${schema.photoTag} where ${schema.photoTag.tagId} = ${schema.tag.id})`,
    })
    .where(where)
}

function dropEmptyTagsWhere(where: SQL | undefined) {
  return db.delete(schema.tag)
    .where(where)
}

export function recountTagsStatement(tagIds: string[]) {
  return recountTagsWhere(inArray(schema.tag.id, tagIds))
}

export function dropEmptyTagsStatement(tagIds: string[]) {
  return dropEmptyTagsWhere(and(inArray(schema.tag.id, tagIds), eq(schema.tag.photoCount, 0)))
}

export interface PhotoTagUploadSnapshot {
  existingTagIds: string[]
  tagNames: string[]
}

export async function snapshotPhotoTagUpload(tags: string | null | undefined): Promise<PhotoTagUploadSnapshot> {
  const tagNames = tags === null || tags === undefined
    ? []
    : parseTagNames(tags)
  if (!tagNames.length)
    return { existingTagIds: [], tagNames }

  const existingTags = await db.query.tag.findMany({
    where: inArray(schema.tag.name, tagNames),
  })
  return {
    existingTagIds: existingTags.map(tag => tag.id),
    tagNames,
  }
}

export async function rollbackPhotoUpload(photoId: string, snapshot: PhotoTagUploadSnapshot | undefined) {
  const currentPhotoTags = await db.query.photoTag.findMany({
    where: eq(schema.photoTag.photoId, photoId),
  })
  const requestedTags = snapshot?.tagNames.length
    ? await db.query.tag.findMany({
        where: inArray(schema.tag.name, snapshot.tagNames),
      })
    : []
  const affectedTagIds = [
    ...new Set([
      ...currentPhotoTags.map(photoTag => photoTag.tagId),
      ...requestedTags.map(tag => tag.id),
    ]),
  ]
  const existingTagIds = new Set(snapshot?.existingTagIds ?? [])
  const createdTagIds = requestedTags
    .filter(tag => !existingTagIds.has(tag.id))
    .map(tag => tag.id)

  // Scope relation deletion to this photo. Recount every affected tag, but only
  // drop tags that did not exist before this upload and are now genuinely empty.
  const statements: BatchStatement[] = [
    db.delete(schema.photoTag).where(eq(schema.photoTag.photoId, photoId)),
    db.delete(schema.photo).where(eq(schema.photo.id, photoId)),
  ]
  if (affectedTagIds.length)
    statements.push(recountTagsStatement(affectedTagIds))
  if (createdTagIds.length)
    statements.push(dropEmptyTagsStatement(createdTagIds))

  await db.batch(statements as unknown as Parameters<typeof db.batch>[0])
}

function insertTagsStatement(photoId: string, tagNames: string[]) {
  // Drizzle 0.45.4 requires insert/select fields to match every table column.
  // Explicit defaults keep this in one statement; the query builder also gives
  // D1 the prepared statement its batch implementation requires.
  return db.insert(schema.tag).select((qb) => {
    const selects = tagNames.map((name) => {
      const id = createCuid(8)
      return qb.select({
        id: sql<string>`${id}`.as('id'),
        name: sql<string>`${name}`.as('name'),
        photoCount: sql<number>`0`.as('photoCount'),
        createdAt: sql<number>`(unixepoch())`.as('createdAt'),
      }).from(schema.photo).where(eq(schema.photo.id, photoId))
    })
    const first = selects[0]!
    if (selects.length === 1)
      return first
    return unionAll(first, selects[1]!, ...selects.slice(2))
  }).onConflictDoNothing()
}

function insertPhotoTagsStatement(photoId: string, tagNames: string[]) {
  // Select IDs by name after the tag inserts. This also picks up the winner of
  // a concurrent insert instead of assuming our generated ID won the race.
  return db.insert(schema.photoTag).select(qb => qb.select({
    photoId: schema.photo.id,
    tagId: schema.tag.id,
    createdAt: sql<number>`(unixepoch())`.as('createdAt'),
  }).from(schema.photo).crossJoin(schema.tag).where(and(
    eq(schema.photo.id, photoId),
    inArray(schema.tag.name, tagNames),
  ))).onConflictDoNothing()
}

export async function preparePhotoTagStatements(photoId: string, tags: string | null | undefined) {
  // undefined/null means "leave the tags alone", an empty string clears them
  if (tags === undefined || tags === null)
    return []

  const tagNames = parseTagNames(tags)
  const currentPhotoTags = await db.query.photoTag.findMany({
    where: eq(schema.photoTag.photoId, photoId),
  })
  const currentTagIds = currentPhotoTags.map(photoTag => photoTag.tagId)

  if (!currentTagIds.length && !tagNames.length)
    return []

  const exists = photoExists(photoId)
  const statements: BatchStatement[] = []
  if (tagNames.length)
    statements.push(insertTagsStatement(photoId, tagNames))

  statements.push(
    db.delete(schema.photoTag).where(and(
      eq(schema.photoTag.photoId, photoId),
      exists,
    )),
  )

  if (tagNames.length)
    statements.push(insertPhotoTagsStatement(photoId, tagNames))

  // Include both the old relations and the requested names. The existence
  // predicate makes every write a no-op if the photo update affected no row.
  const affectedTags = or(
    currentTagIds.length
      ? inArray(schema.tag.id, currentTagIds)
      : undefined,
    tagNames.length
      ? inArray(schema.tag.name, tagNames)
      : undefined,
  )
  if (!affectedTags)
    return []

  // Tags left without any photo are dropped so they stop showing up as filters
  statements.push(
    recountTagsWhere(and(affectedTags, exists)),
    dropEmptyTagsWhere(and(affectedTags, eq(schema.tag.photoCount, 0), exists)),
  )

  return statements
}

export async function processPhotoTags(photoId: string, tags: string | null | undefined) {
  const statements = await preparePhotoTagStatements(photoId, tags)
  if (!statements.length)
    return

  // D1 runs a batch as one transactional round trip, so tag creation, relations
  // and counters move together.
  await db.batch(statements as unknown as Parameters<typeof db.batch>[0])
}
