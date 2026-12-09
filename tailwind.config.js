/** @type {import('tailwindcss').Config} */
// TUMBO Bets design language: daytime colours from the TUMBO logo, navy ink, one green action colour.
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Accent for links, icons and highlights (Mehlo's grape). White text on it passes AA.
        brand: { DEFAULT: "#4a1575", dark: "#34104f", light: "#f1e6fb" },
        ink: { DEFAULT: "#1c1a4a", soft: "#4b4a72", faint: "#6a6990" },
        canvas: "#f6f5fc",
        hairline: "#e4e2f0",
        go: { DEFAULT: "#2dc163", hi: "#25ad57", soft: "#dff6e7", ink: "#12683a" }, // the action colour, always with ink text
        sun: { DEFAULT: "#ffce3a", soft: "#fff3c4" },
        lilac: "#f1e6fb",
        flare: { DEFAULT: "#f07a1a", soft: "#fff1e6", ink: "#a94600" },
        face: "#264585", // Mehlo's face
      },
      fontFamily: {
        sans: ["Figtree", "system-ui", "-apple-system", "Segoe UI", "Roboto", "sans-serif"],
        display: ["'Bricolage Grotesque'", "'Arial Narrow'", "system-ui", "sans-serif"],
      },
      boxShadow: {
        card: "0 1px 2px rgba(28,26,74,0.06), 0 10px 30px rgba(28,26,74,0.07)",
        lift: "0 2px 4px rgba(28,26,74,0.06), 0 18px 44px rgba(28,26,74,0.12)",
      },
      keyframes: {
        rise: { from: { opacity: "0", transform: "translateY(8px)" }, to: { opacity: "1", transform: "none" } },
        fade: { from: { opacity: "0" }, to: { opacity: "1" } },
      },
      animation: {
        rise: "rise 0.45s cubic-bezier(0.2, 0.8, 0.2, 1) both",
        fade: "fade 0.6s ease both",
      },
    },
  },
  plugins: [],
};
