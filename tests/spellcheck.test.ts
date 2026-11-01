import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ArchEmailEditor } from '../src/editor';
import {
  isSpelledCorrectly,
  getSpellingSuggestions,
  highlightSpellingErrors,
  addCustomSpellingWords,
  addWordToWorkspace,
  getWorkspaceWords,
  clearWorkspaceWords,
  ignoreSpellingWord,
  getIgnoredWords,
  clearIgnoredWords,
  STORAGE_KEY_WORKSPACE_WORDS
} from '../src/engine/spellcheck';

describe('Spellcheck Configuration & Runtime API', () => {
  let container: HTMLDivElement;
  let editor: ArchEmailEditor | null = null;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    editor?.destroy();
    editor = null;
    container.remove();
  });

  it('defaults to disabled spellcheck (spellcheck="false") when no option is provided', () => {
    editor = ArchEmailEditor.create(container);
    expect(editor.isSpellcheckEnabled()).toBe(false);

    const iframe = container.querySelector<HTMLIFrameElement>('.arch-canvas-iframe');
    const doc = iframe?.contentDocument;
    expect(doc).toBeTruthy();
    expect(iframe?.getAttribute('spellcheck')).toBeNull();
    expect(doc?.documentElement.getAttribute('spellcheck')).toBe('false');
    expect(doc?.body.getAttribute('spellcheck')).toBe('false');

    const editables = doc?.body.querySelectorAll('[contenteditable="true"]');
    expect(editables?.length).toBeGreaterThan(0);
    editables?.forEach((el) => {
      expect(el.getAttribute('spellcheck')).toBe('false');
    });
  });

  it('enables spellcheck when spellcheck: true is configured at initialization', () => {
    editor = ArchEmailEditor.create(container, { spellcheck: true });
    expect(editor.isSpellcheckEnabled()).toBe(true);

    const iframe = container.querySelector<HTMLIFrameElement>('.arch-canvas-iframe');
    const doc = iframe?.contentDocument;
    expect(doc).toBeTruthy();
    expect(iframe?.getAttribute('spellcheck')).toBe('true');
    expect(doc?.documentElement.getAttribute('lang')).toBe('en');
    expect(doc?.documentElement.getAttribute('spellcheck')).toBe('true');
    expect(doc?.body.getAttribute('spellcheck')).toBe('true');
    expect(doc?.body.getAttribute('lang')).toBe('en');

    const editables = doc?.body.querySelectorAll('[contenteditable="true"]');
    expect(editables?.length).toBeGreaterThan(0);
    editables?.forEach((el) => {
      expect(el.getAttribute('spellcheck')).toBe('true');
      expect(el.getAttribute('lang')).toBe('en');
    });
  });

  it('dynamically toggles spellcheck on and off at runtime', () => {
    editor = ArchEmailEditor.create(container);
    expect(editor.isSpellcheckEnabled()).toBe(false);

    const iframe = container.querySelector<HTMLIFrameElement>('.arch-canvas-iframe');
    const doc = iframe?.contentDocument;
    expect(doc).toBeTruthy();

    editor.setSpellcheck(true);
    expect(editor.isSpellcheckEnabled()).toBe(true);
    expect(iframe?.getAttribute('spellcheck')).toBe('true');
    expect(doc?.documentElement.getAttribute('lang')).toBe('en');
    expect(doc?.documentElement.getAttribute('spellcheck')).toBe('true');
    expect(doc?.body.getAttribute('spellcheck')).toBe('true');
    expect(doc?.body.getAttribute('lang')).toBe('en');

    let editables = doc?.body.querySelectorAll('[contenteditable="true"]');
    editables?.forEach((el) => {
      expect(el.getAttribute('spellcheck')).toBe('true');
      expect(el.getAttribute('lang')).toBe('en');
    });

    editor.setSpellcheck(false);
    expect(editor.isSpellcheckEnabled()).toBe(false);
    expect(iframe?.getAttribute('spellcheck')).toBeNull();
    expect(doc?.documentElement.getAttribute('spellcheck')).toBe('false');
    expect(doc?.body.getAttribute('spellcheck')).toBe('false');
    editables = doc?.body.querySelectorAll('[contenteditable="true"]');
    editables?.forEach((el) => {
      expect(el.getAttribute('spellcheck')).toBe('false');
    });
  });

  it('ensures exported HTML never contains spellcheck attribute', () => {
    editor = ArchEmailEditor.create(container, { spellcheck: true });
    const html = editor.getHTML();
    expect(html).not.toContain('spellcheck="true"');
    expect(html).not.toContain('spellcheck="false"');
    expect(html).not.toContain('spellcheck=');
  });

  it('validates english words and suggestions using professional smart dictionary', () => {
    expect(isSpelledCorrectly('welcome')).toBe(true);
    expect(isSpelledCorrectly('wrold')).toBe(false);
    expect(isSpelledCorrectly('discount')).toBe(true);
    expect(isSpelledCorrectly('doscount')).toBe(false);

    const suggestions = getSpellingSuggestions('wrold');
    expect(suggestions).toContain('world');
  });

  it('correctly handles contractions with typographic curly apostrophes (e.g. Don’t, you’re)', () => {
    // Both standard ASCII and typographic/curly apostrophes should be recognized
    expect(isSpelledCorrectly("Don't")).toBe(true);
    expect(isSpelledCorrectly('Don’t')).toBe(true);
    expect(isSpelledCorrectly("don't")).toBe(true);
    expect(isSpelledCorrectly('don’t')).toBe(true);
    expect(isSpelledCorrectly("DON'T")).toBe(true);
    expect(isSpelledCorrectly('DON’T')).toBe(true);

    expect(isSpelledCorrectly("you're")).toBe(true);
    expect(isSpelledCorrectly('you’re')).toBe(true);
    expect(isSpelledCorrectly("they're")).toBe(true);
    expect(isSpelledCorrectly('they’re')).toBe(true);
    expect(isSpelledCorrectly("it's")).toBe(true);
    expect(isSpelledCorrectly('it’s')).toBe(true);
    expect(isSpelledCorrectly("won't")).toBe(true);
    expect(isSpelledCorrectly('won’t')).toBe(true);
  });

  it('correctly validates "those" in all casings and ranks "those" as #1 suggestion for "thoes"', () => {
    expect(isSpelledCorrectly('those')).toBe(true);
    expect(isSpelledCorrectly('Those')).toBe(true);
    expect(isSpelledCorrectly('THOSE')).toBe(true);

    expect(isSpelledCorrectly('thoes')).toBe(false);
    expect(isSpelledCorrectly('Thoes')).toBe(false);

    // Smart Damerau-Levenshtein transposition ranking should put "those" first!
    const suggs = getSpellingSuggestions('thoes');
    expect(suggs.length).toBeGreaterThan(0);
    expect(suggs[0]).toBe('those');

    const titleSuggs = getSpellingSuggestions('Thoes');
    expect(titleSuggs[0]).toBe('Those');
  });

  it('correctly flags "you\'r" as misspelled and provides "you\'re" and "your" as top suggestions', () => {
    expect(isSpelledCorrectly("you'r")).toBe(false);
    expect(isSpelledCorrectly('your')).toBe(true);
    expect(isSpelledCorrectly("you're")).toBe(true);

    const suggs = getSpellingSuggestions("you'r");
    expect(suggs).toContain("you're");
    expect(suggs).toContain('your');
  });

  it('accepts both British/Commonwealth and American English spellings (e.g. licence/license, colour/color)', () => {
    expect(isSpelledCorrectly('licence')).toBe(true);
    expect(isSpelledCorrectly('Licence')).toBe(true);
    expect(isSpelledCorrectly('license')).toBe(true);
    expect(isSpelledCorrectly('License')).toBe(true);

    expect(isSpelledCorrectly('colour')).toBe(true);
    expect(isSpelledCorrectly('color')).toBe(true);
    expect(isSpelledCorrectly('centre')).toBe(true);
    expect(isSpelledCorrectly('center')).toBe(true);
    expect(isSpelledCorrectly('favourite')).toBe(true);
    expect(isSpelledCorrectly('favorite')).toBe(true);
    expect(isSpelledCorrectly('programme')).toBe(true);
    expect(isSpelledCorrectly('program')).toBe(true);
    expect(isSpelledCorrectly('catalogue')).toBe(true);
    expect(isSpelledCorrectly('catalog')).toBe(true);
    expect(isSpelledCorrectly('travelled')).toBe(true);
    expect(isSpelledCorrectly('traveled')).toBe(true);
  });

  it('recognizes modern email marketing and digital terminology', () => {
    expect(isSpelledCorrectly('email')).toBe(true);
    expect(isSpelledCorrectly('emails')).toBe(true);
    expect(isSpelledCorrectly('newsletter')).toBe(true);
    expect(isSpelledCorrectly('unsubscribe')).toBe(true);
    expect(isSpelledCorrectly('ecommerce')).toBe(true);
    expect(isSpelledCorrectly('e-commerce')).toBe(true);
    expect(isSpelledCorrectly('deliverability')).toBe(true);
    expect(isSpelledCorrectly('checkout')).toBe(true);
    expect(isSpelledCorrectly('onboarding')).toBe(true);
    expect(isSpelledCorrectly('responsive')).toBe(true);
    expect(isSpelledCorrectly('preheader')).toBe(true);
  });

  it('supports custom words via addSpellingWords and editor options', () => {
    expect(isSpelledCorrectly('ArchMailCustomBrand')).toBe(false);
    addCustomSpellingWords(['ArchMailCustomBrand']);
    expect(isSpelledCorrectly('ArchMailCustomBrand')).toBe(true);

    editor = ArchEmailEditor.create(container, {
      spellcheck: true,
      spellcheckWords: ['ShopifyPlusClient']
    });
    expect(editor.isSpelledCorrectly('ShopifyPlusClient')).toBe(true);
  });

  it('applies spellcheck highlights on document without corrupting DOM', () => {
    editor = ArchEmailEditor.create(container, { spellcheck: true });
    const iframe = container.querySelector<HTMLIFrameElement>('.arch-canvas-iframe');
    const doc = iframe?.contentDocument;
    expect(doc).toBeTruthy();

    // Verify highlighting runs cleanly
    expect(() => highlightSpellingErrors(doc || null)).not.toThrow();

    // Export remains clean
    const html = editor.getHTML();
    expect(html).not.toContain('arch-spellcheck');
  });

  it('toggles spellcheck on and off by clicking the canvas toolbar spellcheck button', () => {
    editor = ArchEmailEditor.create(container);
    const spellBtn = container.querySelector<HTMLButtonElement>('.arch-btn--spellcheck');
    expect(spellBtn).toBeTruthy();
    expect(spellBtn?.classList.contains('is-active')).toBe(false);
    expect(spellBtn?.getAttribute('aria-pressed')).toBe('false');
    expect(editor.isSpellcheckEnabled()).toBe(false);

    spellBtn!.click();
    expect(editor.isSpellcheckEnabled()).toBe(true);
    expect(spellBtn?.classList.contains('is-active')).toBe(true);
    expect(spellBtn?.getAttribute('aria-pressed')).toBe('true');

    spellBtn!.click();
    expect(editor.isSpellcheckEnabled()).toBe(false);
    expect(spellBtn?.classList.contains('is-active')).toBe(false);
    expect(spellBtn?.getAttribute('aria-pressed')).toBe('false');
  });

    it('renders interactive horizontal word bar with [ Correct Word ... ] and dropdown options', () => {
    editor = ArchEmailEditor.create(container, { spellcheck: true });
    const iframe = container.querySelector<HTMLIFrameElement>('.arch-canvas-iframe');
    const doc = iframe?.contentDocument;
    expect(doc).toBeTruthy();

    const canvas = (editor as any).canvas;
    expect(canvas).toBeTruthy();

    const p = doc!.createElement('p');
    p.textContent = 'Look at thoes items';
    doc!.body.appendChild(p);

    const textNode = p.firstChild!;
    const range = doc!.createRange();
    range.setStart(textNode, 8); // 'thoes' starts at index 8
    range.setEnd(textNode, 13);

    canvas.showSpellcheckPopover(
      {
        word: 'thoes',
        suggestions: ['those', 'shoes', 'thees'],
        range
      },
      doc!
    );

    const bar = container.querySelector('.arch-spellcheck-bar');
    expect(bar).toBeTruthy();

    // Top horizontal suggestion button [ those ]
    const topWordBtn = bar?.querySelector<HTMLButtonElement>('.arch-spellcheck-word-btn');
    expect(topWordBtn).toBeTruthy();
    expect(topWordBtn?.textContent?.trim()).toBe('those');

    // More dropdown button [...]
    const moreBtn = bar?.querySelector<HTMLButtonElement>('.arch-spellcheck-more-btn');
    expect(moreBtn).toBeTruthy();

    const dropdown = bar?.querySelector<HTMLElement>('.arch-spellcheck-dropdown-menu');
    expect(dropdown).toBeTruthy();
    expect(dropdown?.style.display).toBe('none');

    // Click ... dropdown button
    moreBtn?.click();
    expect(dropdown?.style.display).toBe('flex');

    // Dropdown contains "Add to workspace" and "Ignore"
    const workspaceBtn = dropdown?.querySelector<HTMLButtonElement>('.arch-spellcheck-btn--workspace');
    expect(workspaceBtn).toBeTruthy();
    expect(workspaceBtn?.textContent).toContain('Add to workspace');

    const ignoreBtn = dropdown?.querySelector<HTMLButtonElement>('.arch-spellcheck-btn--ignore');
    expect(ignoreBtn).toBeTruthy();
    expect(ignoreBtn?.textContent).toContain('Ignore');

    // Click top suggestion 'those'
    topWordBtn?.click();

    expect(p.textContent).toBe('Look at those items');
    // Bar is dismissed after replacement
    expect(container.querySelector('.arch-spellcheck-bar')).toBeNull();
  });

  it('persists "Add to workspace" and "Ignore" words using browser storage', () => {
    clearWorkspaceWords();
    clearIgnoredWords();
    window.localStorage.removeItem(STORAGE_KEY_WORKSPACE_WORDS);

    expect(isSpelledCorrectly('ArchWorkspaceCustomTerm')).toBe(false);

    // Add to workspace
    addWordToWorkspace('ArchWorkspaceCustomTerm');
    expect(isSpelledCorrectly('ArchWorkspaceCustomTerm')).toBe(true);

    // Verify written to localStorage
    const stored = window.localStorage.getItem(STORAGE_KEY_WORKSPACE_WORDS);
    expect(stored).toBeTruthy();
    expect(JSON.parse(stored!)).toContain('ArchWorkspaceCustomTerm');

    // Verify getWorkspaceWords() includes it
    expect(getWorkspaceWords()).toContain('ArchWorkspaceCustomTerm');

    // Test Ignore option with browser storage
    expect(isSpelledCorrectly('TemporaryIgnoredJargon')).toBe(false);
    ignoreSpellingWord('TemporaryIgnoredJargon');
    expect(isSpelledCorrectly('TemporaryIgnoredJargon')).toBe(true);
    expect(getIgnoredWords()).toContain('temporaryignoredjargon');

    // Verify editor instance methods
    editor = ArchEmailEditor.create(container, { spellcheck: true });
    expect(editor.getWorkspaceWords()).toContain('ArchWorkspaceCustomTerm');
    expect(editor.isSpelledCorrectly('ArchWorkspaceCustomTerm')).toBe(true);

    editor.addWordToWorkspace('BrandNewStoredWord');
    expect(editor.isSpelledCorrectly('BrandNewStoredWord')).toBe(true);
    expect(window.localStorage.getItem(STORAGE_KEY_WORKSPACE_WORDS)).toContain('BrandNewStoredWord');
  });
});
