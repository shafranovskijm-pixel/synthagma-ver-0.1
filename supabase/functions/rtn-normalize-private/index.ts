import { createPrivateNormalizationHandler } from '../_shared/rtn/private-normalization-handler.ts';
import { createRtnPrivateNormalizationRuntime } from '../_shared/rtn/private-normalization-runtime.ts';

Deno.serve(createPrivateNormalizationHandler(createRtnPrivateNormalizationRuntime()));
