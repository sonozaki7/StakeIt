import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: ['./components/**/*.{ts,tsx}', './app/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Taken from the flag in the logo.
        paper: '#FCF7E8',
        straw: '#F6D86B',
        flag: '#BF4128',
        ink: '#231F20',
        soft: '#6A615C',
      },
    },
  },
  plugins: [],
};
export default config;
