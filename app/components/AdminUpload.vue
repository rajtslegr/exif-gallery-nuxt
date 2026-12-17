<script setup lang="ts">
import type { CompressKeys, CompressMultiResultOption } from '~/utils/compress'
import pLimit from 'p-limit'
import { getCompleteCompressedFiles, normalizeImageFile } from '~/utils/compress'

interface FileEntry {
  id: number
  file: File
  aiLoading?: boolean
  uploadLoading?: boolean
  compressedFile?: compressFiles
  photo: IPhotoForm
}

const { loggedIn } = useUserSession()
const { t } = useI18n()

let fileId = 0

const files = ref<FileEntry[]>([])
const processingCount = ref(0)
const processLoading = computed(() => processingCount.value > 0)
const uploadLoading = ref(false)

const { config: uploadConfig } = useUploadConfig()
const { config: aiConfig } = useAIConfig()

const acceptedFileTypes = 'image/jpeg,image/jpg,image/png,image/webp,image/avif,.jpg,.jpeg,.png,.webp,.avif'

function getOriginalFormat(file: File): 'jpeg' | 'webp' | 'avif' | null {
  switch (file.type.toLowerCase()) {
    case 'image/jpeg':
    case 'image/jpg':
    case 'image/png':
      // PNG originals use the JPEG fallback column when the original is uploaded.
      return 'jpeg'
    case 'image/webp':
      return 'webp'
    case 'image/avif':
      return 'avif'
    case '': {
      const extension = file.name.split('.').pop()?.toLowerCase()
      if (extension === 'jpg' || extension === 'jpeg' || extension === 'png')
        return 'jpeg'
      if (extension === 'webp' || extension === 'avif')
        return extension
      return null
    }
    default:
      return null
  }
}

// Compression (AVIF especially) takes minutes, so leaving the page while files
// are staged silently throws that work away. Both the browser close and the
// in-app navigation go through the same check.
function hasPendingFiles() {
  return files.value.length > 0
}

function onBeforeUnload(event: BeforeUnloadEvent) {
  if (!hasPendingFiles())
    return
  event.preventDefault()
  event.returnValue = ''
}

onMounted(() => window.addEventListener('beforeunload', onBeforeUnload))
onUnmounted(() => window.removeEventListener('beforeunload', onBeforeUnload))

const router = useRouter()
const pendingPath = ref<string>()
let allowLeave = false

const leaveOpen = computed({
  get: () => !!pendingPath.value,
  set: (value) => {
    if (!value)
      pendingPath.value = undefined
  },
})

onBeforeRouteLeave((to) => {
  if (!hasPendingFiles() || allowLeave)
    return true
  pendingPath.value = to.fullPath
  return false
})

async function leavePage() {
  const path = pendingPath.value
  pendingPath.value = undefined
  if (!path)
    return
  allowLeave = true
  await router.push(path)
  allowLeave = false
}

function setFile(fileEntry: FileEntry) {
  const index = files.value.findIndex(f => f.id === fileEntry.id)
  if (index !== -1) {
    files.value[index] = { ...fileEntry }
  }
}

const pStore = usePhotosStore()
const photosStore = pStore.photosStore

function createUploadFormData(fileEntry: FileEntry) {
  const formData = new FormData()
  const compressedFile = getCompleteCompressedFiles(fileEntry.compressedFile)
  const requestedFormats = Object.keys(compressedFile ?? {}) as CompressKeys[]

  for (const type of requestedFormats) {
    const variant = compressedFile?.[type]
    if (!(variant instanceof File)) {
      throw new Error(`The requested ${type} variant has not been generated successfully`)
    }
    formData.append(type, variant)
  }

  const fullSizeFormats = ['jpeg', 'webp', 'avif'] as const
  if (!fullSizeFormats.some(type => formData.get(type) instanceof File)) {
    const originalFormat = getOriginalFormat(fileEntry.file)
    if (!originalFormat)
      throw new Error('Only JPEG, PNG, WebP, and AVIF images are supported')
    formData.append(originalFormat, fileEntry.file)
  }

  formData.append('fileModified', new Date(fileEntry.file.lastModified).toISOString())
  Object.entries(fileEntry.photo).forEach(([key, value]) => {
    if (value instanceof Date) {
      formData.append(key, value.toISOString())
    }
    else if (typeof value === 'number' || typeof value === 'boolean') {
      formData.append(key, value.toString())
    }
    else if (value != null) {
      formData.append(key, value)
    }
  })
  return formData
}

