import {
  type Conversation,
  type PageContext,
  type Plan,
  type RequestKind,
  type Settings,
  SOLUTION_LEVEL,
  type Track,
} from '../shared/types';
import { diagnose, isStepDone } from './judge';
import type { OllamaMessage } from './ollama';
import { buildMessages, clampLevel } from './prompts';

export interface TurnInput {
  conv: Conversation;
  kind: RequestKind;
  ctx: PageContext | null;
  plan: Plan | null;
  settings: Settings;
  model: string;
  signal: AbortSignal;
}

export interface Turn {
  messages: OllamaMessage[];
  track: Track;
  level: number;
  inBuild: boolean;
}

/** Önce durumu belirler, sonra tek ve net kurallı prompt'u kurar. conv.build ilerlemesini de günceller. */
export async function prepareTurn(a: TurnInput): Promise<Turn> {
  const { conv, kind, ctx, plan, settings, model, signal } = a;
  if (kind === 'build_start' && plan) conv.build = { step: 0, total: plan.steps.length };
  const inBuild = !!conv.build && !!plan && kind.match(/^(build_start|build_check|ask)$/) !== null;

  let stepDone: boolean | undefined;
  let track = conv.track;
  if (inBuild && kind === 'build_check') {
    stepDone = await isStepDone(ctx?.code, plan!.steps[conv.build!.step], settings, model, signal);
    if (stepDone) conv.build!.step += 1;
  } else if (!inBuild && kind !== 'solution') {
    track = await diagnose(ctx, plan, settings, model, signal);
  }

  const level =
    kind === 'solution' ? SOLUTION_LEVEL : clampLevel(conv.levels[track] + (kind === 'hint' ? 1 : 0));
  const messages = buildMessages({ conv, kind, ctx, plan, settings, track, level, inBuild, stepDone });
  if (conv.build && conv.build.step >= conv.build.total) conv.build = null; // son adım da bitti
  return { messages, track, level, inBuild };
}
