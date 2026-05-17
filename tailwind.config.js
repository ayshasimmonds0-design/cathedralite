/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: {
        syne: ['Syne', 'sans-serif'],
        outfit: ['Outfit', 'sans-serif'],
      },
      colors: {
        mc: {
          bg: '#0b0f1a',
          surf: '#111827',
          card: '#1a2235',
          card2: '#1e293b',
          bdr: '#2d3748',
          cyan: '#06b6d4',
          green: '#10b981',
          amber: '#f59e0b',
          red: '#ef4444',
          purple: '#8b5cf6',
          txt: '#f1f5f9',
          muted: '#64748b',
        },
        ww: {
          bg: '#f0faf4',
          surf: '#ffffff',
          bdr: '#bbf7d0',
          green: '#16a34a',
          teal: '#0d9488',
          txt: '#0f172a',
          muted: '#4b7a5e',
        },
      },
    },
  },
  plugins: [],
}
