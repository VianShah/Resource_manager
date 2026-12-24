/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        // Light theme. The components were written against a dark zinc scale (100 = strongest text, 900 = surface),
        // so the scale is flipped here: 50-500 are text, 600-800 borders, 900-950 surfaces.
        zinc: {
          50: '#09090b', 100: '#18181b', 200: '#27272a', 300: '#3f3f46', 400: '#5b5b64', 500: '#6b6b74',
          600: '#a1a1aa', 700: '#d4d4d8', 800: '#ececee', 900: '#f7f7f8', 950: '#ffffff',
        },
        // Tinted text and dots, dark enough to read on white. 500 and up keep Tailwind's values.
        amber: { 100: '#713f12', 200: '#7c4a03', 300: '#92500a', 400: '#b45309' },
        emerald: { 300: '#047857', 400: '#047857' },
        rose: { 200: '#9f1239', 300: '#be123c', 400: '#e11d48' },
        sky: { 200: '#075985', 300: '#0369a1', 400: '#0284c7' },
        cyan: { 300: '#0e7490', 400: '#0e7490' },
        teal: { 400: '#0f766e' },
      },
      fontFamily: {
        display: ['Arial', '"Helvetica Neue"', 'sans-serif'],
        sans: ['Arial', '"Helvetica Neue"', 'sans-serif'],
        mono: ['ui-monospace', 'Consolas', '"SFMono-Regular"', 'monospace'],
      },
    },
  },
  plugins: [],
};
