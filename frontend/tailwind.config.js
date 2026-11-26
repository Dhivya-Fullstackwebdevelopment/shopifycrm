/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: { sans: ['Manrope', 'ui-sans-serif', 'system-ui', 'sans-serif'] },
      colors: {
        brand: { 50: '#eef7f1', 100: '#d5ebdc', 200: '#a9d6b8', 300: '#74b98c', 400: '#459a66', 500: '#2a7d4c', 600: '#1d6339', 700: '#175030', 800: '#133f27', 900: '#0d2c1b' },
        ink: { 50: '#f6f7f6', 100: '#eceeed', 200: '#d9dcda', 300: '#b7bcb9', 400: '#8a918d', 500: '#667069', 600: '#4b534e', 700: '#363c38', 800: '#242926', 900: '#171a18', 950: '#0f1210' },
      },
      boxShadow: { card: '0 1px 2px rgba(16,24,20,.05), 0 1px 3px rgba(16,24,20,.04)', pop: '0 10px 30px -8px rgba(16,24,20,.25)' },
    },
  },
  plugins: [],
};
