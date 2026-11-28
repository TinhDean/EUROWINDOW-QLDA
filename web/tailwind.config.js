/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#eef4fa', 100: '#d5e3f1', 200: '#abc7e3', 300: '#7aa5d0', 400: '#4d82bb',
          500: '#2f66a3', 600: '#1f4e79', 700: '#1a4166', 800: '#163553', 900: '#112840',
        },
      },
      fontFamily: { sans: ['Inter', 'Segoe UI', 'system-ui', 'sans-serif'] },
    },
  },
  plugins: [],
};
