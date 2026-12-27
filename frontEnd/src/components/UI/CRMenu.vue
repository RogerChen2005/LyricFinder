<template>
    <div id="mask" @keydown.esc="handleClose" @click.self="handleClose" v-if="visible">
        <div ref="bg" id="bg" class="glass">
            <div id="content">
                <slot name="content"></slot>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { nextTick, ref } from 'vue'

defineProps<{
    visible?: boolean
}>()

const emit = defineEmits<{
    'update:visible': [value: boolean]
}>()

const bg = ref<HTMLElement>()

function handleClose() {
    if (bg.value) bg.value.style.animation = 'cui-rmenu-disappear .15s ease-in'
    setTimeout(() => emit('update:visible', false), 150)
}

async function handleOpen(x: number, y: number) {
    await nextTick()
    const panel = bg.value
    if (!panel) return
    panel.style.top = Math.max(8, Math.min(y, window.innerHeight - panel.offsetHeight - 8)) + 'px'
    panel.style.left = Math.max(8, Math.min(x, window.innerWidth - panel.offsetWidth - 8)) + 'px'
    panel.querySelector('button')?.focus({ preventScroll: true })
}

defineExpose({ handleOpen })
</script>

<style>
@keyframes cui-rmenu-appear {
    0% {
        opacity: 0;
        transform: translate(-25%,-25%) scale(0.9);
    }
    100% {
        opacity: 1;
        transform: scale(1);
    }
}

@keyframes cui-rmenu-disappear {
    0% {
        opacity: 1;
        transform: scale(1);
    }
    100% {
        opacity: 0;
        transform: translate(-25%,-25%) scale(0.9);
    }
}
</style>

<style scoped>
#mask {
    z-index: 2007;
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
}

#bg {
    position: absolute;
    width: auto;
    height: auto;
    max-width: 80%;
    max-height: calc(100% - 32px);
    overflow: auto;
    border: 1px solid var(--bd-color);
    background-color: var(--glass-thick);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-lg);
    animation: cui-rmenu-appear .2s cubic-bezier(0.16, 1, 0.3, 1);
    padding: 4px;
}

#content {
    height: 100%;
}
</style>
