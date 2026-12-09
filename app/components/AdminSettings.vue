<template>
  <div class="mx-auto p-4 flex flex-col gap-4 max-w-[900px]">
    <div>
      <h1 class="text-xl font-medium">
        {{ $t('header.admin_settings') }}
      </h1>
      <p class="text-sm text-muted-foreground">
        {{ $t('settings.description') }}
      </p>
    </div>
    <AiProviderSettings />
  </div>
</template>
