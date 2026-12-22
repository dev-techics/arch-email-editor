import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { ArchEmailEditor } from '../src/editor';

const IMPORTED =
  '<html><body><div id="wrap"><div>First story</div><div id="second">Second story</div><div>Third story</div></div></body></html>';
const SECTION = '<table class="row" width="100%"><tbody><tr><td>New section</td></tr></tbody></table>';

describe('sections in imported div-based HTML', () => {
  let container: HTMLDivElement;
  let editor: ArchEmailEditor;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    editor = ArchEmailEditor.create(container);
    editor.setHTML(IMPORTED);
  });

  afterEach(() => {
    editor.destroy();
    container.remove();
  });

  const canvas = () => (editor as any).canvas;
  const doc = (): Document => canvas().iframe.contentDocument;
  const order = () => {
    const text = doc().body.textContent!.replace(/\s+/g, ' ');
    return ['First story', 'Second story', 'Third story', 'New section']
      .sort((a, b) => text.indexOf(a) - text.indexOf(b));
  };

  it('keeps imported content that has no tables', () => {
    canvas().insertHTML(SECTION);
    expect(doc().body.textContent).toContain('First story');
    expect(doc().body.textContent).toContain('Third story');
    expect(doc().body.textContent).toContain('New section');
  });

  it('inserts before the targeted block', () => {
    canvas().insertRowLayout(SECTION, doc().getElementById('second'), 'before');
    expect(order()).toEqual(['First story', 'New section', 'Second story', 'Third story']);
  });

  it('inserts after the targeted block', () => {
    canvas().insertRowLayout(SECTION, doc().getElementById('second'), 'after');
    expect(order()).toEqual(['First story', 'Second story', 'New section', 'Third story']);
  });
});
