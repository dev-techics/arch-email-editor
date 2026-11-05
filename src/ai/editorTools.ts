import type { PrebuiltSection } from '../types';
import type { AiToolDefinition } from './types';

export interface EditorToolCallbacks {
  getEmailContext: () => string | Promise<string>;
  replaceSelectedElement: (selection: { selectionToken: string; html: string }) => void | Promise<void>;
  replaceEmailHtml: (html: string) => void | Promise<void>;
  addSection?: (section: PrebuiltSection) => void | Promise<void>;
  insertSection?: (section: PrebuiltSection) => void | Promise<void>;
}

export type EditorToolExecutor = (argumentsJson: string) => string | Promise<string>;

export interface EditorTools {
  definitions: AiToolDefinition[];
  executors: Record<string, EditorToolExecutor>;
}

function parseArguments(argumentsJson: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(argumentsJson);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Tool arguments must be a JSON object');
  }
  return parsed as Record<string, unknown>;
}

function requireHtml(value: unknown): string {
  if (typeof value !== 'string') throw new Error('html must be a string');
  return value;
}

export function createEditorTools(callbacks: EditorToolCallbacks): EditorTools {
  const definitions: AiToolDefinition[] = [
    {
      type: 'function',
      function: {
        name: 'get_email_context',
        description: 'Read the current email and editor selection context.',
        parameters: { type: 'object', properties: {}, additionalProperties: false },
      },
    },
    {
      type: 'function',
      function: {
        name: 'replace_selected_element',
        description: 'Replace the selected email element using its current selection token.',
        parameters: {
          type: 'object',
          properties: {
            selection_token: { type: 'string' },
            html: { type: 'string' },
          },
          required: ['selection_token', 'html'],
          additionalProperties: false,
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'replace_email_html',
        description: 'Replace the complete email HTML.',
        parameters: {
          type: 'object',
          properties: { html: { type: 'string' } },
          required: ['html'],
          additionalProperties: false,
        },
      },
    },
  ];

  const executors: Record<string, EditorToolExecutor> = {
    get_email_context: async (argumentsJson) => {
      parseArguments(argumentsJson);
      const context = await callbacks.getEmailContext();
      if (typeof context !== 'string') throw new Error('Email context must be a string');
      return context;
    },
    replace_selected_element: async (argumentsJson) => {
      const args = parseArguments(argumentsJson);
      if (typeof args.selection_token !== 'string' || !args.selection_token.trim()) {
        throw new Error('selection_token is required');
      }
      await callbacks.replaceSelectedElement({
        selectionToken: args.selection_token,
        html: requireHtml(args.html),
      });
      return 'Selected element replaced.';
    },
    replace_email_html: async (argumentsJson) => {
      const args = parseArguments(argumentsJson);
      await callbacks.replaceEmailHtml(requireHtml(args.html));
      return 'Email HTML replaced.';
    },
  };

  // Only include add_section and insert_section when callbacks are explicitly provided
  if (callbacks.addSection) {
    definitions.push({
      type: 'function',
      function: {
        name: 'add_section',
        description: 'Add a new modular email section component with live preview card to the chat and the Sections library so the user can drag or insert it.',
        parameters: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'User-friendly title of the section (e.g. "Product Feature Rows")' },
            category: { type: 'string', description: 'Header | Hero | Feature | Content | Pricing | Invoice | CTA | Testimonial | Footer' },
            html: { type: 'string', description: 'Complete cross-client email table HTML starting with <table class="row...">' },
            description: { type: 'string', description: 'Short summary of the section contents' },
          },
          required: ['name', 'category', 'html'],
          additionalProperties: false,
        },
      },
    });

    executors.add_section = async (argumentsJson) => {
      const args = parseArguments(argumentsJson);
      const name = typeof args.name === 'string' && args.name.trim() ? args.name.trim() : 'Modular Section';
      const category = typeof args.category === 'string' && args.category.trim() ? args.category.trim() : 'Custom';
      const html = requireHtml(args.html);
      const description = typeof args.description === 'string' ? args.description.trim() : '';
      const id = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'section'}-${Math.random().toString(36).substring(2, 6)}`;

      const section: PrebuiltSection = {
        id,
        name,
        category,
        html,
        description: description || undefined,
      };

      if (callbacks.addSection) {
        await callbacks.addSection(section);
      }
      return JSON.stringify({
        status: 'success',
        message: `Section "${name}" added to catalog and ready to insert.`,
        sectionId: id,
        sectionName: name,
      });
    };
  }

  if (callbacks.insertSection) {
    definitions.push({
      type: 'function',
      function: {
        name: 'insert_section',
        description: 'Insert a new modular email section directly into the email canvas.',
        parameters: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'User-friendly title of the section' },
            category: { type: 'string', description: 'Section category' },
            html: { type: 'string', description: 'Complete cross-client email table HTML starting with <table class="row...">' },
            description: { type: 'string', description: 'Short summary' },
          },
          required: ['name', 'html'],
          additionalProperties: false,
        },
      },
    });

    executors.insert_section = async (argumentsJson) => {
      const args = parseArguments(argumentsJson);
      const name = typeof args.name === 'string' && args.name.trim() ? args.name.trim() : 'Modular Section';
      const category = typeof args.category === 'string' && args.category.trim() ? args.category.trim() : 'Custom';
      const html = requireHtml(args.html);
      const description = typeof args.description === 'string' ? args.description.trim() : '';
      const id = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'section'}-${Math.random().toString(36).substring(2, 6)}`;

      const section: PrebuiltSection = {
        id,
        name,
        category,
        html,
        description: description || undefined,
      };

      if (callbacks.insertSection) {
        await callbacks.insertSection(section);
      } else if (callbacks.addSection) {
        await callbacks.addSection(section);
      }
      return JSON.stringify({
        status: 'success',
        message: `Section "${name}" inserted into canvas.`,
        sectionId: id,
      });
    };
  }

  return { definitions, executors };
}
