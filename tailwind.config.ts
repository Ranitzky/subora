import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}"
  ],
  theme: {
    extend: {
      colors: {
        background: "#fbf4ff",
        surface: "#fbf4ff",
        "surface-bright": "#fbf4ff",
        "surface-dim": "#dbcdff",
        "surface-container-lowest": "#ffffff",
        "surface-container-low": "#f5eeff",
        "surface-container": "#ede4ff",
        "surface-container-high": "#e8ddff",
        "surface-container-highest": "#e3d7ff",
        "surface-variant": "#e3d7ff",
        primary: "#4e44d4",
        "primary-dim": "#4136c8",
        "primary-fixed": "#9895ff",
        "primary-fixed-dim": "#8985ff",
        "primary-container": "#9895ff",
        secondary: "#00675e",
        "secondary-dim": "#005a52",
        "secondary-fixed": "#89f5e7",
        "secondary-fixed-dim": "#7ae7d8",
        "secondary-container": "#89f5e7",
        tertiary: "#983771",
        "tertiary-dim": "#892a64",
        "tertiary-fixed": "#fe8bc9",
        "tertiary-fixed-dim": "#ee7ebb",
        "tertiary-container": "#fe8bc9",
        outline: "#7b709c",
        "outline-variant": "#b3a6d5",
        error: "#b41340",
        "error-dim": "#a70138",
        "error-container": "#f74b6d",
        "on-background": "#32284f",
        "on-surface": "#32284f",
        "on-surface-variant": "#60557f",
        "on-primary": "#f5f1ff",
        "on-primary-container": "#15007d",
        "on-secondary": "#bffff5",
        "on-secondary-container": "#005c54",
        "on-tertiary": "#ffeff4",
        "on-tertiary-container": "#610243",
        "on-error": "#ffefef",
        "on-error-container": "#510017",
        "inverse-surface": "#11062d",
        "inverse-on-surface": "#a296c4",
        "inverse-primary": "#8681ff",
        "surface-tint": "#4e44d4"
      },
      fontFamily: {
        headline: ["var(--font-manrope)", "sans-serif"],
        body: ["var(--font-inter)", "sans-serif"],
        label: ["var(--font-inter)", "sans-serif"]
      },
      boxShadow: {
        ambient: "0px 24px 48px -12px rgba(50, 40, 79, 0.06)",
        float: "0px 12px 24px -8px rgba(78, 68, 212, 0.35)"
      },
      borderRadius: {
        xl2: "1.25rem",
        xl3: "1.75rem"
      },
      backgroundImage: {
        "primary-gradient": "linear-gradient(135deg, #4e44d4 0%, #9895ff 100%)",
        "hero-glow": "radial-gradient(circle at top right, rgba(152,149,255,0.28), transparent 38%)"
      }
    }
  },
  plugins: []
};

export default config;
