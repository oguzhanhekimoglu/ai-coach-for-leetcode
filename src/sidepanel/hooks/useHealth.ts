import { useCallback, useEffect, useState } from 'preact/hooks';
import { getSettings, isSettingsChange, saveSettings } from '../../shared/storage';
import type { HealthResult, Skill } from '../../shared/types';

/** Ollama bağlantısını ve seçili kodlama seviyesini periyodik olarak güncel tutar. */
export function useHealth() {
  const [health, setHealth] = useState<HealthResult | null>(null);
  const [skill, setSkill] = useState<Skill>('intermediate');

  const checkHealth = useCallback(() => {
    chrome.runtime
      .sendMessage({ type: 'HEALTH' })
      .then((res) => setHealth((res as HealthResult | undefined) ?? null))
      .catch(() => setHealth(null));
    getSettings().then((s) => setSkill(s.skill));
  }, []);

  useEffect(() => {
    checkHealth();
    const timer = setInterval(checkHealth, 30000);
    return () => clearInterval(timer);
  }, [checkHealth]);

  useEffect(() => {
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && isSettingsChange(changes)) checkHealth();
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, [checkHealth]);

  const changeSkill = useCallback(async (next: Skill) => {
    setSkill(next);
    await saveSettings({ ...(await getSettings()), skill: next });
  }, []);

  return { health, skill, checkHealth, changeSkill };
}
