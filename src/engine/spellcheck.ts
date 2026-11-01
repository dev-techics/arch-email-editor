import nspell from 'nspell';
import aff from './dictionaries/en_US.aff?raw';
import dic from './dictionaries/en_US.dic?raw';
import { BRITISH_WORDS, DIGITAL_TERMS, HIGH_FREQUENCY_WORDS } from './dictionaries/wordlists';

interface SpellingErrorEntry {
  word: string;
  range: Range;
  node: Node;
  startOffset: number;
  endOffset: number;
}

let spellInstance: any = null;
const customWords = new Set<string>();
const ignoredWords = new Set<string>();

export const STORAGE_KEY_WORKSPACE_WORDS = 'arch_spellcheck_workspace_words';
export const STORAGE_KEY_IGNORED_WORDS = 'arch_spellcheck_ignored_words';

function safeGetStorage(type: 'local' | 'session'): Storage | null {
  try {
    if (typeof window !== 'undefined' && window[type === 'local' ? 'localStorage' : 'sessionStorage']) {
      return window[type === 'local' ? 'localStorage' : 'sessionStorage'];
    }
  } catch {
    // Return null in restricted iframes or when storage is blocked
  }
  return null;
}

/**
 * Normalizes quotes and typographic/smart apostrophes to standard ASCII apostrophe.
 */
