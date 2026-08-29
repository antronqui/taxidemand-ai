/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './app/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  // Modo oscuro obligatorio por defecto (ideal para conducción nocturna)
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // Paleta TaxiDemand AI — legibilidad nocturna máxima
        surface: {
          900: '#0a0f1e',  // fondo principal
          800: '#111827',  // cards
          700: '#1f2937',  // bordes/divisores
          600: '#374151',  // inputs
        },
        demand: {
          high:   '#ef4444',  // rojo — alta demanda
          medium: '#f59e0b',  // ámbar — media demanda
          low:    '#22c55e',  // verde — baja demanda
        },
        accent: {
          DEFAULT: '#facc15',  // amarillo taxi
          dark:    '#ca8a04',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'monospace'],
      },
      animation: {
        'pulse-fast': 'pulse 0.8s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        'fade-in': 'fadeIn 0.3s ease-in-out',
      },
      keyframes: {
        fadeIn: {
          '0%': { opacity: '0', transform: 'translateY(4px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
      },
    },
  },
  plugins: [],
};
