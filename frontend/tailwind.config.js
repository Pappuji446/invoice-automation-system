/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: ["./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: "var(--bg-primary)",
        surface: "var(--surface-primary)",
        border: "var(--border-medium)",
        textPrimary: "var(--text-primary)",
        textSecondary: "var(--text-secondary)",
        accent: "var(--accent-metallic)",
        accentHover: "var(--accent-hover)",
        green: "var(--success)",
        red: "var(--error)",
        yellow: "var(--warning)",
        blue: "var(--info)",
      },
      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      fontSize: {
        "2xs": ["0.625rem", { lineHeight: "1rem" }],
      },
      letterSpacing: {
        enterprise: "0.08em",
      },
    },
  },
  plugins: [],
};
