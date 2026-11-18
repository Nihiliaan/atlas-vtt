import React from 'react';
import { icons } from 'lucide-react';

/** One lucide icon by the name extensions register (kebab-case), normalized to the registry's PascalCase keys. */
export function lucideIcon(name: string | undefined): React.ComponentType<{ className?: string }> | undefined {
  if (!name) return undefined;
  const pascal = name.split('-').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join('');
  const registry = icons as unknown as Record<string, React.ComponentType<{ className?: string }>>;
  return registry[pascal] ?? registry[name];
}
