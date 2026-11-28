/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        // Paleta editorial clara por defecto (Porcelana / Alabastro / Obsidiana / Bosque Suave)
        alabaster: '#F5F4F0',
        porcelain: '#FFFFFF',
        stonehair: '#E5E3DC',
        ink: '#161615',
        graphite: '#686660',
        // Modo oscuro elegante cuando el usuario activa Dark Mode (Carbón Cálido)
        carbon: {
          950: '#0E0E0D',
          900: '#161614',
          850: '#1E1E1B',
          800: '#282724',
        },
        forest: {
          50: '#EFF5F3',
          100: '#DCECE6',
          600: '#1F5647',
          700: '#174236',
          400: '#529E88',
        }
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      boxShadow: {
        'studio': '0 1px 2px rgba(22, 22, 21, 0.04), 0 8px 24px -8px rgba(22, 22, 21, 0.05)',
        'studio-lg': '0 12px 40px -12px rgba(22, 22, 21, 0.12), 0 2px 6px rgba(22, 22, 21, 0.04)',
      }
    },
  },
  plugins: [],
}
