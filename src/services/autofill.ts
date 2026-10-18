// Suggestions for missing fields when adding an own entry.
// 1. Offline: if the word exists in the built-in vocabulary, its content is offered.
// 2. Online (optional): Claude API with the user's own API key, entered in the settings.
//    Without a key this source is simply unavailable – the app stays fully usable manually.

import { findDuplicates } from '../domain/normalize';
import type { Item, ItemContent, Pos } from '../domain/types';

export interface Suggestion extends Partial<ItemContent> {
  source: 'local' | 'ai';
}

export function localSuggestion(english: string, items: Item[]): Suggestion | null {
  const match = findDuplicates(english, items.filter((i) => i.source === 'seed'))[0];
  if (!match) return null;
  const { german, pos, example, exampleDe, cloze, usage, collocations, note, variant } = match.item;
  return { source: 'local', english: match.item.english, german, pos, example, exampleDe, cloze, usage, collocations, note, variant };
}

const POS_VALUES: Pos[] = ['verb', 'phrasal_verb', 'noun', 'adjective', 'adverb', 'phrase', 'collocation', 'other'];

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['english', 'german', 'pos', 'example', 'exampleDe', 'cloze', 'usage', 'collocations', 'isRealExpression'],
  properties: {
    isRealExpression: { type: 'boolean', description: 'false if the input is not a real, correctly spelled English word or expression' },
    english: { type: 'string', description: 'the word/expression in its dictionary form; verbs with "to "' },
    german: { type: 'string', description: '1-3 most common everyday German meanings, comma-separated' },
    pos: { type: 'string', enum: POS_VALUES },
    example: { type: 'string', description: 'one short, natural everyday example sentence a native speaker would say' },
    exampleDe: { type: 'string', description: 'idiomatic German translation of the example' },
    cloze: { type: 'string', description: 'exact substring of example containing the target word as used' },
    usage: { type: 'string', description: 'short usage pattern in German, e.g. "make + Nomen; make sb do sth", or empty' },
    collocations: { type: 'array', items: { type: 'string' }, description: '0-4 typical combinations formatted "english – deutsch"' },
  },
} as const;

const SYSTEM = `You help a German speaker learn natural, everyday spoken English.
For the given English word or expression, return its most common everyday meaning(s) in German,
a natural example sentence and its idiomatic German translation. Prefer current, common usage.
Never invent meanings. If the input is misspelled or not a real English expression, set isRealExpression=false
and fill the other fields with your best correction or empty strings.`;

export class AutofillError extends Error {}

export async function aiSuggestion(english: string, apiKey: string, model: string): Promise<Suggestion> {
  if (!navigator.onLine) throw new AutofillError('Keine Internetverbindung – die KI-Ergänzung ist offline nicht verfügbar.');
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  // The key belongs to the user and stays on this device; requests go directly to the Anthropic API.
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 1, timeout: 60_000 });
  try {
    const response = await client.messages.create({
      model,
      max_tokens: 2000,
      system: SYSTEM,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA as unknown as Record<string, unknown> } },
      messages: [{ role: 'user', content: english }],
    });
    if (response.stop_reason === 'refusal') throw new AutofillError('Die KI hat die Anfrage abgelehnt.');
    const text = response.content.find((b) => b.type === 'text');
    if (!text || text.type !== 'text') throw new AutofillError('Die KI hat keine Antwort geliefert.');
    const data = JSON.parse(text.text) as Required<ItemContent> & { isRealExpression: boolean };
    if (!data.isRealExpression) throw new AutofillError(`„${english}“ scheint kein gebräuchlicher englischer Ausdruck zu sein. Bitte Schreibweise prüfen.${data.english ? ` Meintest du „${data.english}“?` : ''}`);
    return {
      source: 'ai',
      english: data.english || english,
      german: data.german,
      pos: POS_VALUES.includes(data.pos) ? data.pos : 'other',
      example: data.example || undefined,
      exampleDe: data.exampleDe || undefined,
      cloze: data.cloze && data.example?.includes(data.cloze) ? data.cloze : undefined,
      usage: data.usage || undefined,
      collocations: data.collocations?.length ? data.collocations : undefined,
    };
  } catch (e) {
    if (e instanceof AutofillError) throw e;
    if (e instanceof Anthropic.AuthenticationError) throw new AutofillError('Der API-Schlüssel ist ungültig. Bitte in den Einstellungen prüfen.');
    if (e instanceof Anthropic.PermissionDeniedError) throw new AutofillError('Der API-Schlüssel hat keine Berechtigung für dieses Modell.');
    if (e instanceof Anthropic.NotFoundError) throw new AutofillError(`Das Modell „${model}“ wurde nicht gefunden. Bitte in den Einstellungen anpassen.`);
    if (e instanceof Anthropic.RateLimitError) throw new AutofillError('Zu viele Anfragen – bitte kurz warten und erneut versuchen.');
    if (e instanceof Anthropic.BadRequestError) throw new AutofillError(`Anfrage abgelehnt: ${e.message}`);
    if (e instanceof Anthropic.APIConnectionError) throw new AutofillError('Die KI-Schnittstelle ist nicht erreichbar.');
    if (e instanceof Anthropic.APIError) throw new AutofillError(`Fehler der KI-Schnittstelle (${e.status ?? '?'}).`);
    throw new AutofillError('Die KI-Ergänzung ist fehlgeschlagen.');
  }
}
