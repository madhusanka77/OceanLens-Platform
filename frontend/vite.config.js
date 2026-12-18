import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'

// Emit only the fields used by the sample dashboard. Never query a local server.
function demoAssets() {
  return {
    name: 'oceanlens-sample',
    generateBundle() {
      const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
      const emit = (fileName, source) => this.emitFile({ type: 'asset', fileName, source })
      const { entries, total, metadata } = JSON.parse(read('backend/data/sample.json'))
      if (entries.length !== 10 || metadata.dateRange.from !== '2025-01-01')
        throw new Error('Expected the ten-event January 2025 sample')
      const dashboard = {
        partial: true,
        source: 'sample',
        synced_at: null,
        dataset: metadata.datasets[0],
        total_matching_events: total,
        events: entries.map(({ id, start, end, position, vessel }) => ({
          id, start, end, position,
          vessel_id: vessel?.id ?? null,
          name: vessel?.name || 'Unknown',
          flag: vessel?.flag ?? null,
        })),
      }
      emit('demo/dashboard.json', JSON.stringify(dashboard))
      emit('demo/region.json', JSON.stringify(metadata.geometry))
      emit('demo/marine.json', read('backend/data/marine-2025.json'))
      emit('THIRD-PARTY.txt', read('THIRD-PARTY.txt'))
    },
  }
}

export default defineConfig(({ mode }) => ({
  plugins: mode === 'demo' ? [demoAssets()] : [],
  build: { outDir: mode === 'demo' ? 'dist' : '../backend/web', emptyOutDir: true },
  server: { proxy: { '/api': 'http://127.0.0.1:8003', '/health': 'http://127.0.0.1:8003' } },
}))
