import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Relative asset paths let the same build work on GitHub Pages (/musical-vision/)
// and on any other static host or sub-folder.
export default defineConfig({ plugins: [react()], base: './' })
