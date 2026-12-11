/** Tema propio de Nancy Couture (identidad Couture Luxury). */
module.exports = {
  content: ['./app/**/*.{js,jsx,ts,tsx}', './src/**/*.{js,jsx,ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        marfil: '#F7F3EB',
        crema: '#EAE0CE',
        cafe: '#392B24',
        dorado: '#C5AC81',
        vino: '#7A2E2A',
        olivo: '#4F6B45',
        papel: '#FFFDFA',
      },
      // Letras incrustadas en la APK por expo-font (app.json): Inter para leer, Cormorant para títulos y cifras.
      fontFamily: {
        sans: ['Inter'],
        serif: ['Cormorant'],
      },
    },
  },
  plugins: [],
};
