import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ArchEmailEditor } from '../src/editor';
import { DEFAULT_PREBUILT_SECTIONS, getDefaultSections } from '../src/engine/sections';
import { PrebuiltSection } from '../src/types';

describe('Prebuilt Sections Library & Sections Tab', () => {
  let container: HTMLDivElement;

  const sampleSections: PrebuiltSection[] = [
    {
      id: 'header-brand-nav',
      name: 'Logo & Navigation',
      category: 'Header',
      description: 'Header with brand logo on the left and quick navigation links on the right.',
      thumbnail: '<svg viewBox="0 0 160 80"><rect width="160" height="80" fill="#f8fafc"/></svg>',
      html: '<table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" class="row arch-section-header"><tr><td>Header Content</td></tr></table>'
    },
    {
      id: 'hero-banner',
      name: 'Hero Banner',
      category: 'Hero',
      description: 'Hero banner section with title and CTA.',
      thumbnail: '<svg viewBox="0 0 160 80"><rect width="160" height="80" fill="#f8fafc"/></svg>',
      html: '<table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" class="row arch-section-hero"><tr><td>Hero Content</td></tr></table>'
    },
    {
      id: 'footer-unsubscribe',
      name: 'Standard Footer & Unsubscribe',
      category: 'Footer',
      description: 'Legal compliance footer with unsubscribe links.',
      thumbnail: '<svg viewBox="0 0 160 80"><rect width="160" height="80" fill="#f8fafc"/></svg>',
      html: '<table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" class="row arch-section-footer"><tr><td>Footer Content</td></tr></table>'
    }
  ];

  beforeEach(() => {
    container = document.createElement('div');
    container.id = 'sections-test-container';
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
  });

  it('provides an empty default library of prebuilt sections', () => {
    const sections = getDefaultSections();
    expect(sections).toEqual([]);
    expect(DEFAULT_PREBUILT_SECTIONS).toEqual([]);
  });

  it('renders the SECTIONS tab in right sidebar with Lucide icon and text', () => {
    const editor = ArchEmailEditor.create(container);
    const sectionsTabBtn = container.querySelector<HTMLButtonElement>('[data-tab="sections"]');

    expect(sectionsTabBtn).toBeTruthy();
    expect(sectionsTabBtn?.textContent?.trim().toUpperCase()).toContain('SECTIONS');
    expect(sectionsTabBtn?.querySelector('svg')).toBeTruthy();

    editor.destroy();
  });

  it('supports activating the tab via either "sections" or "rows" alias', () => {
    const editor = ArchEmailEditor.create(container);
    const rightPanel = (editor as any).rightPanel;

    rightPanel.setActiveTab('sections');
    expect(rightPanel.getActiveTab()).toBe('sections');

    rightPanel.setActiveTab('rows');
    expect(rightPanel.getActiveTab()).toBe('sections');

    editor.destroy();
  });

  it('renders empty state when no sections are provided', () => {
    const editor = ArchEmailEditor.create(container);
    const catalogEl = container.querySelector('#arch-sections-catalog');
    const categorySelect = container.querySelector<HTMLSelectElement>('#sel-section-category');

    expect(catalogEl).toBeTruthy();
    expect(categorySelect).toBeTruthy();

    const cards = catalogEl?.querySelectorAll('.arch-section-card');
    expect(cards?.length).toBe(0);
    expect(catalogEl?.querySelector('.arch-sections-empty-state')).toBeTruthy();

    editor.destroy();
  });

  it('renders section cards and dynamic category dropdown when sections are provided', () => {
    const editor = ArchEmailEditor.create(container, {
      sections: sampleSections
    });
    const catalogEl = container.querySelector('#arch-sections-catalog');
    const categorySelect = container.querySelector<HTMLSelectElement>('#sel-section-category');

    expect(catalogEl).toBeTruthy();
    expect(categorySelect).toBeTruthy();

    const cards = catalogEl?.querySelectorAll('.arch-section-card');
    expect(cards?.length).toBe(sampleSections.length);

    // Dropdown contains All Categories and specific categories
    const optionValues = Array.from(categorySelect?.options || []).map((o) => o.value);
    expect(optionValues).toContain('all');
    expect(optionValues).toContain('Header');
    expect(optionValues).toContain('Hero');
    expect(optionValues).toContain('Footer');

    editor.destroy();
  });

  it('filters sections when a specific category is selected', () => {
    const editor = ArchEmailEditor.create(container, {
      sections: sampleSections
    });
    const categorySelect = container.querySelector<HTMLSelectElement>('#sel-section-category')!;

    // Select 'Header'
    categorySelect.value = 'Header';
    categorySelect.dispatchEvent(new Event('change'));

    const catalogEl = container.querySelector('#arch-sections-catalog')!;
    const cards = catalogEl.querySelectorAll('.arch-section-card');
    expect(cards.length).toBe(1);

    cards.forEach((card) => {
      const badge = card.querySelector('.arch-section-badge');
      expect(badge?.textContent).toBe('Header');
    });

    // Empty rows are NOT in the sections catalog
    const emptyRowBtns = catalogEl.querySelectorAll('[data-row-layout]');
    expect(emptyRowBtns.length).toBe(0);

    editor.destroy();
  });

  it('does not render search input in sections header controls, rendering category selector cleanly', () => {
    const editor = ArchEmailEditor.create(container, {
      sections: sampleSections
    });
    const searchInput = container.querySelector('#arch-sections-search-input');
    expect(searchInput).toBeNull();

    const categorySelect = container.querySelector<HTMLSelectElement>('#sel-section-category');
    expect(categorySelect).toBeTruthy();

    editor.destroy();
  });

  it('inserts section HTML into email canvas when a section card is clicked', () => {
    const editor = ArchEmailEditor.create(container, {
      sections: sampleSections
    });
    const catalogEl = container.querySelector('#arch-sections-catalog')!;
    const firstCard = catalogEl.querySelector<HTMLElement>('.arch-section-card')!;
    const sectionId = firstCard.getAttribute('data-section-id');
    const expectedSection = editor.getSectionById(sectionId!);

    expect(expectedSection).toBeTruthy();

    // Click card
    firstCard.click();

    const html = editor.getHTML();
    expect(html).toContain('arch-section-header');

    editor.destroy();
  });

  it('accepts customSections via EditorOptions and merges with base sections', () => {
    const customSection: PrebuiltSection = {
      id: 'custom-pricing-table',
      name: 'Tiered Pricing Table',
      category: 'Pricing',
      thumbnail: '<svg><rect/></svg>',
      html: '<table role="presentation" class="row arch-pricing-row"><tr><td>Custom Pricing $99</td></tr></table>'
    };

    const editor = ArchEmailEditor.create(container, {
      customSections: [customSection]
    });

    const sections = editor.getSections();
    expect(sections.some((s) => s.id === 'custom-pricing-table')).toBe(true);

    const categorySelect = container.querySelector<HTMLSelectElement>('#sel-section-category');
    const optionValues = Array.from(categorySelect?.options || []).map((o) => o.value);
    expect(optionValues).toContain('Pricing');

    // Click custom section card
    const customCard = container.querySelector<HTMLElement>('[data-section-id="custom-pricing-table"]')!;
    expect(customCard).toBeTruthy();
    customCard.click();

    expect(editor.getHTML()).toContain('Custom Pricing $99');

    editor.destroy();
  }, 15000);

  it('allows overriding all sections via EditorOptions.sections', () => {
    const singleSection: PrebuiltSection = {
      id: 'exclusive-hero',
      name: 'Exclusive Brand Hero',
      category: 'Branding',
      html: '<table role="presentation" class="row arch-exclusive"><tr><td>Exclusive Hero</td></tr></table>'
    };

    const editor = ArchEmailEditor.create(container, {
      sections: [singleSection]
    });

    const sections = editor.getSections();
    expect(sections.length).toBe(1);
    expect(sections[0].id).toBe('exclusive-hero');

    const cards = container.querySelectorAll('.arch-section-card');
    expect(cards.length).toBe(1);

    editor.destroy();
  });

  it('dynamically manages sections via addSection, removeSection, and setSections methods', () => {
    const editor = ArchEmailEditor.create(container);
    const initialCount = editor.getSections().length;

    // 1. addSection
    const newSection: PrebuiltSection = {
      id: 'dyn-cta-1',
      name: 'Flash Sale CTA',
      category: 'Promotions',
      html: '<table role="presentation" class="row arch-flash-sale"><tr><td>50% OFF FLASH SALE</td></tr></table>'
    };
    editor.addSection(newSection);

    expect(editor.getSections().length).toBe(initialCount + 1);
    expect(editor.getSectionById('dyn-cta-1')).toBeDefined();
    expect(container.querySelector('[data-section-id="dyn-cta-1"]')).toBeTruthy();

    // 2. removeSection
    editor.removeSection('dyn-cta-1');
    expect(editor.getSections().length).toBe(initialCount);
    expect(editor.getSectionById('dyn-cta-1')).toBeUndefined();
    expect(container.querySelector('[data-section-id="dyn-cta-1"]')).toBeNull();

    // 3. setSections
    const resetSections: PrebuiltSection[] = [
      {
        id: 'simple-banner',
        name: 'Simple Banner',
        category: 'Banner',
        html: '<table role="presentation" class="row"><tr><td>Hello World Banner</td></tr></table>'
      }
    ];
    editor.setSections(resetSections);

    // Also verify section drop on single-cell and multi-column rows never creates extra columns
    const dropHost = document.createElement('div');
    document.body.appendChild(dropHost);
    const dropEditor = ArchEmailEditor.create(dropHost, {
      sections: [
        {
          id: 'header-brand-nav',
          name: 'Header Nav',
          category: 'Header',
          html: '<table role="presentation" width="100%" class="row arch-section-header"><tbody><tr><td>Header Nav</td></tr></tbody></table>'
        },
        {
          id: 'features-2col',
          name: 'Features 2 Col',
          category: 'Features',
          html: '<table role="presentation" width="100%" class="row arch-section-features"><tbody><tr><td>Features</td></tr></tbody></table>'
        }
      ]
    });
    dropEditor.loadHTML(`
        <table role="presentation" width="100%" class="nl-container">
          <tbody>
            <tr>
              <td align="center">
                <table role="presentation" width="100%" class="row existing-hero">
                  <tbody>
                    <tr>
                      <td align="center">
                        <table role="presentation" width="600" class="container">
                          <tbody>
                            <tr>
                              <td class="hero-single-cell"><p id="hero-copy">Cleo here.</p></td>
                            </tr>
                          </tbody>
                        </table>
                      </td>
                    </tr>
                  </tbody>
                </table>
                <table role="presentation" width="100%" class="row existing-2col">
                  <tbody>
                    <tr>
                      <td align="center">
                        <table role="presentation" width="600" class="row-content">
                          <tbody>
                            <tr>
                              <td class="column" width="50%"><p id="col1-copy">Left</p></td>
                              <td class="column" width="50%"><p id="col2-copy">Right</p></td>
                            </tr>
                          </tbody>
                        </table>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </td>
            </tr>
          </tbody>
        </table>
      `);
    const canvas = (dropEditor as any).canvas;
    const ifrDoc = canvas.iframe.contentDocument as Document;

    const heroCopy = ifrDoc.getElementById('hero-copy') as HTMLElement;
    canvas.updateDropTargetForElement(heroCopy, 100, 20);
    canvas.executeDrop('section:header-brand-nav');
    expect((ifrDoc.querySelector('.hero-single-cell')?.parentElement as HTMLElement).children.length).toBe(1);

    const col1Copy = ifrDoc.getElementById('col1-copy') as HTMLElement;
    canvas.updateDropTargetForElement(col1Copy, 100, 120);
    canvas.executeDrop('section:features-2col');
    expect((ifrDoc.querySelector('.existing-2col .row-content tr') as HTMLElement).children.length).toBe(2);
    expect(ifrDoc.querySelector('.existing-2col td.column table.row')).toBeNull();
    expect(ifrDoc.querySelectorAll('table.nl-container > tbody > tr > td > table.row').length).toBe(4);

    dropEditor.destroy();
    dropHost.remove();

    expect(editor.getSections().length).toBe(1);
    expect(container.querySelectorAll('.arch-section-card').length).toBe(1);

    editor.destroy();
  });

  it('renders image thumbnails properly when a section thumbnail is an image URL', () => {
    const editor = ArchEmailEditor.create(container);
    editor.addSection({
      id: 'image-thumb-section',
      name: 'Image Thumb Section',
      category: 'Promo',
      thumbnail: 'https://images.unsplash.com/photo-12345?w=300',
      html: '<table role="presentation" class="row"><tr><td>Promo</td></tr></table>'
    });

    const card = container.querySelector('[data-section-id="image-thumb-section"]');
    expect(card).toBeTruthy();
    const img = card?.querySelector('.arch-section-preview img');
    expect(img).toBeTruthy();
    expect(img?.getAttribute('src')).toBe('https://images.unsplash.com/photo-12345?w=300');

    editor.destroy();
  });

  it('provides a "Clear filters" button in empty state and resets category on click', () => {
    const editor = ArchEmailEditor.create(container, {
      sections: sampleSections
    });
    const rightPanel = (editor as any).rightPanel;
    (rightPanel as any).selectedCategory = 'NonExistentCategory';
    (rightPanel as any).renderSectionsCatalog();

    const clearBtn = container.querySelector<HTMLButtonElement>('#btn-clear-section-filters');
    expect(clearBtn).toBeTruthy();

    clearBtn?.click();

    const categorySelect = container.querySelector<HTMLSelectElement>('#sel-section-category');
    expect(categorySelect?.value).toBe('all');
    const cards = container.querySelectorAll('.arch-section-card');
    expect(cards.length).toBe(sampleSections.length);

    editor.destroy();
  });

  describe('Directory Path Sections Loader (sectionsPath)', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('loads sections catalog from sectionsPath on initialization', async () => {
      const mockManifest = [
        {
          id: 'remote-header',
          name: 'Remote Header',
          category: 'Header',
          folder: 'header_one',
          description: 'A header loaded over HTTP',
          thumbnail: 'thumb.svg'
        },
        {
          id: 'remote-hero',
          name: 'Remote Hero',
          category: 'Hero',
          folder: 'hero_one',
          description: 'A hero loaded over HTTP'
        }
      ];

      vi.stubGlobal('fetch', vi.fn(async (url: string) => {
        if (url === '/custom/sections/sections.json') {
          return new Response(JSON.stringify(mockManifest), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return new Response('Not found', { status: 404 });
      }));

      const editor = ArchEmailEditor.create(container, {
        sectionsPath: '/custom/sections'
      });

      // Wait for manifest to resolve
      await vi.waitFor(() => {
        expect(editor.getSections().length).toBe(2);
      });

      const sections = editor.getSections();
      expect(sections[0].id).toBe('remote-header');
      expect(sections[0].folder).toBe('header_one');
      expect(sections[0].thumbnail).toBe('/custom/sections/header_one/thumb.svg');
      expect(sections[1].id).toBe('remote-hero');

      const card = container.querySelector('[data-section-id="remote-header"]');
      expect(card).toBeTruthy();

      editor.destroy();
    });

    it('lazily fetches and sanitizes index.html when a section card is clicked', async () => {
      const mockManifest = [
        {
          id: 'lazy-section',
          name: 'Lazy Section',
          category: 'CTA',
          folder: 'cta_one'
        }
      ];

      const htmlWithScript = `<table role="presentation" class="row arch-lazy-cta"><tr><td>Click Here<script>alert("xss")</script></td></tr></table>`;

      vi.stubGlobal('fetch', vi.fn(async (url: string) => {
        if (url === '/api/sections/sections.json') {
          return new Response(JSON.stringify(mockManifest), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (url === '/api/sections/cta_one/index.html') {
          return new Response(htmlWithScript, { status: 200, headers: { 'Content-Type': 'text/html' } });
        }
        return new Response('Not found', { status: 404 });
      }));

      const editor = ArchEmailEditor.create(container, {
        sectionsPath: '/api/sections'
      });

      await vi.waitFor(() => {
        expect(editor.getSections().length).toBe(1);
      });

      const card = container.querySelector<HTMLElement>('[data-section-id="lazy-section"]')!;
      expect(card).toBeTruthy();

      card.click();

      await vi.waitFor(() => {
        const emailHtml = editor.getHTML();
        expect(emailHtml).toContain('arch-lazy-cta');
        expect(emailHtml).toContain('Click Here');
        // Verify script tag was stripped by sanitizer
        expect(emailHtml).not.toContain('<script');
      });

      editor.destroy();
    });

    it('supports loading sections via editor.loadSectionsFromPath at runtime', async () => {
      const mockManifest = [
        {
          id: 'runtime-sec',
          name: 'Runtime Section',
          category: 'Promos',
          folder: 'promo_sec'
        }
      ];

      vi.stubGlobal('fetch', vi.fn(async (url: string) => {
        if (url === 'https://cdn.example.com/sections/sections.json') {
          return new Response(JSON.stringify(mockManifest), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return new Response('Not found', { status: 404 });
      }));

      const editor = ArchEmailEditor.create(container);
      expect(editor.getSections().length).toBe(0);

      const loaded = await editor.loadSectionsFromPath('https://cdn.example.com/sections');
      expect(loaded.length).toBe(1);
      expect(loaded[0].id).toBe('runtime-sec');
      expect(container.querySelector('[data-section-id="runtime-sec"]')).toBeTruthy();

      editor.destroy();
    });

    it('renders dynamic scaled live preview iframe with 680px desktop base without max-height clamping', () => {
      const editor = ArchEmailEditor.create(container, {
        sections: [
          {
            id: 'tall-invoice-section',
            name: 'Tall Invoice Section',
            category: 'Invoice',
            html: '<table role="presentation" width="100%" class="row" style="height: 600px;"><tr><td class="column" width="50%">Col A</td><td class="column" width="50%">Col B</td></tr></table>'
          }
        ]
      });

      const card = container.querySelector('[data-section-id="tall-invoice-section"]');
      expect(card).toBeTruthy();
      const iframe = card?.querySelector<HTMLIFrameElement>('.arch-section-preview-frame');
      expect(iframe).toBeTruthy();
      expect(iframe?.style.width).toBe('680px');
      expect(iframe?.style.transformOrigin).toBe('0 0');

      editor.destroy();
    });

    it('adapts card heights dynamically so different sections have different individual heights', () => {
      const editor = ArchEmailEditor.create(container, {
        sections: [
          {
            id: 'short-section',
            name: 'Short Header Section',
            category: 'Header',
            html: '<table role="presentation" width="100%"><tr><td>Short</td></tr></table>'
          },
          {
            id: 'tall-section',
            name: 'Tall Table Section',
            category: 'Tables',
            html: '<table role="presentation" width="100%" style="height: 500px;"><tr><td>Tall Content</td></tr></table>'
          }
        ]
      });

      const shortPreview = container.querySelector<HTMLElement>('[data-preview-id="short-section"]')!;
      const tallPreview = container.querySelector<HTMLElement>('[data-preview-id="tall-section"]')!;
      expect(shortPreview).toBeTruthy();
      expect(tallPreview).toBeTruthy();

      // Dispatch simulated resize postMessage for tall-section
      window.dispatchEvent(new MessageEvent('message', {
        data: {
          type: 'arch-section-preview-resize',
          sectionId: 'tall-section',
          naturalHeight: 500
        }
      }));

      // Dispatch simulated resize postMessage for short-section
      window.dispatchEvent(new MessageEvent('message', {
        data: {
          type: 'arch-section-preview-resize',
          sectionId: 'short-section',
          naturalHeight: 80
        }
      }));

      const shortHeight = parseInt(shortPreview.style.height || '0', 10);
      const tallHeight = parseInt(tallPreview.style.height || '0', 10);
      expect(tallHeight).toBeGreaterThan(shortHeight);

      editor.destroy();
    });
  });
});
