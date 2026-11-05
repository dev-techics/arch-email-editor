/**
 * Arch Email Editor - Prebuilt Modular Email Sections Catalog
 */

import { PrebuiltSection } from '../types';

export const DEFAULT_PREBUILT_SECTIONS: PrebuiltSection[] = [];

/**
 * Returns a defensive copy of the default prebuilt modular sections.
 */
export function getDefaultSections(): PrebuiltSection[] {
  return JSON.parse(JSON.stringify(DEFAULT_PREBUILT_SECTIONS));
}
