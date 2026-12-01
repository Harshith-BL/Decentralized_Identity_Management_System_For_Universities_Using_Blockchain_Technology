/** Shared by all three portals (admin, wallet, verifier). */
export default {
  content: [
    "./shared/src/**/*.{ts,tsx}",
    "./admin/index.html",
    "./admin/src/**/*.{ts,tsx}",
    "./wallet/index.html",
    "./wallet/src/**/*.{ts,tsx}",
    "./verifier/index.html",
    "./verifier/src/**/*.{ts,tsx}",
  ],
  theme: { extend: {} },
  plugins: [],
};
