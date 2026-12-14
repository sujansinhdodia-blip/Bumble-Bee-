/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './src/renderer/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        void: '#07090E',
        obsidian: '#0D1119',
        panel: '#121824',
        amber: {
          bee: '#F5B700',
          glow: '#FFD54F',
        },
        arc: {
          cyan: '#00E5FF',
          blue: '#2979FF',
        },
      },
      fontFamily: {
        sans: ['Inter', 'Segoe UI', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'Cascadia Code', 'Consolas', 'monospace'],
      },
    },
  },
  plugins: [],
};

