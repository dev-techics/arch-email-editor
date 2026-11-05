import { describe, it, expect, beforeEach } from 'vitest';
import { ArchEmailEditor } from '../src/editor';
import { createEditorTools } from '../src/ai/editorTools';
describe('AI Section Generation & Chat Integration', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('add_section tool adds a section to editor catalog and returns success JSON', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const editor = ArchEmailEditor.create(container);

    const callbacks = (editor as any).createAiEditorToolCallbacks();
    const tools = createEditorTools(callbacks);

    const resultStr = await tools.executors.add_section(JSON.stringify({
      name: 'Special AI Hero',
      category: 'Hero',
      html: '<table class="row" width="100%"><tr><td><h1>Hello AI</h1></td></tr></table>',
      description: 'A special hero created by AI',
    }));

    const result = JSON.parse(resultStr);
    expect(result.status).toBe('success');
    expect(result.sectionName).toBe('Special AI Hero');

    const sections = editor.getSections();
    const found = sections.find((s) => s.name === 'Special AI Hero');
    expect(found).toBeDefined();
    expect(found?.category).toBe('Hero');
    expect(found?.html).toContain('Hello AI');
  });

  it('insert_section tool adds the section and inserts it directly into email canvas', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const editor = ArchEmailEditor.create(container);

    const callbacks = (editor as any).createAiEditorToolCallbacks();
    const tools = createEditorTools(callbacks);

    const resultStr = await tools.executors.insert_section(JSON.stringify({
      name: 'Call to Action Banner',
      category: 'CTA',
      html: '<table class="row arch-section-cta" width="100%"><tr><td><a href="#">Click Here Now</a></td></tr></table>',
      description: 'Prominent CTA banner',
    }));

    const result = JSON.parse(resultStr);
    expect(result.status).toBe('success');

    const html = editor.getHTML();
    expect(html).toContain('Click Here Now');
  });
});
