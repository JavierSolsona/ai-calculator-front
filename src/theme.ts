import { createTheme } from '@mui/material/styles'

/**
 * MUI theme matched to index.css:
 * - light and dark palettes switched by the same `prefers-color-scheme` media query;
 * - components use the page font instead of Roboto (no CssBaseline: global styles stay ours).
 */
export const theme = createTheme({
  cssVariables: { colorSchemeSelector: 'media' },
  colorSchemes: { light: true, dark: true },
  typography: { fontFamily: 'inherit', button: { textTransform: 'none' } },
})
