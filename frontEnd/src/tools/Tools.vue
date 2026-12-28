<template>
   <component :is="comp"></component>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import Tools from './index'

const route = useRoute()
const comp = computed(() => Tools[route.params.name as string])
</script>

<style scoped>
</style>
