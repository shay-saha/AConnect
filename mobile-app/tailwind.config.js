/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./App.{js,jsx,ts,tsx}",
    "./src/**/*.{js,jsx,ts,tsx}",
    // If your main code is in index.ts, make sure to add it:
    "./index.{js,jsx,ts,tsx}", 
  ],
  // 👇 THIS IS THE MISSING PIECE FOR V4
  presets: [require("nativewind/preset")],
  theme: {
    extend: {
      colors: {
        primary: {
          DEFAULT: "#01294D",
          light: "#023e73",
        },
        accent: "#5eb3f8",
        dark: {
          DEFAULT: "#000814",
          card: "#050C19",
          input: "#0a1628",
        },
      },
    },
  },
  plugins: [],
};