const uploadLimit = pLimit(4)
const pendingUploads = new Set<number>()
async function upload(fileEntry: FileEntry) {
  if (pendingUploads.has(fileEntry.id) || processLoading.value)
    return

  pendingUploads.add(fileEntry.id)
  fileEntry.uploadLoading = true
  setFile(fileEntry)
  try {
    const formData = createUploadFormData(fileEntry)
    const response = await uploadLimit(() => $fetch<{
      success: boolean
    }>('/api/photos/upload', {
      method: 'POST',
      body: formData,
    }))

    if (!response.success)
      throw new Error('Upload did not complete')

    toast.success(t('upload_photo.uploaded', { title: fileEntry.photo.title || fileEntry.file.name }))
    const index = files.value.findIndex(f => f.id === fileEntry.id)
    if (index !== -1) {
      files.value.splice(index, 1)
    }
    photosStore.clear()
  }
  catch (error) {
    console.error(error)
    toast.error(t('upload_photo.upload_failed'), {
      description: getErrorMessage(error, t('toast.try_again')),
    })
  }
  finally {
    pendingUploads.delete(fileEntry.id)
    const currentEntry = files.value.find(f => f.id === fileEntry.id)
    if (currentEntry) {
      currentEntry.uploadLoading = false
      setFile(currentEntry)
    }
  }
}

async function uploadAll() {
  if (uploadLoading.value || processLoading.value)
    return

  uploadLoading.value = true
  try {
    await Promise.allSettled(files.value.map(upload))
  }
  finally {
    uploadLoading.value = false
  }
}

async function processFileExif(fileEntry: FileEntry) {
  const photo = await getExifData(fileEntry.file).catch((e) => {
    console.warn('parse exif data failed: ', e)
    return {} as ReturnType<typeof getExifData>
  })
  if (!photo.takenAt) {
    photo.takenAt = new Date(fileEntry.file.lastModified)
  }
  fileEntry.photo = {
    ...fileEntry.photo,
    ...photo,
  }
  setFile(fileEntry)
}

async function processFileCompress(fileEntry: FileEntry) {
  const fileType = fileEntry.file.type
  const baseFormats = toRaw(uploadConfig.value).formats

  const formatsConfig: CompressMultiResultOption = {}
  const formatKeys = ['jpeg', 'webp', 'avif', 'thumbnail'] as const
  const autoResize = uploadConfig.value.enableAutoResize

  for (const key of formatKeys) {
    const enabled = baseFormats[key]
    if (!enabled)
      continue
    if (fileType === 'image/webp' && (key === 'jpeg' || key === 'webp'))
      continue
    if (fileType === 'image/avif' && (key === 'jpeg' || key === 'webp' || key === 'avif'))
      continue

    switch (key) {
      case 'jpeg':
        formatsConfig.jpeg = { target: 'jpeg', autoResize }
        break
      case 'webp':
        formatsConfig.webp = { target: 'webp', autoResize }
        break
      case 'avif':
        formatsConfig.avif = { target: 'avif', autoResize }
        break
      case 'thumbnail':
        formatsConfig.thumbnail = { target: 'thumbnail' }
        break
    }
  }

  fileEntry.compressedFile = Object.fromEntries(Object.entries(formatsConfig).map(
    ([type, value]) => [
      type,
      value ? 'loading' : undefined,
    ],
  )) as compressFiles
  setFile(fileEntry)
  try {
    await compressImageMultiResult(
      fileEntry.file,
      formatsConfig,
      async (type, file) => {
        fileEntry.compressedFile = {
          ...fileEntry.compressedFile,
          [type]: file,
        }
        setFile(fileEntry)
        if (type === 'thumbnail' && aiConfig.value.enabled) {
          await processFileAiDescription(fileEntry, file)
        }
      },
    )
  }
  catch (error) {
    console.error('Failed to compress image', error)
    toast.error(t('upload_photo.upload_failed'), {
      description: getErrorMessage(error, t('toast.try_again')),
    })
  }
  finally {
    // Discard the whole variant set on failure. Upload then deliberately uses
    // the complete original instead of submitting a partial compression result.
    fileEntry.compressedFile = getCompleteCompressedFiles(fileEntry.compressedFile)
    setFile(fileEntry)
  }
}

const aiLimit = pLimit(1)
async function processFileAiDescription(fileEntry: FileEntry, thumbnailFile?: File) {
  fileEntry.aiLoading = true
  setFile(fileEntry)
  try {
    const thumbnail = thumbnailFile || fileEntry.compressedFile?.thumbnail
    const fileToAnalyze = thumbnail instanceof File
      ? thumbnail
      : fileEntry.file
    const aiData = await aiLimit(() => getAiImageAnalysis(fileToAnalyze, !(thumbnail instanceof File)))
    fileEntry.photo = {
      ...fileEntry.photo,
      ...aiData,
      tags: aiData.tags.join(','),
    }
  }
  catch (error: unknown) {
    console.error('Failed to get AI description', error)
    toast.error($t('upload_photo.ai_error'), { description: (error as Error)?.message || $t('upload_photo.ai_error_retry') })
  }
  finally {
    fileEntry.aiLoading = false
    setFile(fileEntry)
  }
}

