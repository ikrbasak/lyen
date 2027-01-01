import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import starlight from '@astrojs/starlight';
import { defineConfig, fontProviders } from 'astro/config';
import type { AstroIntegration, ViteUserConfig } from 'astro';
import { types } from '#scripts/types';
import { redirects, sections } from '#src/sections';

function lead(req: IncomingMessage, res: ServerResponse, next: () => void): void {
  const url = req.url ?? '/';
  if (/^\/(?:docs\/?)?$/u.test(url)) {
    res.writeHead(302, { location: `/lyen${url}` }).end();
    return;
  }
  next();
}

// `astro dev` answers an address outside of `/lyen` with an error, so this leads into the site. Astro
// cuts `/lyen` off first, so this goes in front of that, also after a change of this file.
function home(): AstroIntegration {
  return {
    name: 'home',
    hooks: {
      'astro:config:setup': ({ updateConfig }): void => {
        updateConfig({
          vite: {
            plugins: [
              {
                name: 'home',
                enforce: 'post',
                configureServer:
                  ({ middlewares }) =>
                  (): void => {
                    middlewares.stack.unshift({ route: '', handle: lead });
                  },
              },
            ],
          },
        });
      },
    },
  };
}

// The brand page runs `@lyen/core` in the browser, which has no `node:crypto`.
type Plugin = NonNullable<ViteUserConfig['plugins']>[number];

function browser(): Plugin {
  const file = path.resolve('src/brand/crypto.ts');
  return {
    name: 'browser',
    enforce: 'pre',
    resolveId: (id, _from, { ssr }) => (id === 'node:crypto' && ssr !== true ? file : undefined),
  };
}

type Variant = { readonly weight: string; readonly style: 'normal'; readonly src: [string] };

// A variable font from `node_modules`, so that no page asks another host for one.
function variants(file: string): [Variant] {
  const src = `./node_modules/@fontsource-variable/${file}/files/${file}-latin-wght-normal.woff2`;
  return [{ weight: '100 900', style: 'normal', src: [src] }];
}

export default defineConfig({
  site: 'https://ikrbasak.github.io',
  base: '/lyen',
  // GitHub Pages sends `/page` to `/page/` itself, so both are fine.
  trailingSlash: 'ignore',
  build: { format: 'directory' },
  // It cannot do any other redirect, so each of these is a page that leads on.
  redirects,
  // The pages are only files, so GitHub Pages can serve them.
  output: 'static',
  fonts: [
    {
      name: 'Hanken Grotesk',
      cssVariable: '--font-text',
      provider: fontProviders.local(),
      fallbacks: ['sans-serif'],
      options: { variants: variants('hanken-grotesk') },
    },
    {
      name: 'JetBrains Mono',
      cssVariable: '--font-code',
      provider: fontProviders.local(),
      fallbacks: ['monospace'],
      options: { variants: variants('jetbrains-mono') },
    },
  ],
  // The server for writing does not read the plugins of workers, and the build reads only those.
  vite: { plugins: [browser()], worker: { format: 'es', plugins: () => [browser()] } },
  integrations: [
    home(),
    starlight({
      title: 'Lyen',
      description:
        'A TypeScript framework for AI agents and workflows, whose tools declare the clients they need.',
      logo: { src: '#src/assets/logo-dark.svg', replacesTitle: true },
      favicon: '/favicon.svg',
      // Titles and the `words` of a guide count most, so that the search finds what a page is about and
      // not each page that mentions it.
      pagefind: {
        ranking: { metaWeights: { title: 3, words: 8 }, termFrequency: 0.5, pageLength: 0.3 },
      },
      social: [{ icon: 'github', label: 'GitHub', href: 'https://github.com/ikrbasak/lyen' }],
      editLink: { baseUrl: 'https://github.com/ikrbasak/lyen/edit/alpha/site/' },
      customCss: ['#src/styles/theme.css', '#src/styles/flow.css'],
      components: {
        Footer: '#src/components/Footer.astro',
        Head: '#src/components/Head.astro',
        Header: '#src/components/Header.astro',
        MobileMenuFooter: '#src/components/MobileMenuFooter.astro',
        MarkdownContent: '#src/components/MarkdownContent.astro',
        PageTitle: '#src/components/PageTitle.astro',
        Pagination: '#src/components/Pagination.astro',
        SiteTitle: '#src/components/SiteTitle.astro',
        Sidebar: '#src/components/Sidebar.astro',
        // It is always dark, which `<html>` already says.
        ThemeProvider: '#src/components/Empty.astro',
        ThemeSelect: '#src/components/Empty.astro',
      },
      routeMiddleware: '#src/route',
      expressiveCode: {
        themes: ['vitesse-dark'],
        plugins: [types()],
        styleOverrides: {
          borderRadius: '0.5rem',
          borderColor: 'var(--line)',
          codeBackground: 'var(--panel)',
          codeFontFamily: 'var(--sl-font-mono)',
          codeFontSize: '0.8438rem',
          codeLineHeight: '1.7',
          frames: {
            frameBoxShadowCssValue: 'none',
            editorTabBarBackground: 'var(--panel)',
            editorActiveTabBackground: 'var(--panel)',
            editorActiveTabIndicatorTopColor: 'transparent',
            editorActiveTabIndicatorBottomColor: 'var(--sl-color-accent)',
            editorTabBarBorderBottomColor: 'var(--line)',
            terminalBackground: 'var(--panel)',
            terminalTitlebarBackground: 'var(--panel)',
            terminalTitlebarBorderBottomColor: 'var(--line)',
          },
        },
      },
      sidebar: sections.map(({ label, items }) => ({ label, items })),
    }),
  ],
});
