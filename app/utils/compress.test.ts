import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  decode: vi.fn(),
  encode: vi.fn(),
}))

let compressModule: typeof import('./compress')

beforeEach(async () => {
  vi.resetModules()
  mocks.decode.mockReset()
  mocks.encode.mockReset()
  vi.stubGlobal('decodeWorkerPool', { addTask: mocks.decode })
  vi.stubGlobal('encodeWorkerPool', { addTask: mocks.encode })
  compressModule = await import('./compress')
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function imageFile() {
  return new File([
    new Uint8Array([0xFF, 0xD8, 0xFF]),
  ], 'photo.jpg', { type: 'image/jpeg' })
}

describe('compressImageMultiResult', () => {
  it('propagates decode failures without starting encoders', async () => {
    mocks.decode.mockRejectedValue(new Error('decode failed'))

    await expect(compressModule.compressImageMultiResult(imageFile(), { jpeg: true }))
      .rejects
      .toThrow('decode failed')
    expect(mocks.encode).not.toHaveBeenCalled()
  })

  it('waits for all encoders and rejects instead of returning partial results', async () => {
    const imageData = { width: 1, height: 1 } as ImageData
    mocks.decode.mockResolvedValue(imageData)
    mocks.encode.mockImplementation((message: { options?: { target: string } }) => {
      if (message.options?.target === 'webp')
        return Promise.reject(new Error('encoder exploded'))
      return Promise.resolve(new File(['encoded'], 'encoded.jpg', { type: 'image/jpeg' }))
    })
    const completeCallback = vi.fn(() => Promise.resolve())

    const promise = compressModule.compressImageMultiResult(imageFile(), {
      jpeg: true,
      webp: true,
      thumbnail: true,
    }, completeCallback)

    await expect(promise).rejects.toMatchObject({
      name: 'AggregateError',
      message: expect.stringContaining('webp'),
    })
    expect(mocks.encode).toHaveBeenCalledTimes(3)
    expect(completeCallback).toHaveBeenCalledTimes(2)
  })

  it('returns every requested file when all encoders succeed', async () => {
    const imageData = { width: 1, height: 1 } as ImageData
    mocks.decode.mockResolvedValue(imageData)
    mocks.encode.mockImplementation((message: { filename: string }) => {
      return Promise.resolve(new File(['encoded'], message.filename, { type: 'image/jpeg' }))
    })

    await expect(compressModule.compressImageMultiResult(imageFile(), {
      jpeg: true,
      webp: false,
      thumbnail: true,
    })).resolves.toEqual({
      jpeg: expect.any(File),
      thumbnail: expect.any(File),
    })
    expect(mocks.encode).toHaveBeenCalledTimes(2)
  })

  it('decodes an empty-MIME compressed upload with its inferred MIME', async () => {
    const file = new File([
      new Uint8Array([0x52, 0x49, 0x46, 0x46]),
    ], 'photo.webp', { type: '', lastModified: 0 })
    const imageData = { width: 1, height: 1 } as ImageData
    mocks.decode.mockImplementation((message: { file: File }) => {
      expect(message.file.type).toBe('image/webp')
      expect(message.file.lastModified).toBe(0)
      return Promise.resolve(imageData)
    })
    mocks.encode.mockResolvedValue(new File(['encoded'], 'encoded.webp', { type: 'image/webp' }))

    await expect(compressModule.compressImageMultiResult(file, {
      webp: true,
      thumbnail: true,
    })).resolves.toEqual({
      webp: expect.any(File),
      thumbnail: expect.any(File),
    })
    expect(mocks.decode).toHaveBeenCalledTimes(1)
  })
})

describe('normalizeImageFile', () => {
  it.each([
    ['photo.jpg', 'image/jpeg'],
    ['photo.jpeg', 'image/jpeg'],
    ['photo.png', 'image/png'],
    ['photo.webp', 'image/webp'],
    ['photo.avif', 'image/avif'],
  ])('infers the MIME for %s at file intake', async (name, type) => {
    const original = new File(['image'], name, { type: '', lastModified: 0 })

    const normalized = compressModule.normalizeImageFile(original)

    expect(normalized).not.toBe(original)
    expect(normalized.type).toBe(type)
    expect(normalized.lastModified).toBe(0)
    expect(await normalized.text()).toBe('image')
  })

  it('leaves an unsupported empty-MIME file unchanged for rejection', () => {
    const original = new File(['image'], 'photo.gif', { type: '' })
    expect(compressModule.normalizeImageFile(original)).toBe(original)
  })
})

describe('getCompleteCompressedFiles', () => {
  it('keeps a complete variant set', () => {
    const files = {
      jpeg: new File(['jpeg'], 'photo.jpg', { type: 'image/jpeg' }),
      thumbnail: new File(['thumbnail'], 'photo_thumb.jpg', { type: 'image/jpeg' }),
    }
    expect(compressModule.getCompleteCompressedFiles(files)).toBe(files)
    expect(compressModule.getCompleteCompressedFiles({})).toEqual({})
  })

  it('discards the whole set for original-only fallback when any variant is incomplete', () => {
    const jpeg = new File(['jpeg'], 'photo.jpg', { type: 'image/jpeg' })
    expect(compressModule.getCompleteCompressedFiles({ jpeg, webp: undefined })).toBeUndefined()
    expect(compressModule.getCompleteCompressedFiles({ jpeg, webp: 'loading' })).toBeUndefined()
  })
})
