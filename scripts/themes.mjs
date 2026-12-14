// Every layout the preview and browser-check scripts cover, in picker order.
// Keep in sync with frontend/src/ui/registry.ts (see docs/UI.md, "Adding a third theme").
//   suffix: filename suffix for the preview page ('' for the default layout)
//   hook:   inline script that sets window.TRIPCANVAS_UI_THEME for that page
//   query:  '?theme=<id>', so neither a remembered choice nor the narrow-host rule can change
//           the layout under test (without it, a 320 px Classic page would open as Timeline)
export const themes = [
  { id: 'classic', suffix: '', hook: '', query: '?theme=classic' },
  { id: 'timeline', suffix: '-timeline', hook: "window.TRIPCANVAS_UI_THEME = 'timeline';", query: '?theme=timeline' },
  { id: 'compact', suffix: '-compact', hook: "window.TRIPCANVAS_UI_THEME = 'compact';", query: '?theme=compact' },
];
