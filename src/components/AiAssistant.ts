import type { AiOptions, PrebuiltSection } from '../types';
import { createEditorTools, type EditorToolCallbacks } from '../ai/editorTools';
import { createProvider } from '../ai/createProvider';
import { PuterProvider } from '../ai/PuterProvider';
import { runAgentTurn } from '../ai/runAgentTurn';
import type { AiMessage, AiProvider } from '../ai/types';

const SYSTEM_INSTRUCTIONS = [
  'You are an expert HTML email assistant and template architect.',
  'Use the supplied email context to answer questions, edit content, and generate modular sections.',
  'CRITICAL INSTRUCTION FOR EDITS: When the user asks to change, edit, rewrite, improve, update, fix, or replace email content or copy, ALWAYS execute the change directly using an editor tool:',
  '- If a selected element is present (selectedHtml is not null), call replace_selected_element with the updated element HTML and the current selection_token.',
  '- If no specific element is selected, or if the user asks to update email content across the template, call replace_email_html with the complete updated email HTML.',
  '- DO NOT merely give an answer, chat about what you would change, ask clarifying questions, or give multiple-choice options when asked to change or edit content. Directly apply the requested change using the tool so the email canvas updates immediately, and provide a short friendly summary of what was changed.',
  'When asked to create, design, or propose sections or when provided a full email template:',
  '1. If given a full template and asked for sections, first provide a numbered list of the sections and ask which ones the user wants.',
  '2. When creating or proposing sections, ALWAYS call the add_section or insert_section tool with valid cross-client email table HTML starting with <table class="row..." and user-friendly name, category, and description. In your text response, guide the user to drag the section directly into their template.',
  'CRITICAL: NEVER output raw email HTML code blocks in your chat response or tell the user to copy/paste HTML. Always use the appropriate tool (add_section, replace_selected_element, or replace_email_html).',
  'Never claim an edit or section creation succeeded unless the corresponding editor tool succeeded.',
].join(' ');

type EntryKind = 'user' | 'assistant' | 'error' | 'status';
let nextPromptId = 0;

function formatError(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null) {
    const rec = error as Record<string, unknown>;
    if (typeof rec.message === 'string') return rec.message;
    if (typeof rec.error === 'string') return rec.error;
    if (typeof rec.error === 'object' && rec.error !== null) {
      const inner = rec.error as Record<string, unknown>;
      if (typeof inner.message === 'string') return inner.message;
    }
  }
  return String(error);
}

export class AiAssistant {
  private readonly transcript: HTMLElement;
  private readonly prompt: HTMLTextAreaElement;
  private readonly sendButton: HTMLButtonElement;
  private readonly stopButton: HTMLButtonElement;
  private readonly provider: AiProvider | null;
  private readonly history: AiMessage[] = [];
  private activeController: AbortController | null = null;
  private busyEntry: HTMLElement | null = null;
  private attachedDoc: { name: string; content: string } | null = null;
  private disposed = false;
  private cancelled = false;
  private readOnly: boolean;
  private previewResizeObserver: ResizeObserver | null = null;

  private handlePreviewResizeMessage = (e: MessageEvent): void => {
    if (e.data && e.data.type === 'arch-section-preview-resize' && e.data.sectionId) {
      const sectionId = e.data.sectionId;
      const naturalH = Number(e.data.naturalHeight) || 0;
      if (naturalH <= 0) return;

      const previewEl = this.transcript.querySelector<HTMLElement>(`[data-preview-id="${sectionId}"]`);
      if (previewEl) {
        const availW = previewEl.clientWidth > 0 ? previewEl.clientWidth : 320;
        const scale = availW / 680;
        const scaledH = Math.ceil(naturalH * scale);
        previewEl.style.height = `${scaledH}px`;
        const iframe = previewEl.querySelector<HTMLIFrameElement>('.arch-section-preview-frame');
        if (iframe) {
          iframe.style.width = '680px';
          iframe.style.height = `${naturalH + 8}px`;
          iframe.style.transform = `scale(${scale})`;
          iframe.style.transformOrigin = '0 0';
        }
      }
    }
  };