async function processFile(fileEntry: FileEntry) {
  await processFileExif(fileEntry)
  const task: Promise<unknown>[] = []
  if (uploadConfig.value.enableCompression) {
    task.push(processFileCompress(fileEntry))
  }
  if (!uploadConfig.value.formats.thumbnail && aiConfig.value.enabled) {
    task.push(processFileAiDescription(fileEntry))
  }
  await Promise.allSettled(task)
}

function processFiles(rawFiles: File[]) {
  const normalizedFiles = rawFiles.map(file => normalizeImageFile(file))
  const supportedFiles = normalizedFiles.filter(file => getOriginalFormat(file) !== null)
  const rejectedFiles = normalizedFiles.filter(file => getOriginalFormat(file) === null)
  if (rejectedFiles.length > 0) {
    toast.error(t('upload_photo.upload_failed'), {
      description: `${rejectedFiles.map(file => file.name).join(', ')}: ${t('file_upload.type')}`,
    })
  }
  if (supportedFiles.length === 0)
    return

  const fileEntries: FileEntry[] = supportedFiles.map((file, index) => ({
    id: fileId + index,
    file,
    photo: {},
  }))
  files.value.push(...fileEntries)
  fileId += supportedFiles.length
  processingCount.value += fileEntries.length
  Promise.allSettled(fileEntries.map(processFile)).finally(() => {
    processingCount.value -= fileEntries.length
  })
}

const activeId = ref<number>()

const isActive = ref(false)

function onFileChange(e: Event) {
  const input = e.target as HTMLInputElement
  if (input.files?.length)
    processFiles(Array.from(input.files))
  input.value = ''
}

function onDrop(e: DragEvent) {
  isActive.value = false
  const droppedFiles = e.dataTransfer?.files
  if (droppedFiles?.length)
    processFiles(Array.from(droppedFiles))
}

function closeFile(id: number) {
  const index = files.value.findIndex(f => f.id === id)
  if (index !== -1) {
    files.value.splice(index, 1)
  }
}
</script>

<template>
  <div class="mx-auto mb-20 p-4 flex flex-col gap-4 max-w-[1600px]">
    <UploadConfig :disabled="files.length > 0" />

    <label
      class="px-4 py-16 border border-input rounded-lg border-dashed flex flex-col gap-2 cursor-pointer transition-colors items-center justify-center data-[active=true]:border-primary data-[active=true]:bg-muted hover:bg-muted"
      :data-active="isActive"
      @dragover.prevent="isActive = true"
      @dragleave="isActive = false"
      @drop.prevent="onDrop"
    >
      <input
        type="file"
        multiple
        :accept="acceptedFileTypes"
        class="hidden"
        @change="onFileChange"
      >
      <div class="i-lucide-upload text-20 text-muted-foreground" />
      <p class="text-sm">
        {{ $t('file_upload.title') }}
      </p>
      <p class="text-xs text-muted-foreground">
        {{ $t('file_upload.description') }}
      </p>
    </label>

    <ProButton
      v-if="files.length"
      :disabled="processLoading || !loggedIn"
      :loading="uploadLoading"
      class="ml-auto"
      @click="loggedIn && uploadAll()"
    >
      <span>{{ $t('upload_photo.upload_all') }}</span>
    </ProButton>

    <UploadPhoto
      v-for="file in files"
      :id="file.id"
      :key="file.id"
      v-model:active-id="activeId"
      v-model="file.photo"
      :file="file.file"
      :compress-file="file.compressedFile"
      :ai-loading="file.aiLoading"
      :process-loading="processLoading"
      :upload-loading="file.uploadLoading"
      @upload="upload(file)"
      @generate="processFileAiDescription(file)"
      @close="closeFile(file.id)"
    />
  </div>

  <Dialog v-model:open="leaveOpen">
    <DialogContent class="max-w-md">
      <DialogHeader>
        <DialogTitle>{{ $t('upload_photo.leave_title') }}</DialogTitle>
        <DialogDescription>{{ $t('upload_photo.leave_desc') }}</DialogDescription>
      </DialogHeader>
      <DialogFooter class="flex flex-row gap-2 justify-end">
        <Button variant="outline" @click="leaveOpen = false">
          {{ $t('upload_photo.leave_stay') }}
        </Button>
        <Button variant="destructive" @click="leavePage">
          {{ $t('upload_photo.leave_leave') }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
