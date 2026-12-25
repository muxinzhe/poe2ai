/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        poe: {
          bg: '#0b0d12',
          panel: '#12151e',
          surface: '#181c28',
          border: '#2a2f3f',
          gold: '#c8a96e',
          goldDim: '#8b7344',
          normal: '#c8c8c8',
          magic: '#8888ff',
          rare: '#ffff77',
          unique: '#af6025',
          gem: '#1ba29b',
          life: '#c43e3e',
          mana: '#3d7cc9',
          es: '#52b8c9',
          spirit: '#d9a441',
        },
      },
    },
  },
  plugins: [],
};
