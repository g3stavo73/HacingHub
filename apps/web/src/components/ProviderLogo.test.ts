import { describe, expect, it } from 'vitest';
import { providerLogoKey } from './ProviderLogo';

describe('providerLogoKey', () => {
  it('uses the provider kind when the model has no known family', () => {
    expect(providerLogoKey('groq', 'llama-3.3-70b-versatile')).toBe('meta');
    expect(providerLogoKey('groq', 'custom-model')).toBe('groq');
  });

  it('recognizes model families across gateways', () => {
    expect(providerLogoKey('openrouter', 'anthropic/claude-sonnet-4')).toBe('claude');
    expect(providerLogoKey('openrouter', 'openai/gpt-5')).toBe('openai');
    expect(providerLogoKey('openrouter', 'google/gemini-2.5-pro')).toBe('gemini');
    expect(providerLogoKey('openrouter', 'meta-llama/llama-4-maverick')).toBe('meta');
    expect(providerLogoKey('openrouter', 'mistralai/mistral-large')).toBe('mistral');
    expect(providerLogoKey('openrouter', 'deepseek/deepseek-r1')).toBe('deepseek');
    expect(providerLogoKey('openrouter', 'qwen/qwen3-235b-a22b')).toBe('qwen');
    expect(providerLogoKey('openrouter', 'x-ai/grok-4')).toBe('xai');
    expect(providerLogoKey('openrouter', 'perplexity/sonar-pro')).toBe('perplexity');
    expect(providerLogoKey('openrouter', 'moonshotai/kimi-k2')).toBe('moonshot');
  });

  it('falls back to a generic mark when no provider or family is known', () => {
    expect(providerLogoKey(null, null, null)).toBe('generic');
    expect(providerLogoKey('compatible', 'internal-ranker')).toBe('compatible');
  });
});
