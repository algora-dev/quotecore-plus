/**
 * Central AI model registry for QuoteCore+.
 * Every OpenAI/LLM route imports its model identifier from here so upgrades
 * and env overrides happen in one place instead of scattered hardcoded strings.
 */
export const AI_MODELS = {
  documentParse: process.env.DOCUMENT_PARSE_MODEL || 'gpt-4o-mini',
  pricingExplain: process.env.PRICING_SETUP_EXPLAIN_MODEL || 'gpt-4o-mini',
  finderRecommend: process.env.FINDER_AI_MODEL || 'gpt-4o-mini',
  assistantChat: process.env.ASSISTANT_CHAT_MODEL ?? 'gpt-6-luna',
  assistantVision: process.env.ASSISTANT_VISION_MODEL || 'gpt-4o-mini',
  assistantTranscribe: process.env.ASSISTANT_TRANSCRIBE_MODEL || 'gpt-4o-mini-transcribe',
  takeoffScanLow: process.env.AI_TAKEOFF_MODEL_LOW || 'gpt-6-luna',
  takeoffScanHigh: process.env.AI_TAKEOFF_MODEL_HIGH || 'gpt-6.1-sol',
  takeoffScanDefault: process.env.AI_TAKEOFF_MODEL || 'gpt-5.6-luna',
  intelligenceVision: () => process.env.QC_INTELLIGENCE_VISION_MODEL || 'gpt-4o',
} as const;
