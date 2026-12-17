import { readdir, readFile } from 'node:fs/promises'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const realDbContext = await vi.hoisted(async () => {
  const { Miniflare } = await import('miniflare')
  const { drizzle } = await import('drizzle-orm/d1')
  const schema = await import('../../db/schema')
  const miniflare = new Miniflare({
    workers: [
      {
        config: {
          name: 'upload-test',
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
  const d1 = await miniflare.getD1Database('DB', 'upload-test')
  return {
    d1,
    db: drizzle(d1, { schema }),
    miniflare,
    schema,
  }
})

const mocks = vi.hoisted(() => {
  const returning = vi.fn()
  const values = vi.fn()
  const insert = vi.fn()
  return {
    blobPut: vi.fn(),
    blobDelete: vi.fn(),
    returning,
    values,
    insert,
    purgeGalleryCache: vi.fn(),
    readFormData: vi.fn(),
    requireUserSession: vi.fn(),
    processPhotoTags: vi.fn(),
    rollbackPhotoUpload: vi.fn(),
    snapshotPhotoTagUpload: vi.fn(),
  }
})

vi.mock('@nuxthub/blob', () => ({
  blob: {
    put: mocks.blobPut,
    delete: mocks.blobDelete,
  },
}))
function databaseMock() {
  return {
    db: {
      insert: mocks.insert,
    },
  }
}

function tagMock() {
  return {
    processPhotoTags: mocks.processPhotoTags,
    rollbackPhotoUpload: mocks.rollbackPhotoUpload,
    snapshotPhotoTagUpload: mocks.snapshotPhotoTagUpload,
  }
}

vi.mock('@nuxthub/db', databaseMock)
vi.mock('../../utils/cache', () => ({ purgeGalleryCache: mocks.purgeGalleryCache }))
vi.mock('../../utils/tag', tagMock)

interface CreateErrorOptions {
  statusCode: number
  message: string
  data?: unknown
}

type UploadHandler = (event: unknown) => Promise<{
  success: boolean
  uploaded: unknown[]
}>

let uploadHandler: UploadHandler

beforeAll(async () => {
  const migrationsDirectory = new URL('../../db/migrations/sqlite/', import.meta.url)
  const migrationFiles = (await readdir(migrationsDirectory))
    .filter(file => file.endsWith('.sql'))
    .sort()

  for (const file of migrationFiles) {
    const migration = await readFile(new URL(file, migrationsDirectory), 'utf8')
    for (const statement of migration.split('--> statement-breakpoint')) {
      if (statement.trim())
        await realDbContext.d1.prepare(statement).run()
    }
  }
})

beforeEach(async () => {
  vi.resetModules()
  Object.values(mocks).forEach(mock => mock.mockReset())
  mocks.values.mockReturnValue({ returning: mocks.returning })
  mocks.insert.mockReturnValue({ values: mocks.values })
  mocks.returning.mockResolvedValue([
    { id: 'photo-id' },
  ])
  mocks.blobPut.mockResolvedValue(undefined)
  mocks.blobDelete.mockResolvedValue(undefined)
  mocks.purgeGalleryCache.mockResolvedValue(true)
  mocks.requireUserSession.mockResolvedValue(undefined)
  mocks.processPhotoTags.mockResolvedValue(undefined)
  mocks.rollbackPhotoUpload.mockResolvedValue(undefined)
  mocks.snapshotPhotoTagUpload.mockResolvedValue({ existingTagIds: [], tagNames: [] })

  vi.stubGlobal('eventHandler', (handler: unknown) => handler)
  vi.stubGlobal('requireUserSession', mocks.requireUserSession)
  vi.stubGlobal('readFormData', mocks.readFormData)
  vi.stubGlobal('createCuid', () => 'test-upload')
  vi.stubGlobal('schema', {
    photo: { id: 'photo-id-column' },
  })
  vi.stubGlobal('createError', (options: CreateErrorOptions) => {
    return Object.assign(new Error(options.message), options)
  })
  vi.spyOn(console, 'error').mockImplementation(() => undefined)

  uploadHandler = (await import('./upload.post')).default as unknown as UploadHandler
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

afterAll(async () => {
  await realDbContext.miniflare.dispose()
})

function jpegFile(name = 'photo.jpg', type = 'image/jpeg') {
  return new File([
    new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0]),
  ], name, { type })
}

async function readRealDbState() {
  const photos = await realDbContext.db.select({
    id: realDbContext.schema.photo.id,
    fileName: realDbContext.schema.photo.fileName,
  }).from(realDbContext.schema.photo)
  const relations = await realDbContext.db.select({
    photoId: realDbContext.schema.photoTag.photoId,
    tagId: realDbContext.schema.photoTag.tagId,
  }).from(realDbContext.schema.photoTag)
  const tags = await realDbContext.db.select({
    name: realDbContext.schema.tag.name,
    photoCount: realDbContext.schema.tag.photoCount,
  }).from(realDbContext.schema.tag).orderBy(realDbContext.schema.tag.name)
  return { photos, relations, tags }
}

describe('photo upload atomicity', () => {
  it('deletes successful blobs and does not insert when any requested variant fails', async () => {
    const formData = new FormData()
    formData.append('jpeg', jpegFile())
    formData.append('thumbnail', jpegFile('photo_thumb.jpg'))
    mocks.readFormData.mockResolvedValue(formData)
    mocks.blobPut.mockImplementation((pathname: string) => {
      return pathname.includes('thumbnail')
        ? Promise.reject(new Error('R2 unavailable'))
        : Promise.resolve()
    })

    await expect(uploadHandler({})).rejects.toMatchObject({
      statusCode: 500,
      message: expect.stringContaining('thumbnail'),
    })
    expect(mocks.blobDelete).toHaveBeenCalledTimes(1)
    expect(mocks.blobDelete).toHaveBeenCalledWith('Image-test-upload-jpeg.jpg')
    expect(mocks.insert).not.toHaveBeenCalled()
  })

  it('deletes a successful thumbnail when another submitted variant fails', async () => {
    const formData = new FormData()
    formData.append('jpeg', jpegFile())
    formData.append('thumbnail', jpegFile('photo_thumb.jpg'))
    mocks.readFormData.mockResolvedValue(formData)
    mocks.blobPut.mockImplementation((pathname: string) => {
      return pathname.includes('-jpeg.')
        ? Promise.reject(new Error('R2 unavailable'))
        : Promise.resolve()
    })

    await expect(uploadHandler({})).rejects.toMatchObject({
      statusCode: 500,
      message: expect.stringContaining('jpeg'),
    })
    expect(mocks.blobDelete).toHaveBeenCalledTimes(1)
    expect(mocks.blobDelete).toHaveBeenCalledWith('Image-test-upload-thumbnail.jpg')
    expect(mocks.insert).not.toHaveBeenCalled()
  })

  it('accepts a thumbnail-only upload and inserts its submitted variant', async () => {
    const formData = new FormData()
    formData.append('thumbnail', jpegFile('photo_thumb.jpg'))
    mocks.readFormData.mockResolvedValue(formData)

    const response = await uploadHandler({})

    expect(response.success).toBe(true)
    expect(mocks.blobPut).toHaveBeenCalledWith('Image-test-upload-thumbnail.jpg', expect.any(File))
    const values = mocks.values.mock.calls[0]?.[0] as Record<string, unknown>
    expect(values).toMatchObject({
      thumbnail: 'Image-test-upload-thumbnail.jpg',
      fileName: 'photo',
    })
    expect(values.jpeg).toBeUndefined()
    expect(mocks.insert).toHaveBeenCalledTimes(1)
    expect(mocks.blobDelete).not.toHaveBeenCalled()
  })

  it('rejects an invalid requested variant instead of uploading the valid subset', async () => {
    const formData = new FormData()
    formData.append('jpeg', jpegFile())
    formData.append('webp', jpegFile('not-webp.jpg'))
    mocks.readFormData.mockResolvedValue(formData)

    await expect(uploadHandler({})).rejects.toMatchObject({ statusCode: 415 })
    expect(mocks.blobPut).not.toHaveBeenCalled()
    expect(mocks.insert).not.toHaveBeenCalled()
  })

  it('rejects non-file variant fields instead of silently ignoring them', async () => {
    const formData = new FormData()
    formData.append('jpeg', jpegFile())
    formData.append('webp', 'loading')
    mocks.readFormData.mockResolvedValue(formData)

    await expect(uploadHandler({})).rejects.toMatchObject({
      statusCode: 400,
      message: expect.stringContaining('webp'),
    })
    expect(mocks.blobPut).not.toHaveBeenCalled()
    expect(mocks.insert).not.toHaveBeenCalled()
  })

  it('uses a safe detected extension and preserves zero metadata on success', async () => {
    const formData = new FormData()
    formData.append('jpeg', jpegFile('../avatar.php'))
    formData.append('fileModified', '2024-05-01T10:00:00.000Z')
    for (const key of [
      'focalLength',
      'exposureCompensation',
      'latitude',
      'longitude',
      'aspectRatio',
      'priorityOrder',
    ]) {
      formData.append(key, '0')
    }
    mocks.readFormData.mockResolvedValue(formData)

    const response = await uploadHandler({})

    expect(response.success).toBe(true)
    expect(mocks.blobPut).toHaveBeenCalledWith('Image-test-upload-jpeg.jpg', expect.any(File))
    const values = mocks.values.mock.calls[0]?.[0] as Record<string, unknown>
    expect(values).toMatchObject({
      jpeg: 'Image-test-upload-jpeg.jpg',
      fileModified: new Date('2024-05-01T10:00:00.000Z'),
      focalLength: 0,
      exposureCompensation: 0,
      latitude: 0,
      longitude: 0,
      aspectRatio: 0,
      priorityOrder: 0,
    })
    expect(mocks.blobDelete).not.toHaveBeenCalled()
  })

  it('cleans up uploaded blobs when the database insert fails', async () => {
    const formData = new FormData()
    formData.append('jpeg', jpegFile())
    mocks.readFormData.mockResolvedValue(formData)
    mocks.returning.mockRejectedValue(new Error('D1 unavailable'))

    await expect(uploadHandler({})).rejects.toMatchObject({
      statusCode: 500,
      message: 'Failed to save photo information',
    })
    expect(mocks.blobDelete).toHaveBeenCalledWith('Image-test-upload-jpeg.jpg')
    expect(mocks.rollbackPhotoUpload).not.toHaveBeenCalled()
  })

  it('cleans up blobs without rolling back when tag preparation fails before insertion', async () => {
    const formData = new FormData()
    formData.append('jpeg', jpegFile())
    mocks.readFormData.mockResolvedValue(formData)
    mocks.snapshotPhotoTagUpload.mockRejectedValue(new Error('D1 unavailable'))

    await expect(uploadHandler({})).rejects.toMatchObject({
      statusCode: 500,
      message: 'Failed to save photo information',
    })
    expect(mocks.insert).not.toHaveBeenCalled()
    expect(mocks.rollbackPhotoUpload).not.toHaveBeenCalled()
    expect(mocks.blobDelete).toHaveBeenCalledWith('Image-test-upload-jpeg.jpg')
  })

  it('rolls back the row and blobs when cache purge fails', async () => {
    const formData = new FormData()
    formData.append('jpeg', jpegFile())
    mocks.readFormData.mockResolvedValue(formData)
    mocks.purgeGalleryCache.mockResolvedValue(false)

    await expect(uploadHandler({})).rejects.toMatchObject({
      statusCode: 500,
      message: 'Failed to save photo information',
    })
    expect(mocks.rollbackPhotoUpload).toHaveBeenCalledWith('photo-id', {
      existingTagIds: [],
      tagNames: [],
    })
    expect(mocks.blobDelete).toHaveBeenCalledWith('Image-test-upload-jpeg.jpg')
  })

  it('cleans real photo and tag state after a purge failure', async () => {
    await realDbContext.d1.batch([
      realDbContext.d1.prepare('delete from photo_tags'),
      realDbContext.d1.prepare('delete from tags'),
      realDbContext.d1.prepare('delete from photos'),
      realDbContext.d1.prepare('insert into photos (id, file_name) values (?, ?)')
        .bind('existing-id', 'existing.jpg'),
      realDbContext.d1.prepare('insert into tags (id, name, photo_count) values (?, ?, ?), (?, ?, ?)')
        .bind('shared-id', 'shared', 1, 'empty-id', 'empty', 0),
      realDbContext.d1.prepare('insert into photo_tags (photo_id, tag_id) values (?, ?)')
        .bind('existing-id', 'shared-id'),
    ])
    const formData = new FormData()
    formData.append('jpeg', jpegFile())
    formData.append('tags', 'shared,empty,new')
    mocks.readFormData.mockResolvedValue(formData)
    let stateAtPurge: Awaited<ReturnType<typeof readRealDbState>> | undefined
    mocks.purgeGalleryCache.mockImplementation(async () => {
      stateAtPurge = await readRealDbState()
      return false
    })

    vi.resetModules()
    vi.doMock('@nuxthub/db', () => ({
      db: realDbContext.db,
      schema: realDbContext.schema,
    }))
    vi.doUnmock('../../utils/tag')
    vi.stubGlobal('schema', realDbContext.schema)

    try {
      const handler = (await import('./upload.post')).default as unknown as UploadHandler
      await expect(handler({})).rejects.toMatchObject({
        statusCode: 500,
        message: 'Failed to save photo information',
      })

      const beforeRollback = stateAtPurge!
      const uploadedPhoto = beforeRollback.photos.find(photo => photo.fileName === 'photo')
      expect(beforeRollback.photos).toHaveLength(2)
      expect(uploadedPhoto).toBeDefined()
      expect(beforeRollback.relations).toHaveLength(4)
      expect(beforeRollback.relations).toEqual(expect.arrayContaining([
        { photoId: 'existing-id', tagId: 'shared-id' },
        { photoId: uploadedPhoto!.id, tagId: 'shared-id' },
        { photoId: uploadedPhoto!.id, tagId: 'empty-id' },
        {
          photoId: uploadedPhoto!.id,
          tagId: expect.any(String),
        },
      ]))
      expect(beforeRollback.tags).toEqual([
        { name: 'empty', photoCount: 1 },
        { name: 'new', photoCount: 1 },
        { name: 'shared', photoCount: 2 },
      ])

      expect(await readRealDbState()).toEqual({
        photos: [
          { id: 'existing-id', fileName: 'existing.jpg' },
        ],
        relations: [
          { photoId: 'existing-id', tagId: 'shared-id' },
        ],
        tags: [
          { name: 'empty', photoCount: 0 },
          { name: 'shared', photoCount: 1 },
        ],
      })
      expect(mocks.blobDelete).toHaveBeenCalledWith('Image-test-upload-jpeg.jpg')
    }
    finally {
      vi.doMock('@nuxthub/db', databaseMock)
      vi.doMock('../../utils/tag', tagMock)
    }
  })
})