  constructor(
    private readonly container: HTMLElement,
    options: AiOptions,
    private readonly createCallbacks: () => EditorToolCallbacks,
    readOnly = false,
    private readonly onInsertSection?: (section: PrebuiltSection) => void,
  ) {
    this.readOnly = readOnly;
    let provider: AiProvider | null = null;
    let configurationError: string | null = null;
    try {
      provider = createProvider(options);
    } catch (error) {
      configurationError = formatError(error);
    }
    this.provider = provider;
    const promptId = `arch-ai-prompt-${++nextPromptId}`;
    const attribution = provider instanceof PuterProvider
      ? '<a class="arch-ai-attribution" href="https://developer.puter.com/" target="_blank" rel="noopener noreferrer">Powered by Puter</a>'
      : '';

    const DEFAULT_AI_PROMPTS: Array<{ label: string; prompt: string }> = [
      { label: 'Summarize this article', prompt: 'Summarize this article' },
      { label: 'Rewrite this text', prompt: 'Rewrite this text' },
      { label: 'Translate', prompt: 'Translate' },
      { label: 'Explain', prompt: 'Explain' },
    ];
    const rawPrompts = options?.prompts ?? options?.suggestions;
    const promptChips = Array.isArray(rawPrompts) && rawPrompts.length > 0
      ? rawPrompts.map((item) =>
          typeof item === 'string'
            ? { label: item, prompt: item }
            : { label: item.label, prompt: item.prompt || item.label }
        )
      : Array.isArray(rawPrompts) && rawPrompts.length === 0
        ? []
        : DEFAULT_AI_PROMPTS;

    this.container.classList.add('arch-ai-chat');
    this.container.innerHTML = `
      <div class="arch-ai-welcome" id="arch-ai-welcome">
        <h2 class="arch-ai-welcome-title">How can I help you?</h2>
        ${promptChips.length > 0 ? `
          <div class="arch-ai-chips">
            ${promptChips.map((chip) => `
              <button type="button" class="arch-ai-chip" data-prompt="${this.escapeHtmlAttr(chip.prompt)}">${this.escapeText(chip.label)}</button>
            `).join('')}
          </div>
        ` : ''}
      </div>

      <div class="arch-ai-transcript" role="log" aria-live="polite" aria-relevant="additions text"></div>

      <form class="arch-ai-compose" id="arch-ai-compose">
        <label class="arch-ai-label arch-sr-only" for="${promptId}">Message the AI Assistant</label>
        
        <div class="arch-ai-context" aria-live="polite"></div>

        <div class="arch-ai-input-card">
          <div id="arch-ai-attachments" class="arch-ai-attachments" style="display: none;"></div>
          
          <textarea id="${promptId}" class="arch-ai-input" rows="2" placeholder="Ask about or edit this email..."></textarea>
          
          <div class="arch-ai-card-bottom">
            <div class="arch-ai-card-bottom-left">
              <input type="file" id="arch-ai-file-input" style="display: none;" accept=".html,.htm,.txt,.json,.md,.csv,.eml" />
              <button type="button" class="arch-ai-action-btn" id="btn-ai-attach" title="Attach document" aria-label="Attach document">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"></path>
                </svg>
              </button>
            </div>

            <div class="arch-ai-card-bottom-right">
              <button type="submit" class="arch-ai-submit-btn arch-ai-send" id="arch-ai-send" title="Send message" aria-label="Send">
                <span class="arch-sr-only">Send</span>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                  <line x1="12" y1="19" x2="12" y2="5"></line>
                  <polyline points="5 12 12 5 19 12"></polyline>
                </svg>
              </button>
              <button type="button" class="arch-ai-submit-btn arch-ai-stop" id="arch-ai-stop" title="Stop generating" aria-label="Stop" style="display: none;" disabled>
                <span class="arch-sr-only">Stop</span>
                <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor">
                  <rect x="4" y="4" width="16" height="16" rx="2"></rect>
                </svg>
              </button>
            </div>
          </div>
        </div>
      </form>
      ${attribution}
    `;

    this.transcript = this.container.querySelector<HTMLElement>('.arch-ai-transcript')!;
    this.prompt = this.container.querySelector<HTMLTextAreaElement>('.arch-ai-input')!;
    this.sendButton = this.container.querySelector<HTMLButtonElement>('#arch-ai-send')!;
    this.stopButton = this.container.querySelector<HTMLButtonElement>('#arch-ai-stop')!;
    this.syncReadOnlyState();
    this.sendButton.disabled = !provider;

    const fileInput = this.container.querySelector<HTMLInputElement>('#arch-ai-file-input');
    const attachBtn = this.container.querySelector<HTMLButtonElement>('#btn-ai-attach');
    attachBtn?.addEventListener('click', () => {
      fileInput?.click();
    });

    fileInput?.addEventListener('change', () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const content = typeof reader.result === 'string' ? reader.result : '';
        this.attachedDoc = { name: file.name, content };
        this.renderAttachmentBadge();
      };
      reader.readAsText(file);
      fileInput.value = '';
    });

    this.prompt.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        void this.send();
      }
    });

    this.container.querySelectorAll<HTMLButtonElement>('.arch-ai-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const text = chip.getAttribute('data-prompt') || chip.textContent?.trim() || '';
        this.prompt.value = text;
        void this.send();
      });
    });

    this.container.querySelector<HTMLFormElement>('.arch-ai-compose')!.addEventListener('submit', (event) => {
      event.preventDefault();
      void this.send();
    });
    this.stopButton.addEventListener('click', () => this.stop());

    if (configurationError) this.appendEntry('error', configurationError);
    void this.updateContextBadge();

    if (typeof window !== 'undefined') {
      window.addEventListener('message', this.handlePreviewResizeMessage);
    }
    if (typeof ResizeObserver !== 'undefined') {
      this.previewResizeObserver = new ResizeObserver(() => {
        this.updateAllSectionPreviews();
      });
      this.previewResizeObserver.observe(this.container);
    }
  }

  public setReadOnly(readOnly: boolean): void {
    this.readOnly = readOnly;
    this.syncReadOnlyState();
  }

  private syncReadOnlyState(): void {
    if (this.readOnly) {
      this.prompt.setAttribute('aria-description', 'The editor is read-only. The assistant can respond but cannot modify email content.');
    } else {
      this.prompt.removeAttribute('aria-description');
    }
  }

  public async updateContext(): Promise<void> {
    await this.updateContextBadge();
  }

  private async updateContextBadge(): Promise<void> {
    try {
      this.renderContextBadge(await this.createCallbacks().getEmailContext());
    } catch {
      this.container.querySelector('.arch-ai-context')?.replaceChildren();
    }
  }

  private renderContextBadge(contextJson: string): void {
    const contextEl = this.container.querySelector<HTMLElement>('.arch-ai-context');
    if (!contextEl) return;

    try {
      const context = JSON.parse(contextJson) as {
        selectedText?: string | null;
        selectedHtml?: string | null;
        selectedType?: string | null;
      };
      const selectedText = context.selectedText?.trim();
      const selectedLabel = selectedText
        ? `Selected: ${selectedText}`
        : (context.selectedHtml ? `Selected ${context.selectedType || 'content'}` : null);

      if (!selectedLabel) {
        contextEl.replaceChildren();
        return;
      }

      const badge = document.createElement('span');
      badge.className = 'arch-ai-context-badge';
      badge.title = selectedLabel;
      badge.innerHTML = `<svg class="arch-ai-context-icon" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path></svg><span class="arch-ai-context-text">${this.escapeText(selectedLabel)}</span>`;
      contextEl.replaceChildren(badge);
    } catch {
      contextEl.replaceChildren();
    }
  }

  private escapeText(text: string): string {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  private escapeHtmlAttr(text: string): string {
    return text.replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  private renderAttachmentBadge(): void {
    const container = this.container.querySelector<HTMLElement>('#arch-ai-attachments');
    if (!container) return;
    if (!this.attachedDoc) {
      container.innerHTML = '';
      container.style.display = 'none';
      return;
    }
    container.style.display = 'flex';
    container.innerHTML = `
      <div class="arch-ai-attach-badge">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
        <span class="arch-ai-attach-name">${this.attachedDoc.name}</span>
        <button type="button" class="arch-ai-attach-remove" title="Remove attachment">✕</button>
      </div>
    `;
    container.querySelector('.arch-ai-attach-remove')?.addEventListener('click', () => {
      this.attachedDoc = null;
      this.renderAttachmentBadge();
    });
  }

  private appendEntry(kind: EntryKind, text: string): HTMLElement {
    const welcome = this.container.querySelector<HTMLElement>('#arch-ai-welcome');
    if (welcome) welcome.style.display = 'none';
    const entry = document.createElement('div');
    entry.className = `arch-ai-message arch-ai-message--${kind}`;
    entry.textContent = text;
    this.transcript.appendChild(entry);
    this.transcript.scrollTop = this.transcript.scrollHeight;
    return entry;
  }

  private setBusy(busy: boolean): void {
    this.sendButton.disabled = busy || !this.provider;
    this.stopButton.disabled = !busy;
    this.sendButton.style.display = busy ? 'none' : 'flex';
    this.stopButton.style.display = busy ? 'flex' : 'none';
    this.transcript.setAttribute('aria-busy', String(busy));
    this.container.classList.toggle('is-busy', busy);
    if (busy) this.busyEntry = this.appendEntry('status', 'Thinking…');
    else {
      this.busyEntry?.remove();
      this.busyEntry = null;
    }
  }

  private async send(): Promise<void> {
    const text = this.prompt.value.trim();
    if ((!text && !this.attachedDoc) || this.activeController || !this.provider || this.disposed) return;

    const controller = new AbortController();
    this.activeController = controller;
    this.cancelled = false;
    this.setBusy(true);

    let userPromptText = text;
    let fullPromptContent = text;
    if (this.attachedDoc) {
      userPromptText = userPromptText ? `${userPromptText} (Attached: ${this.attachedDoc.name})` : `Attached: ${this.attachedDoc.name}`;
      fullPromptContent = `${fullPromptContent ? fullPromptContent + '\n\n' : ''}[Attached document: ${this.attachedDoc.name}]\n${this.attachedDoc.content}`;
      this.attachedDoc = null;
      this.renderAttachmentBadge();
    }

    this.appendEntry('user', userPromptText);
    this.prompt.value = '';

    try {
      const callbacks = this.createCallbacks();
      const context = await callbacks.getEmailContext();
      if (controller.signal.aborted) return;
      this.renderContextBadge(context);
            const previousHistory = [...this.history];
      const userMessage: AiMessage = {
        role: 'user',
        content: `${fullPromptContent}\n\nCurrent email and selection context:\n${context}`,
      };
      const input: AiMessage[] = [
        { role: 'system', content: SYSTEM_INSTRUCTIONS },
        ...previousHistory,
        userMessage,
      ];
      const firstResponseIndex = input.length;
      const addedSections: PrebuiltSection[] = [];
      const interceptedCallbacks: EditorToolCallbacks = {
        ...callbacks,
        addSection: async (section) => {
          addedSections.push(section);
          await callbacks.addSection?.(section);
        },
        insertSection: async (section) => {
          addedSections.push(section);
          await callbacks.insertSection?.(section);
        },
      };
      const activeTools = createEditorTools(interceptedCallbacks);

      const result = await runAgentTurn(
        this.provider,
        input,
        activeTools,
        controller.signal,
        (name, status) => this.appendEntry(
          status === 'error' ? 'error' : 'status',
          `${status === 'running' ? 'Running' : status === 'complete' ? 'Completed' : 'Failed'} ${name}`,
        ),
      );
      if (controller.signal.aborted || this.disposed) return;

      this.history.splice(0, this.history.length, ...result.messages.slice(1));
      for (const message of result.messages.slice(firstResponseIndex)) {
        if (message.role === 'assistant' && typeof message.content === 'string' && message.content) {
          this.appendEntry(message.content.startsWith('Error:') ? 'error' : 'assistant', message.content);
        } else if (message.role === 'tool' && typeof message.content === 'string' && message.content.startsWith('Tool error:')) {
          this.appendEntry('error', message.content);
        }
      }

      if (addedSections.length > 0) {
        for (const sec of addedSections) {
          const card = this.renderSectionCard(sec);
          const wrapper = document.createElement('div');
          wrapper.className = 'arch-ai-message arch-ai-message--section';
          wrapper.appendChild(card);
          this.transcript.appendChild(wrapper);

          const previewEl = card.querySelector<HTMLElement>('.arch-section-preview, .arch-ai-section-card-preview');
          const iframe = previewEl?.querySelector<HTMLIFrameElement>('.arch-section-preview-frame');
          if (previewEl && iframe) {
            this.adjustSectionPreviewScale(previewEl, iframe);
            setTimeout(() => this.adjustSectionPreviewScale(previewEl, iframe), 40);
            setTimeout(() => this.adjustSectionPreviewScale(previewEl, iframe), 120);
            setTimeout(() => this.adjustSectionPreviewScale(previewEl, iframe), 300);
          }
        }
        this.transcript.scrollTop = this.transcript.scrollHeight;

        const guideMsg = addedSections.length === 1
          ? `I've created the **${addedSections[0].name}** section. Drag it into your template where you'd like to place it, or click to insert.`
          : `I've created ${addedSections.length} new sections. Drag any section into your template where you'd like to place it, or click to insert.`;
        this.appendEntry('assistant', guideMsg);
      }
      if (result.limitReached) this.appendEntry('status', 'Tool limit reached. Send another message to continue.');
    } catch (error) {
      if (controller.signal.aborted || (error instanceof Error && error.name === 'AbortError')) {
        if (!this.cancelled && !this.disposed) this.appendEntry('status', 'Request cancelled.');
      } else if (!this.disposed) {
        this.appendEntry('error', formatError(error));
      }
    } finally {
      if (this.activeController === controller) {
        this.activeController = null;
        this.setBusy(false);
      }
    }
  }

  private renderSectionCard(section: PrebuiltSection): HTMLElement {
    const card = document.createElement('div');
    card.className = 'arch-section-card arch-ai-section-card';
    card.setAttribute('draggable', 'true');
    card.setAttribute('data-section-id', section.id);
    card.setAttribute('title', section.name);

    const esc = (str?: string) => this.escapeText(str || '');

    card.innerHTML = `
      <div class="arch-section-preview arch-ai-section-card-preview" data-preview-id="${esc(section.id)}"></div>
    `;

    card.addEventListener('click', () => {
      this.onInsertSection?.(section);
    });

    card.addEventListener('dragstart', (e) => {
      if (e.dataTransfer) {
        e.dataTransfer.setData('text/plain', `section:${section.id}`);
        if (section.html) {
          e.dataTransfer.setData('text/html', section.html);
        }
        e.dataTransfer.effectAllowed = 'copy';
      }
    });

    const previewEl = card.querySelector<HTMLElement>('.arch-section-preview');
    if (previewEl && section.html) {
      this.mountSectionPreview(previewEl, section);
    }

    return card;
  }

  /**
   * Dynamically adjusts desktop-scaled thumbnail preview inside an AI section card.
   * Mirrors the exact logic from the sidebar Sections tab.
   */
  public adjustSectionPreviewScale(previewEl: HTMLElement, iframe: HTMLIFrameElement): void {
    const availW = previewEl.clientWidth > 0 ? previewEl.clientWidth : 320;
    const baseW = 680;
    const scale = availW / baseW;
    iframe.style.width = `${baseW}px`;
    iframe.style.transform = `scale(${scale})`;
    iframe.style.transformOrigin = '0 0';

    try {
      const doc = iframe.contentDocument || iframe.contentWindow?.document;
      if (doc) {
        const scaler = doc.getElementById('preview-scaler') || doc.body;
        if (!scaler) return;

        let naturalH = Math.max(
          scaler.offsetHeight || 0,
          scaler.scrollHeight || 0,
          scaler.getBoundingClientRect().height,
          doc.body ? doc.body.scrollHeight : 0,
          doc.documentElement ? doc.documentElement.scrollHeight : 0
        );

        const children = scaler.children;
        if (children && children.length > 0) {
          for (let i = 0; i < children.length; i++) {
            const rect = children[i].getBoundingClientRect();
            if (rect && rect.bottom > naturalH) {
              naturalH = rect.bottom;
            }
          }
        }

        if (naturalH > 10) {
          iframe.style.height = `${Math.ceil(naturalH) + 8}px`;
          const scaledH = Math.ceil(naturalH * scale);
          previewEl.style.height = `${scaledH}px`;
        }
      }
    } catch {
      // Ignored for restricted frames
    }
  }

  public updateAllSectionPreviews(): void {
    const previews = this.transcript.querySelectorAll<HTMLElement>('.arch-section-preview, .arch-ai-section-card-preview');
    previews.forEach((previewEl) => {
      const iframe = previewEl.querySelector<HTMLIFrameElement>('.arch-section-preview-frame');
      if (iframe) {
        this.adjustSectionPreviewScale(previewEl, iframe);
      }
    });
  }

  private mountSectionPreview(previewEl: HTMLElement, section: PrebuiltSection): void {
    const iframe = document.createElement('iframe');
    iframe.className = 'arch-section-preview-frame';
    iframe.setAttribute('tabindex', '-1');
    iframe.setAttribute('title', section.name);
    iframe.style.position = 'absolute';
    iframe.style.top = '0';
    iframe.style.left = '0';
    iframe.style.width = '680px';
    iframe.style.border = '0';
    iframe.style.pointerEvents = 'none';
    iframe.style.transformOrigin = '0 0';
    iframe.style.display = 'block';
    previewEl.appendChild(iframe);

    let contentHtml = section.html || '';
    if (contentHtml.trim().startsWith('<tr')) {
      contentHtml = `<table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="width: 100%; border-collapse: collapse;"><tbody>${contentHtml}</tbody></table>`;
    }

    const baseW = 680;
    const srcDoc = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=${baseW}, initial-scale=1.0" />
  <style>
    *, *::before, *::after {
      box-sizing: border-box;
    }
    html, body {
      margin: 0;
      padding: 0;
      width: ${baseW}px;
      min-width: ${baseW}px;
      max-width: ${baseW}px;
      height: auto !important;
      background: #ffffff;
      overflow: hidden !important;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      -webkit-text-size-adjust: 100%;
    }
    #preview-scaler {
      display: flow-root;
      width: ${baseW}px;
      min-width: ${baseW}px;
      max-width: ${baseW}px;
      height: auto !important;
      margin: 0 auto;
      background: #ffffff;
    }
    table.row-content, table.content-table, table.email-container {
      margin-left: auto !important;
      margin-right: auto !important;
    }
    table {
      border-collapse: collapse;
    }
    img {
      max-width: 100% !important;
      height: auto !important;
    }
    /* Force desktop view: suppress responsive overrides so thumbnail layout is pristine */
    .desktop_hide, .desktop_hide table {
      display: none !important;
      mso-hide: all !important;
    }
    .mobile_hide {
      display: table !important;
    }
    a {
      text-decoration: none;
      pointer-events: none !important;
    }
  </style>
</head>
<body>
  <div id="preview-scaler">
    ${contentHtml}
  </div>
  <script>
    function updateScale() {
      var scaler = document.getElementById('preview-scaler');
      if (!scaler) return;

      var h1 = scaler.offsetHeight || 0;
      var h2 = scaler.scrollHeight || 0;
      var h3 = scaler.getBoundingClientRect ? scaler.getBoundingClientRect().height : 0;
      var h4 = document.body ? document.body.scrollHeight : 0;
      var h5 = document.documentElement ? document.documentElement.scrollHeight : 0;
      var naturalH = Math.max(h1, h2, h3, h4, h5);

      var children = scaler.children;
      if (children && children.length > 0) {
        for (var i = 0; i < children.length; i++) {
          var r = children[i].getBoundingClientRect ? children[i].getBoundingClientRect() : null;
          if (r && r.bottom > naturalH) {
            naturalH = r.bottom;
          }
        }
      }

      if (naturalH <= 5) return;

      try {
        var frame = window.frameElement;
        if (frame) {
          var wrap = frame.parentElement;
          if (wrap) {
            var availW = wrap.clientWidth;
            if (availW <= 0) {
              var rect = wrap.getBoundingClientRect ? wrap.getBoundingClientRect() : null;
              if (rect) availW = rect.width;
            }
            if (availW <= 0) availW = 320;
            var baseW = ${baseW};
            var scale = availW / baseW;
            frame.style.width = baseW + 'px';
            frame.style.transform = 'scale(' + scale + ')';
            frame.style.transformOrigin = '0 0';
            frame.style.height = (Math.ceil(naturalH) + 8) + 'px';
            var scaledH = Math.ceil(naturalH * scale);
            wrap.style.height = scaledH + 'px';
          }
        }
      } catch (e) {}

      try {
        if (window.parent && window.parent !== window) {
          window.parent.postMessage({
            type: 'arch-section-preview-resize',
            sectionId: '${section.id}',
            naturalHeight: Math.ceil(naturalH)
          }, '*');
        }
      } catch (e) {}
    }

    if (typeof ResizeObserver !== 'undefined') {
      var ro = new ResizeObserver(function() {
        updateScale();
      });
      if (document.body) ro.observe(document.body);
      var sc = document.getElementById('preview-scaler');
      if (sc) ro.observe(sc);
    }

    window.addEventListener('load', function() {
      updateScale();
      setTimeout(updateScale, 50);
      setTimeout(updateScale, 200);
    });
    document.addEventListener('DOMContentLoaded', updateScale);
    updateScale();
    setTimeout(updateScale, 20);
    setTimeout(updateScale, 80);
    setTimeout(updateScale, 250);

    var imgs = document.querySelectorAll('img');
    for (var i = 0; i < imgs.length; i++) {
      if (imgs[i].complete) {
        updateScale();
      } else {
        imgs[i].addEventListener('load', updateScale);
        imgs[i].addEventListener('error', updateScale);
      }
    }
  </script>
</body>
</html>`;

    try {
      const doc = iframe.contentDocument || iframe.contentWindow?.document;
      if (doc) {
        doc.open();
        doc.write(srcDoc);
        doc.close();
      } else {
        iframe.srcdoc = srcDoc;
      }
    } catch {
      iframe.srcdoc = srcDoc;
    }

    iframe.addEventListener('load', () => {
      this.adjustSectionPreviewScale(previewEl, iframe);
      setTimeout(() => this.adjustSectionPreviewScale(previewEl, iframe), 50);
      setTimeout(() => this.adjustSectionPreviewScale(previewEl, iframe), 200);
      setTimeout(() => this.adjustSectionPreviewScale(previewEl, iframe), 600);
    });

    this.adjustSectionPreviewScale(previewEl, iframe);
    setTimeout(() => this.adjustSectionPreviewScale(previewEl, iframe), 40);
    setTimeout(() => this.adjustSectionPreviewScale(previewEl, iframe), 120);
    setTimeout(() => this.adjustSectionPreviewScale(previewEl, iframe), 300);
  }

  private stop(): void {
    if (!this.activeController) return;
    this.cancelled = true;
    this.activeController.abort();
    this.appendEntry('status', 'Request cancelled.');
  }

  public dispose(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('message', this.handlePreviewResizeMessage);
    }
    if (this.previewResizeObserver) {
      this.previewResizeObserver.disconnect();
      this.previewResizeObserver = null;
    }
    this.disposed = true;
    this.attachedDoc = null;
    this.activeController?.abort();
    this.activeController = null;
    this.history.length = 0;
    this.busyEntry = null;
    this.transcript.replaceChildren();
    this.container.replaceChildren();
  }
}
