# MeloAmp Themes

This folder contains all theme definitions for the MeloAmp application. Themes control the application's color palette, typography, and some UI shape details, allowing users to personalize their experience.

## How Themes Work

- **Theme files:**
  - Each theme lives in a `.ts` file (e.g., `rainbowTheme.ts`) that exports a
    Material-UI (MUI) theme object using `createTheme`. This defines the palette,
    typography, and shape for the theme.
  - Themes are registered once in `registry.ts`; the app, settings UI, gallery,
    and tests all read from that registry. There are no per-theme JSON files:
    user preferences live in a single `userSettings` localStorage entry managed
    by `src/settings.ts`.
- **Theme Selection:**
  - Users can select a theme in the app's Settings page. The selected theme is saved in local storage and applied throughout the app using MUI's `ThemeProvider`.
  - The navigation bar and all UI elements update to reflect the active theme.
- **Theme Registry:**
  - `registry.ts` exports `THEME_CATALOG` (id, category and theme value) plus
    the derived `THEME_MAP`, `THEME_IDS` and `resolveTheme`. The app, settings
    UI, gallery and tests all resolve themes through the registry; do not
    declare a second theme map.

## Adding a New Theme

1. **Create the theme file:** copy an existing theme file (e.g.,
   `classicTheme.ts`) and modify the `palette`, `typography` and `shape` as
   desired. Save it as `<yourThemeName>Theme.ts`.
2. **Register it:** import the theme in `themes/registry.ts` and add a
   `THEME_CATALOG` entry with a unique id and a category
   (`classic`, `dark`, `colorful` or `wild`).
3. **Translate it:** add `localThemeGallery.themes.<id>.name` and
   `.description` to `src/locales/en.json`. Other locales fall back to English.
4. **Test it:** start the app, select the theme in Settings or the theme
   gallery, and run `yarn typecheck`, `yarn lint` and `yarn test`.

## Tips
- Use unique and accessible color combinations.
- You can use any valid MUI palette and typography options.
- For inspiration, see the existing theme files in this folder.

---
For more details, see the main project [README](../../../../README.md) and
[AGENTS.md](../../../../AGENTS.md).
