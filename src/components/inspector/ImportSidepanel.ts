/**
 * Import Sidepanel Submodule
 * Sliding drawer panel in the right sidebar for importing HTML and JSON email templates,
 * featuring drag-and-drop file upload, file browsing, and direct code pasting.
 */

export interface ImportSidepanelOptions {
  container: HTMLElement;
  onImport: (content: string) => void;
}

export class ImportSidepanel {
  private container: HTMLElement;
  private onImport: (content: string) => void;
  private panel: HTMLElement | null = null;

  constructor(options: ImportSidepanelOptions) {
    this.container = options.container;
    this.onImport = options.onImport;
  }

  public isOpen(): boolean {
    return this.panel?.classList.contains('is-open') ?? false;
  }

  public open(): void {
    if (!this.panel) {
      this.render();
    }
    if (this.panel) {
      this.panel.classList.add('is-open');
      this.clearNotice();
    }
  }

  public close(): void {
    if (this.panel) {
      this.panel.classList.remove('is-open');
      this.clearNotice();
    }
  }

  private showNotice(msg: string, type: 'success' | 'error' = 'error'): void {
    const notice = this.panel?.querySelector<HTMLElement>('#arch-import-notice');
    if (notice) {
      notice.textContent = msg;
      notice.className = `arch-import-notice arch-import-notice--${type}`;
      notice.style.display = 'block';
    }
  }

  private clearNotice(): void {
    const notice = this.panel?.querySelector<HTMLElement>('#arch-import-notice');
    if (notice) {
      notice.style.display = 'none';
      notice.textContent = '';
      notice.className = 'arch-import-notice';
    }
  }

  private processContent(raw: string): boolean {
    const content = raw.trim();
    if (!content) {
      this.showNotice('Please drop a file or paste template HTML or JSON.', 'error');
      return false;
    }

    try {
      this.onImport(content);
      const textarea = this.panel?.querySelector<HTMLTextAreaElement>('#arch-import-textarea');
      if (textarea) textarea.value = '';
      this.close();
      return true;
    } catch (err: any) {
      this.showNotice(`Import failed: ${err.message || 'Invalid format'}`, 'error');
      return false;
    }
  }

  private handleFile(file: File): void {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      const content = (e.target?.result as string) || '';
      this.processContent(content);
    };
    reader.onerror = () => {
      this.showNotice('Error reading file. Please try again.', 'error');
    };
    reader.readAsText(file);
  }

  private render(): void {
    const panel = document.createElement('div');
    panel.className = 'arch-assets-sidepanel arch-import-sidepanel';
    panel.innerHTML = `
      <div class="arch-prop-header arch-assets-header">
        <div class="arch-prop-title">Import Template</div>
        <div class="arch-prop-actions arch-assets-header-actions">
          <button type="button" class="arch-icon-btn" id="btn-import-close" title="Close Import">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
      </div>

      <div class="arch-assets-body arch-import-body">
        <div class="arch-import-notice" id="arch-import-notice" style="display: none;"></div>

        <!-- Drag & Drop Zone -->
        <div class="arch-import-dropzone" id="arch-import-dropzone">
          <input type="file" id="inp-import-file" accept=".html,.htm,.json,text/html,application/json" style="display: none;" />
          <div class="arch-import-dropzone-icon">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
              <polyline points="17 8 12 3 7 8"></polyline>
              <line x1="12" y1="3" x2="12" y2="15"></line>
            </svg>
          </div>
          <div class="arch-import-dropzone-title">Drop HTML or JSON here</div>
          <div class="arch-import-dropzone-sub">Drag & drop files or click browse</div>
          <button type="button" class="arch-btn arch-btn--secondary" id="btn-import-browse">Browse File</button>
        </div>

        <div class="arch-import-divider">
          <span>OR PASTE CODE</span>
        </div>

        <!-- Paste Code Area -->
        <div class="arch-import-paste-wrap">
          <textarea class="arch-import-textarea" id="arch-import-textarea" placeholder="Paste full <table> or <div> email markup, or JSON template schema here..." spellcheck="false" rows="7"></textarea>
          <button type="button" class="arch-btn arch-btn--primary arch-import-submit-btn" id="btn-import-submit">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
              <polyline points="7 10 12 15 17 10"/>
              <line x1="12" y1="15" x2="12" y2="3"/>
            </svg>
            <span>Import Template</span>
          </button>
        </div>
      </div>
    `;

    this.container.appendChild(panel);
    this.panel = panel;

    const closeBtn = panel.querySelector<HTMLButtonElement>('#btn-import-close');
    const dropzone = panel.querySelector<HTMLElement>('#arch-import-dropzone');
    const browseBtn = panel.querySelector<HTMLButtonElement>('#btn-import-browse');
    const fileInput = panel.querySelector<HTMLInputElement>('#inp-import-file');
    const submitBtn = panel.querySelector<HTMLButtonElement>('#btn-import-submit');
    const textarea = panel.querySelector<HTMLTextAreaElement>('#arch-import-textarea');

    closeBtn?.addEventListener('click', () => {
      this.close();
    });

    browseBtn?.addEventListener('click', () => {
      fileInput?.click();
    });

    fileInput?.addEventListener('change', () => {
      const file = fileInput.files?.[0];
      if (file) {
        this.handleFile(file);
        fileInput.value = '';
      }
    });

    // Drag and Drop handlers
    dropzone?.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropzone.classList.add('is-dragover');
    });

    dropzone?.addEventListener('dragleave', (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropzone.classList.remove('is-dragover');
    });

    dropzone?.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropzone.classList.remove('is-dragover');
      const file = e.dataTransfer?.files?.[0];
      if (file) {
        this.handleFile(file);
      } else {
        const text = e.dataTransfer?.getData('text');
        if (text) {
          this.processContent(text);
        }
      }
    });

    submitBtn?.addEventListener('click', () => {
      const val = textarea?.value || '';
      this.processContent(val);
    });
  }

  public destroy(): void {
    this.panel?.remove();
    this.panel = null;
  }
}