export function normalizeWord(word: string): string {
  if (!word) return '';
  return word.replace(/[\u2018\u2019\u201B\u2032`]/g, "'").trim();
}

let storageInitialized = false;

function initPersistedStorage(): void {
  if (storageInitialized) return;
  storageInitialized = true;

  const local = safeGetStorage('local');
  if (local) {
    try {
      const raw = local.getItem(STORAGE_KEY_WORKSPACE_WORDS);
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) {
          for (const w of arr) {
            if (typeof w === 'string') {
              const norm = normalizeWord(w);
              customWords.add(norm.toLowerCase());
              if (spellInstance) spellInstance.add(norm);
            }
          }
        }
      }
    } catch {
      // ignore JSON parse error
    }
  }

  const session = safeGetStorage('session') || safeGetStorage('local');
  if (session) {
    try {
      const raw = session.getItem(STORAGE_KEY_IGNORED_WORDS);
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) {
          for (const w of arr) {
            if (typeof w === 'string') {
              ignoredWords.add(normalizeWord(w).toLowerCase());
            }
          }
        }
      }
    } catch {
      // ignore JSON parse error
    }
  }
}

const highFrequencySet = new Set<string>(HIGH_FREQUENCY_WORDS.map((w) => w.toLowerCase()));

// Map of active spelling errors per document for fast click/caret lookup
const docErrorsMap = new WeakMap<Document, SpellingErrorEntry[]>();

/**
 * Lazily initializes and caches the nspell instance with comprehensive
 * US + UK/Commonwealth English and modern digital/email vocabulary.
 */
function getSpell(): any {
  initPersistedStorage();
  if (!spellInstance) {
    spellInstance = nspell(aff, dic);

    // Expand vocabulary with British & Commonwealth variations
    for (let i = 0; i < BRITISH_WORDS.length; i++) {
      spellInstance.add(BRITISH_WORDS[i]);
    }

    // Expand with digital, tech, and email marketing terminology
    for (let i = 0; i < DIGITAL_TERMS.length; i++) {
      spellInstance.add(DIGITAL_TERMS[i]);
    }

    // Include any custom words added before initialization
    for (const w of customWords) {
      spellInstance.add(w);
    }
  }
  return spellInstance;
}

/**
 * Calculates Damerau-Levenshtein distance with adjacent transposition cost.
 */
export function damerauLevenshtein(a: string, b: string): number {
  const al = a.length;
  const bl = b.length;
  if (!al) return bl;
  if (!bl) return al;

  const matrix: number[][] = Array.from({ length: al + 1 }, () => new Array(bl + 1).fill(0));
  for (let i = 0; i <= al; i++) matrix[i][0] = i;
  for (let j = 0; j <= bl; j++) matrix[0][j] = j;

  for (let i = 1; i <= al; i++) {
    for (let j = 1; j <= bl; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let min = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        min = Math.min(min, matrix[i - 2][j - 2] + 0.75); // adjacent transposition is highly likely in typing
      }
      matrix[i][j] = min;
    }
  }
  return matrix[al][bl];
}

/**
 * Adds a word to the persistent workspace dictionary (saved to browser localStorage).
 */
export function addWordToWorkspace(word: string): void {
  if (!word) return;
  initPersistedStorage();
  const norm = normalizeWord(word);
  customWords.add(norm.toLowerCase());
  const spell = getSpell();
  spell.add(norm);

  const storage = safeGetStorage('local');
  if (storage) {
    try {
      const raw = storage.getItem(STORAGE_KEY_WORKSPACE_WORDS);
      const existing: string[] = raw ? JSON.parse(raw) : [];
      if (!existing.map((w) => w.toLowerCase()).includes(norm.toLowerCase())) {
        existing.push(norm);
        storage.setItem(STORAGE_KEY_WORKSPACE_WORDS, JSON.stringify(existing));
      }
    } catch {
      // storage quota or permission error
    }
  }
}

/**
 * Adds custom words to the user dictionary session and persists them to localStorage.
 */
export function addCustomSpellingWords(words: string[], persist = true): void {
  initPersistedStorage();
  for (const w of words) {
    if (!w) continue;
    const norm = normalizeWord(w);
    customWords.add(norm.toLowerCase());
    if (spellInstance) {
      spellInstance.add(norm);
    }
    if (persist) {
      addWordToWorkspace(norm);
    }
  }
}

/**
 * Returns list of user-added custom words from memory and localStorage.
 */
export function getCustomSpellingWords(): string[] {
  initPersistedStorage();
  return Array.from(customWords);
}

/**
 * Returns list of words saved in browser localStorage workspace dictionary.
 */
export function getWorkspaceWords(): string[] {
  initPersistedStorage();
  const storage = safeGetStorage('local');
  if (storage) {
    try {
      const raw = storage.getItem(STORAGE_KEY_WORKSPACE_WORDS);
      if (raw) return JSON.parse(raw);
    } catch {}
  }
  return Array.from(customWords);
}

/**
 * Clears workspace words from browser localStorage and memory.
 */
export function clearWorkspaceWords(): void {
  customWords.clear();
  const storage = safeGetStorage('local');
  if (storage) {
    try {
      storage.removeItem(STORAGE_KEY_WORKSPACE_WORDS);
    } catch {}
  }
}

/**
 * Temporarily ignores a word for the current session/workspace (saved to browser storage).
 */
export function ignoreSpellingWord(word: string, persist = true): void {
  if (!word) return;
  initPersistedStorage();
  const norm = normalizeWord(word);
  ignoredWords.add(norm.toLowerCase());

  if (persist) {
    const storage = safeGetStorage('session') || safeGetStorage('local');
    if (storage) {
      try {
        const raw = storage.getItem(STORAGE_KEY_IGNORED_WORDS);
        const existing: string[] = raw ? JSON.parse(raw) : [];
        if (!existing.map((w) => w.toLowerCase()).includes(norm.toLowerCase())) {
          existing.push(norm);
          storage.setItem(STORAGE_KEY_IGNORED_WORDS, JSON.stringify(existing));
        }
      } catch {
        // storage quota or permission error
      }
    }
  }
}

/**
 * Returns list of ignored words.
 */
export function getIgnoredWords(): string[] {
  initPersistedStorage();
  return Array.from(ignoredWords);
}

/**
 * Clears ignored words from browser storage and memory.
 */
export function clearIgnoredWords(): void {
  ignoredWords.clear();
  const storage = safeGetStorage('session') || safeGetStorage('local');
  if (storage) {
    try {
      storage.removeItem(STORAGE_KEY_IGNORED_WORDS);
    } catch {}
  }
}

/**
 * Validates if a word is spelled correctly according to US + International
 * English, custom vocabulary, contractions, and modern digital terminology.
 */
export function isSpelledCorrectly(word: string): boolean {
  initPersistedStorage();
  if (!word || word.length <= 1) return true;

  // Purely numeric, hex codes, or technical tokens are considered valid
  if (/^\d+$/.test(word) || /^0x[0-9a-fA-F]+$/.test(word)) return true;

  const normalized = normalizeWord(word);
  const lower = normalized.toLowerCase();

  // Ignored or custom words
  if (customWords.has(lower) || ignoredWords.has(lower)) return true;

  const spell = getSpell();

  // Direct check
  if (spell.correct(normalized)) return true;

  // Case-insensitive check if uppercase or capitalized
  if (normalized !== lower && spell.correct(lower)) return true;

  // Contractions check with normalized apostrophe
  if (normalized.includes("'") && spell.correct(normalized)) return true;

  // Hyphenated compound words: check all subparts
  if (normalized.includes('-')) {
    const parts = normalized.split('-');
    if (parts.length > 1 && parts.every((p) => !p || isSpelledCorrectly(p))) {
      return true;
    }
  }

  return false;
}

/**
 * Returns intelligent, professionally ranked suggestions for a misspelled word.
 * Ranks by Damerau-Levenshtein distance, transposition probability, and word frequency.
 */
export function getSpellingSuggestions(word: string, limit = 5): string[] {
  if (!word) return [];
  const normalized = normalizeWord(word);
  if (isSpelledCorrectly(normalized)) return [];

  const lower = normalized.toLowerCase();
  const spell = getSpell();
  const candidates = new Set<string>();

  // 1. Raw Hunspell suggestions
  const raw: string[] = spell.suggest(normalized) || [];
  for (let i = 0; i < raw.length; i++) {
    candidates.add(raw[i]);
  }

  // 2. Specific frequent contractions without apostrophes
  const contractionMap: Record<string, string> = {
    dont: "don't",
    wont: "won't",
    cant: "can't",
    youre: "you're",
    theyre: "they're",
    were: "we're",
    ive: "I've",
    youll: "you'll",
    theyll: "they'll",
    shouldnt: "shouldn't",
    couldnt: "couldn't",
    wouldnt: "wouldn't",
    doesnt: "doesn't",
    didnt: "didn't",
    isnt: "isn't",
    arent: "aren't",
    wasnt: "wasn't",
    werent: "weren't",
    hasnt: "hasn't",
    havent: "haven't",
    hadnt: "hadn't"
  };
  if (!normalized.includes("'") && contractionMap[lower]) {
    candidates.add(contractionMap[lower]);
  }

  // 3. Typo with apostrophe in wrong place like "you'r"
  if (lower === "you'r") {
    candidates.add("you're");
    candidates.add("your");
  }

  // 4. Generate candidate transpositions (e.g. "thoes" -> "those", "teh" -> "the", "wrold" -> "world")
  for (let i = 0; i < lower.length - 1; i++) {
    const swapped = lower.slice(0, i) + lower[i + 1] + lower[i] + lower.slice(i + 2);
    if (spell.correct(swapped)) {
      candidates.add(swapped);
    }
  }

  // 5. Intelligent ranking
  const sorted = Array.from(candidates).sort((a, b) => {
    const aLower = a.toLowerCase();
    const bLower = b.toLowerCase();
    let scoreA = damerauLevenshtein(lower, aLower);
    let scoreB = damerauLevenshtein(lower, bLower);

    // Boost high frequency words (so "those" beats archaic "thees", "the" beats "ten")
    if (highFrequencySet.has(aLower)) scoreA -= 0.6;
    if (highFrequencySet.has(bLower)) scoreB -= 0.6;

    if (Math.abs(scoreA - scoreB) > 0.1) return scoreA - scoreB;

    // First letter match preference
    const sa = aLower[0] === lower[0] ? 0 : 1;
    const sb = bLower[0] === lower[0] ? 0 : 1;
    if (sa !== sb) return sa - sb;

    return Math.abs(a.length - lower.length) - Math.abs(b.length - lower.length);
  });

  // Preserve user capitalization style
  const isTitle = /^[A-Z][a-z]/.test(word);
  const isUpper = /^[A-Z0-9']+$/.test(word);

  const seen = new Set<string>();
  const results: string[] = [];

  for (const s of sorted) {
    let formatted = s;
    if (isUpper) {
      formatted = s.toUpperCase();
    } else if (isTitle) {
      formatted = s.charAt(0).toUpperCase() + s.slice(1);
    }
    const key = formatted.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      results.push(formatted);
      if (results.length >= limit) break;
    }
  }

  return results;
}

/**
 * Highlights misspelled words across all text nodes in the given document.
 * Uses CSS Custom Highlight API (zero DOM mutation).
 */
export function highlightSpellingErrors(doc: Document | null): void {
  if (!doc?.body) return;
  const win = (doc.defaultView || (typeof window !== 'undefined' ? window : null)) as any;
  const HighlightCtor = win?.Highlight || (typeof Highlight !== 'undefined' ? Highlight : null);

  const errorEntries: SpellingErrorEntry[] = [];
  const ranges: Range[] = [];
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  const wordRegex = /\b[A-Za-z]+(?:['’][A-Za-z]+)?\b/g;

  let node = walker.nextNode();
  while (node) {
    const parent = node.parentElement;
    const tag = parent?.tagName.toLowerCase();
    const isSpellcheckDisabled = parent?.getAttribute('spellcheck') === 'false';

    if (
      tag !== 'script' &&
      tag !== 'style' &&
      tag !== 'code' &&
      tag !== 'pre' &&
      !isSpellcheckDisabled
    ) {
      const text = (node.nodeValue || '').replace(/\u00A0/g, ' ');

      // Skip URLs, email addresses, and Liquid/Handlebars template variables
      let m: RegExpExecArray | null;
      wordRegex.lastIndex = 0;
      while ((m = wordRegex.exec(text)) !== null) {
        const word = m[0];
        const idx = m.index;

        // Skip if inside a URL or email address
        const surrounding = text.slice(Math.max(0, idx - 10), Math.min(text.length, idx + word.length + 10));
        if (surrounding.includes('://') || surrounding.includes('@')) {
          continue;
        }

        // Skip Liquid/Handlebars tokens like {{ ... }} or {% ... %}
        const preSlice = text.slice(0, idx);
        const postSlice = text.slice(idx + word.length);
        if (
          (preSlice.lastIndexOf('{{') > preSlice.lastIndexOf('}}') && postSlice.includes('}}')) ||
          (preSlice.lastIndexOf('{%') > preSlice.lastIndexOf('%}') && postSlice.includes('%}'))
        ) {
          continue;
        }

        if (word.length > 1 && !isSpelledCorrectly(word)) {
          try {
            const r = doc.createRange();
            r.setStart(node, idx);
            r.setEnd(node, idx + word.length);
            ranges.push(r);
            errorEntries.push({
              word,
              range: r,
              node,
              startOffset: idx,
              endOffset: idx + word.length
            });
          } catch {
            // Ignore detached or range boundary errors
          }
        }
      }
    }
    node = walker.nextNode();
  }

  docErrorsMap.set(doc, errorEntries);

  if (!HighlightCtor || !win?.CSS?.highlights) return;

  if (ranges.length === 0) {
    win.CSS.highlights.delete('arch-spellcheck');
  } else {
    win.CSS.highlights.set('arch-spellcheck', new HighlightCtor(...ranges));
  }
}

/**
 * Clears spelling highlights for the document.
 */
export function clearSpellingHighlights(doc: Document | null): void {
  if (doc) docErrorsMap.delete(doc);
  const win = (doc?.defaultView || (typeof window !== 'undefined' ? window : null)) as any;
  win?.CSS?.highlights?.delete('arch-spellcheck');
}

/**
 * Finds if there is a spelling error at the given (clientX, clientY) point in the iframe document.
 */
export function findSpellingErrorAt(
  doc: Document | null,
  clientX: number,
  clientY: number
): { word: string; suggestions: string[]; range: Range } | null {
  if (!doc) return null;
  const errors = docErrorsMap.get(doc) || [];
  if (errors.length === 0) return null;

  // 1. Try caretRangeFromPoint or caretPositionFromPoint
  let targetNode: Node | null = null;
  let targetOffset = -1;

  if (typeof (doc as any).caretRangeFromPoint === 'function') {
    const cr = (doc as any).caretRangeFromPoint(clientX, clientY);
    if (cr) {
      targetNode = cr.startContainer;
      targetOffset = cr.startOffset;
    }
  } else if (typeof (doc as any).caretPositionFromPoint === 'function') {
    const cp = (doc as any).caretPositionFromPoint(clientX, clientY);
    if (cp) {
      targetNode = cp.offsetNode;
      targetOffset = cp.offset;
    }
  }

  if (targetNode && targetOffset >= 0) {
    for (const err of errors) {
      if (err.node === targetNode && targetOffset >= err.startOffset && targetOffset <= err.endOffset) {
        return {
          word: err.word,
          suggestions: getSpellingSuggestions(err.word),
          range: err.range
        };
      }
    }
  }

  // 2. Fallback to bounding rect collision detection
  for (const err of errors) {
    const rect = err.range.getBoundingClientRect();
    if (
      rect.width > 0 &&
      clientX >= rect.left - 4 &&
      clientX <= rect.right + 4 &&
      clientY >= rect.top - 4 &&
      clientY <= rect.bottom + 4
    ) {
      return {
        word: err.word,
        suggestions: getSpellingSuggestions(err.word),
        range: err.range
      };
    }
  }

  return null;
}
