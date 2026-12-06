# Nine to Five

A cozy third-person web game: you're the cat, home alone in a 14th-floor flat from 9:00 to 18:00.

Built with TypeScript, Vite, Three.js (WebGPU with a WebGL2 fallback) and Rapier physics.

**Play:** https://abhinav20work-ctrl.github.io/nine-to-five/

## Run it

```
npm install
npm run dev      # http://localhost:5173
npm run build    # production build in dist/
npm run preview  # serve the build on http://localhost:4173
```

When hosting `dist/`, serve `.wasm` files as `application/wasm`.

## Controls

WASD move · Shift zoomies · Ctrl/C creep · hold Space to jump · E/click swat · F interact ·
Q meow · B slow blink · R sniff · G groom · Z loaf/nap · T fast-forward · J journal ·
H on-screen controls · P/Esc pause

Every push to `main` builds the game and deploys it to GitHub Pages (`.github/workflows/deploy.yml`).
