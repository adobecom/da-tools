import { useCallback, useEffect, useState } from 'react';
import { readPreferences, savePreferences, type GeneratorPreferences } from '../lib/preferences';

const FIELDS: (keyof GeneratorPreferences)[] = ['templatePath', 'source', 'jsonUrl', 'outputDir', 'slugColumn'];

export function useGeneratorPreferences() {
  const [initial] = useState(readPreferences);
  const [preferences, setPreferences] = useState(initial.preferences);
  const [writeError, setWriteError] = useState<string | null>(null);

  const updatePreferences = useCallback((changes: Partial<GeneratorPreferences>) => {
    setPreferences((previous) => FIELDS.every((key) =>
      !(key in changes) || previous[key] === changes[key],
    ) ? previous : { ...previous, ...changes });
  }, []);

  useEffect(() => {
    if (preferences === initial.preferences) return;
    try {
      savePreferences(preferences);
      setWriteError(null);
    } catch {
      setWriteError('Input settings could not be saved. This browser may block local storage; your current inputs still work.');
    }
  }, [preferences, initial.preferences]);

  return { preferences, updatePreferences, storageError: writeError ?? initial.error };
}
