<template>
    <router-view />
</template>

<style>
@import "./styles/materials.css";
@keyframes enter {
    0% {
        translate: 40px 0;
        opacity: 0;
    }
    100% {
        translate: 0 0;
        opacity: 1;
    }
}

@keyframes fade-in {
    from { opacity: 0; }
    to { opacity: 1; }
}

@keyframes slide-up {
    from { translate: 0 20px; opacity: 0; }
    to { translate: 0 0; opacity: 1; }
}

* {
    scrollbar-width: thin;
    scrollbar-color: var(--scrollbar-color) transparent;
}

*::-webkit-scrollbar {
    width: 6px;
    height: 6px;
}

*::-webkit-scrollbar-track {
    background: transparent;
}

*::-webkit-scrollbar-thumb {
    background: var(--scrollbar-color);
    border-radius: 3px;
}

*::-webkit-scrollbar-thumb:hover {
    background: var(--scrollbar-hover);
}

.hide_text {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.rowbox {
    display: flex;
    flex-direction: column;
}

.colbox {
    display: flex;
    flex-direction: row;
}

.container {
    animation: enter 0.4s cubic-bezier(0.16, 1, 0.3, 1) backwards;
    height: 100%;
    width: 100%;
}
</style>
